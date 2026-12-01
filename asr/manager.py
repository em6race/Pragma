"""ASR utterance segmentation (energy + Silero VAD + partial/final whisper.cpp transcription)."""

from __future__ import annotations

import queue
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np

from asr.assets import AsrAssets
from asr.vad import SileroGate
from asr.whisper_sidecar import WhisperSidecar, apply_vocabulary, is_hallucination, strip_tags
from config import AsrBackend, AsrLang, AsrModel
from net.guard import NetGuard


@dataclass
class TranscriptEvent:
    source: str  # 'remote'
    text: str
    start_ms: int
    end_ms: int
    is_final: bool
    lang: str | None = None
    asr_ms: int = 0


class AsrManager:
    """Segments 16kHz PCM frames, gates with Silero VAD, and drives WhisperSidecar."""

    SAMPLE_RATE = 16000
    IDLE_STOP_S = 180.0
    PARTIAL_INTERVAL_S = 1.2
    MAX_UTTERANCE_S = 18.0
    MIN_SPEECH_S = 0.35

    def __init__(
        self,
        assets: AsrAssets,
        vad_model_path: Path,
        guard: NetGuard,
        on_transcript: Callable[[TranscriptEvent], None] | None = None,
        on_status: Callable[[str, str], None] | None = None,
    ) -> None:
        self.assets = assets
        self.gate = SileroGate(vad_model_path)
        self.guard = guard
        self.on_transcript = on_transcript
        self.on_status = on_status

        self._backend: AsrBackend = "cpu"
        self._model: AsrModel = "base"
        self._language: AsrLang = "sk"
        self._vad_threshold: float = 0.5
        self._end_pause_ms: int = 700
        self._vocabulary: list[str] = []

        self._sidecar: WhisperSidecar | None = None
        self._lock = threading.RLock()
        self._job_q: queue.Queue[tuple[np.ndarray, int, int, bool] | None] = queue.Queue(maxsize=16)
        self._stop = threading.Event()
        self._worker: threading.Thread | None = None
        self._last_used_mono = 0.0

        # Active speech buffer state (guarded by _buf_lock)
        self._buf_lock = threading.Lock()
        self._in_speech = False
        self._utt_chunks: list[np.ndarray] = []
        self._preroll: list[np.ndarray] = []
        self._utt_start_ms = 0
        self._last_voice_mono = 0.0
        self._last_partial_mono = 0.0
        self._session_t0_mono = time.monotonic()

    def configure(
        self,
        *,
        backend: AsrBackend,
        model: AsrModel,
        language: AsrLang,
        vad_threshold: float = 0.5,
        end_pause_ms: int = 700,
        vocabulary: list[str] | None = None,
    ) -> None:
        with self._lock:
            changed = backend != self._backend or model != self._model
            self._backend = backend
            self._model = model
            self._language = language
            self._vad_threshold = vad_threshold
            self._end_pause_ms = max(250, end_pause_ms)
            if vocabulary is not None:
                self._vocabulary = list(vocabulary)
            if changed and self._sidecar is not None:
                self._sidecar.stop()
                self._sidecar = None

    def set_vocabulary(self, vocabulary: list[str]) -> None:
        with self._lock:
            self._vocabulary = list(vocabulary)

    def start(self) -> None:
        self._stop.clear()
        self._session_t0_mono = time.monotonic()
        with self._buf_lock:
            self._in_speech = False
            self._utt_chunks.clear()
            self._preroll.clear()
        if self._worker is None or not self._worker.is_alive():
            self._worker = threading.Thread(target=self._worker_loop, name="AsrWorker", daemon=True)
            self._worker.start()

    def stop(self) -> None:
        self._stop.set()
        try:
            self._job_q.put_nowait(None)
        except queue.Full:
            pass
        if self._worker and self._worker.is_alive():
            self._worker.join(timeout=2.0)
        self._worker = None
        with self._lock:
            if self._sidecar:
                self._sidecar.stop()
                self._sidecar = None

    def is_ready(self) -> bool:
        srv = self.assets.server_path(self._backend)
        mdl = self.assets.model_path(self._model)
        return bool(srv and srv.is_file() and mdl.is_file())

    def push_frame(self, pcm_frame: np.ndarray) -> None:
        """Accept one 20ms (320 samples) 16kHz mono PCM16 frame from WASAPI loopback."""
        if self._stop.is_set() or len(pcm_frame) == 0:
            return
        now = time.monotonic()
        rel_ms = int((now - self._session_t0_mono) * 1000)

        # Quick energy threshold (~0.012 RMS) triggers utterance buffering; Silero VAD validates speech before Whisper.
        f = pcm_frame.astype(np.float32) / 32768.0
        rms = float(np.sqrt(np.mean(f * f)))
        voiced = rms >= 0.012

        flush_item: tuple[np.ndarray, int, int, bool] | None = None
        partial_item: tuple[np.ndarray, int, int, bool] | None = None

        with self._buf_lock:
            if not self._in_speech:
                self._preroll.append(pcm_frame)
                if len(self._preroll) > 12:  # ~240ms preroll
                    self._preroll.pop(0)
                if voiced:
                    self._in_speech = True
                    self._utt_chunks = list(self._preroll)
                    self._preroll.clear()
                    self._utt_start_ms = max(0, rel_ms - 240)
                    self._last_voice_mono = now
                    self._last_partial_mono = now
            else:
                self._utt_chunks.append(pcm_frame)
                if voiced:
                    self._last_voice_mono = now

                dur_s = sum(len(c) for c in self._utt_chunks) / float(self.SAMPLE_RATE)
                pause_ms = (now - self._last_voice_mono) * 1000.0

                if pause_ms >= self._end_pause_ms or dur_s >= self.MAX_UTTERANCE_S:
                    audio = np.concatenate(self._utt_chunks)
                    self._utt_chunks.clear()
                    self._in_speech = False
                    if dur_s >= self.MIN_SPEECH_S:
                        flush_item = (audio, self._utt_start_ms, rel_ms, True)
                elif now - self._last_partial_mono >= self.PARTIAL_INTERVAL_S and dur_s >= 0.6:
                    self._last_partial_mono = now
                    audio = np.concatenate(self._utt_chunks)
                    partial_item = (audio, self._utt_start_ms, rel_ms, False)

        item = flush_item or partial_item
        if item:
            # Drop older partials if worker is behind; never drop finals silently if avoidable.
            if item[3] and self._job_q.full():
                try:
                    self._job_q.get_nowait()
                except queue.Empty:
                    pass
            try:
                self._job_q.put_nowait(item)
            except queue.Full:
                pass

    def flush_active(self) -> None:
        """Force-finalize any active speech buffer immediately (used by Answer Now)."""
        with self._buf_lock:
            if not self._in_speech or not self._utt_chunks:
                return
            audio = np.concatenate(self._utt_chunks)
            start_ms = self._utt_start_ms
            end_ms = int((time.monotonic() - self._session_t0_mono) * 1000)
            self._utt_chunks.clear()
            self._in_speech = False
        if len(audio) / float(self.SAMPLE_RATE) >= 0.25:
            try:
                self._job_q.put_nowait((audio, start_ms, end_ms, True))
            except queue.Full:
                pass

    def _ensure_sidecar(self) -> WhisperSidecar | None:
        with self._lock:
            if self._sidecar and self._sidecar.running:
                return self._sidecar
            srv = self.assets.server_path(self._backend)
            mdl = self.assets.model_path(self._model)
            if not srv or not mdl.is_file():
                if self.on_status:
                    self.on_status("error", "ASR не встановлено — завантажте модель у Налаштуваннях")
                return None
            sidecar = WhisperSidecar(srv, mdl, self.guard)
            sidecar.start()
            self._sidecar = sidecar
            if self.on_status:
                self.on_status("ok", f"{self._model} ({self._backend})")
            return sidecar

    def _worker_loop(self) -> None:
        while not self._stop.is_set():
            try:
                job = self._job_q.get(timeout=2.0)
            except queue.Empty:
                with self._lock:
                    if self._sidecar and self._last_used_mono and (time.monotonic() - self._last_used_mono) > self.IDLE_STOP_S:
                        self._sidecar.stop()
                        self._sidecar = None
                continue

            if job is None:
                break

            audio, start_ms, end_ms, is_final = job
            # Silero VAD speech gate before invoking Whisper
            speech_s = self.gate.speech_seconds(audio, threshold=self._vad_threshold)
            if speech_s != -1.0 and speech_s < 0.16:
                continue

            try:
                sidecar = self._ensure_sidecar()
                if not sidecar:
                    continue
                self._last_used_mono = time.monotonic()
                res = sidecar.transcribe(audio, language=self._language)
                cleaned = strip_tags(res.text)
                if not cleaned or is_hallucination(cleaned):
                    continue
                with self._lock:
                    vocab = list(self._vocabulary)
                final_text = apply_vocabulary(cleaned, vocab)
                if self.on_transcript:
                    self.on_transcript(
                        TranscriptEvent(
                            source="remote",
                            text=final_text,
                            start_ms=start_ms,
                            end_ms=end_ms,
                            is_final=is_final,
                            lang=res.lang,
                            asr_ms=res.ms,
                        )
                    )
            except Exception as exc:
                if self.on_status:
                    self.on_status("error", str(exc)[:200])
