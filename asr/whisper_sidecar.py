"""whisper-server.exe sidecar wrapper, WAV encoder, hallucination filter, and vocabulary correction."""

from __future__ import annotations

import os
import re
import secrets
import socket
import struct
import subprocess
import threading
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import httpx
import numpy as np

from net.guard import NetGuard


@dataclass
class WhisperResult:
    text: str
    lang: str | None
    lang_prob: float | None
    no_speech: float
    avg_logprob: float
    ms: int


_HALLUCINATIONS = (
    re.compile(r"^(продолжение следует|субтитры (сделал|создавал|делал)|редактор субтитров|спасибо за просмотр|подписывайтесь)", re.I),
    re.compile(r"^(thank you( so much)? for watching|thanks for watching|please subscribe|subtitles by)", re.I),
    re.compile(r"^(дякую за перегляд|субтитри)", re.I),
    re.compile(r"^(ďakujem(e)? za pozornosť|titulky|odoberajte)", re.I),
    re.compile(r"^[.\s…♪]*$"),
)

_TAG_RE = re.compile(r"[\[\(\{（【][^\]\)\}）】]*[\]\)\}）】]|\*[^*]+\*|[♪♫🎶🎵]+", re.UNICODE)
_WORD_RE = re.compile(r"[^\W\d_][\w]*", re.UNICODE)
_NON_ALNUM_RE = re.compile(r"[^\w]+", re.UNICODE)


def strip_tags(text: str) -> str:
    """Remove bracketed non-speech markers like `[музыка]` or `(applause)`."""
    return re.sub(r"\s+", " ", _TAG_RE.sub(" ", text or "")).strip()


def is_hallucination(text: str) -> bool:
    """Detect common Whisper silence/noise hallucinations across SK/UK/RU/EN."""
    cleaned = (text or "").strip().lstrip(".,!- ")
    if not cleaned:
        return True
    if not strip_tags(cleaned):
        return True
    return any(p.search(cleaned) for p in _HALLUCINATIONS)


def _norm(word: str) -> str:
    return _NON_ALNUM_RE.sub("", word.lower())


def _levenshtein(a: str, b: str) -> int:
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[-1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def apply_vocabulary(text: str, vocab: list[str]) -> str:
    """Post-correct already recognized words against project/lecture vocabulary without phantom insertions."""
    terms = [(t, _norm(t)) for t in vocab if len(_norm(t)) >= 3]
    if not terms or not text:
        return text

    def _replace(match: re.Match[str]) -> str:
        word = match.group(0)
        k = _norm(word)
        if len(k) < 3:
            return word
        for canon, key in terms:
            if k == key:
                return canon
            if len(key) >= 6 and abs(len(k) - len(key)) <= 2:
                dist = _levenshtein(k, key)
                if 0 < dist <= len(key) // 5:
                    return canon
        return word

    return _WORD_RE.sub(_replace, text)


def encode_wav(pcm_16k: np.ndarray, sample_rate: int = 16000) -> bytes:
    """Wrap mono 16-bit PCM numpy array in a 44-byte RIFF/WAVE header."""
    pcm_bytes = np.asarray(pcm_16k, dtype=np.int16).tobytes()
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + len(pcm_bytes),
        b"WAVE",
        b"fmt ",
        16,
        1,  # PCM
        1,  # mono
        sample_rate,
        sample_rate * 2,
        2,
        16,
        b"data",
        len(pcm_bytes),
    )
    return header + pcm_bytes


def diagnose_whisper_failure(exit_code: int | None, lines: list[str]) -> str | None:
    """Map whisper-server exit code or stderr lines to an actionable Ukrainian hint."""
    text = "\n".join(lines).lower()
    u = (exit_code or 0) & 0xFFFFFFFF
    if any(tok in text for tok in ("msvcp140", "vcruntime140", "vcomp140", "the code execution cannot proceed")) or u == 0xC0000135:
        return "не вистачає Microsoft Visual C++ Redistributable (x64) — встановіть vc_redist.x64.exe і перезапустіть"
    if any(tok in text for tok in ("illegal instruction", "invalid opcode", "unsupported instruction")) or u == 0xC000001D:
        return "процесор без підтримки AVX — CPU-збірка whisper.cpp не запускається"
    if any(tok in text for tok in ("cuda", "cublas", "nvcuda", "cudart", "no cuda-capable")):
        return "помилка CUDA/відеокарти — оновіть драйвер NVIDIA або переключіться на CPU-рушій"
    if any(tok in text for tok in ("failed to load model", "invalid model", "bad magic", "wrong magic", "corrupt", "ggml_")):
        return "файл моделі пошкоджено — видаліть і завантажте модель заново"
    if "address already in use" in text or "eaddrinuse" in text:
        return "порт зайнятий іншим процесом"
    if u == 0xC0000005:
        return "аварійне завершення (access violation) — перевстановіть рушій або модель"
    if "access is denied" in text or "0x80070005" in text or u == 0xC0000022:
        return "запуск заблоковано антивірусом або правами доступу"
    return None


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class WhisperSidecar:
    """Manages local whisper-server.exe lifecycle and HTTP transcription over loopback."""

    _HEADERS = {"Connection": "close"}

    def __init__(
        self,
        server_path: Path,
        model_path: Path,
        guard: NetGuard,
        threads: int | None = None,
        on_exit: Callable[[int | None], None] | None = None,
        on_log: Callable[[str], None] | None = None,
    ) -> None:
        self.server_path = Path(server_path)
        self.model_path = Path(model_path)
        self.guard = guard
        self.threads = threads or max(2, min(6, (os.cpu_count() or 4) // 2))
        self.on_exit = on_exit
        self.on_log = on_log

        self._lock = threading.RLock()
        self._proc: subprocess.Popen[str] | None = None
        self._base_url = ""
        self._run_id = 0
        self._exit_code: int | None = None
        self._tail: deque[str] = deque(maxlen=24)

    @property
    def running(self) -> bool:
        with self._lock:
            return self._proc is not None and self._proc.poll() is None

    def start(self, timeout_s: float = 60.0) -> None:
        with self._lock:
            if self.running:
                return
            self._run_id += 1
            run_id = self._run_id
            port = _free_port()
            prefix = f"/{secrets.token_hex(16)}"
            self._base_url = f"http://127.0.0.1:{port}{prefix}"
            self._exit_code = None
            self._tail.clear()

            cmd = [
                str(self.server_path),
                "-m",
                str(self.model_path),
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--request-path",
                prefix,
                "-t",
                str(self.threads),
            ]
            creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            proc = subprocess.Popen(
                cmd,
                cwd=str(self.server_path.parent),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=creation_flags,
            )
            self._proc = proc

        def _drain() -> None:
            if proc.stdout:
                for line in proc.stdout:
                    cleaned = line.strip()
                    if not cleaned:
                        continue
                    self._tail.append(cleaned[:200])
                    if self.on_log:
                        self.on_log(cleaned[:300])
            code = proc.wait()
            with self._lock:
                if self._proc is proc:
                    self._proc = None
                if run_id != self._run_id:
                    return
                self._exit_code = code
            if self.on_exit:
                self.on_exit(code)

        threading.Thread(target=_drain, name="WhisperSidecarLog", daemon=True).start()

        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if run_id != self._run_id:
                raise RuntimeError("whisper-server зупинено")
            if not self.running:
                hint = diagnose_whisper_failure(self._exit_code, list(self._tail))
                tail_str = " | ".join(list(self._tail)[-4:])
                raise RuntimeError(f"whisper-server завершився (код {self._exit_code}). {hint or tail_str}")
            try:
                resp = self.guard.request("GET", f"{self._base_url}/health", headers=self._HEADERS, timeout=1.0)
                if resp.status_code < 400:
                    return
            except Exception:
                pass
            time.sleep(0.2)

        self.stop()
        raise RuntimeError(f"whisper-server не відповів за {int(timeout_s)} с")

    def stop(self) -> None:
        with self._lock:
            self._run_id += 1
            proc = self._proc
            self._proc = None
        if proc and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=2.0)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

    def transcribe(self, pcm_16k: np.ndarray, language: str = "sk", prompt: str = "") -> WhisperResult:
        """Transcribe 16kHz mono int16 numpy buffer via local whisper-server /inference."""
        if not self.running:
            self.start()

        t0 = time.monotonic()
        wav_bytes = encode_wav(pcm_16k)
        files = {"file": ("audio.wav", wav_bytes, "audio/wav")}
        data: dict[str, str] = {
            "response_format": "verbose_json",
            "language": language,
            "temperature": "0",
        }
        if prompt:
            data["prompt"] = prompt

        resp = self.guard.request(
            "POST",
            f"{self._base_url}/inference",
            headers=self._HEADERS,
            files=files,
            data=data,
            timeout=httpx.Timeout(connect=5.0, read=60.0, write=15.0, pool=5.0),
        )
        if resp.status_code >= 400:
            raise RuntimeError(f"whisper HTTP {resp.status_code}: {resp.text[:200]}")

        payload = resp.json()
        segs = payload.get("segments") or []
        no_speech = min((float(s.get("no_speech_prob") or 0.0) for s in segs), default=0.0)
        avg_logprob = (
            sum(float(s.get("avg_logprob") or 0.0) for s in segs) / len(segs)
            if segs
            else 0.0
        )
        raw_text = re.sub(r"\s+", " ", str(payload.get("text") or "")).strip()
        return WhisperResult(
            text=raw_text,
            lang=payload.get("detected_language") or payload.get("language"),
            lang_prob=payload.get("detected_language_probability"),
            no_speech=no_speech,
            avg_logprob=avg_logprob,
            ms=int((time.monotonic() - t0) * 1000),
        )
