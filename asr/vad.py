"""Silero VAD v5 speech gate using onnxruntime with 64-sample context carry."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import numpy as np


class SileroGate:
    """Filters out silence, music, and non-speech noise prior to Whisper inference."""

    RATE = 16000
    CHUNK = 512
    CONTEXT = 64

    def __init__(self, model_path: Path) -> None:
        self.model_path = Path(model_path)
        self._lock = threading.Lock()
        self._session: Any = None
        self._failed = False

    def _ensure_loaded(self) -> bool:
        with self._lock:
            if self._session is not None:
                return True
            if self._failed:
                return False
            try:
                if not self.model_path.is_file():
                    raise FileNotFoundError(f"Silero VAD model missing: {self.model_path}")
                import onnxruntime as ort

                opts = ort.SessionOptions()
                opts.inter_op_num_threads = 1
                opts.intra_op_num_threads = 1
                self._session = ort.InferenceSession(
                    str(self.model_path),
                    sess_options=opts,
                    providers=["CPUExecutionProvider"],
                )
                return True
            except Exception:
                self._failed = True
                self._session = None
                return False

    def speech_seconds(self, pcm_16k: np.ndarray, threshold: float = 0.5) -> float:
        """Return detected seconds of speech, or -1.0 when VAD is unavailable (pass-through)."""
        if not self._ensure_loaded():
            return -1.0
        if len(pcm_16k) < self.CHUNK:
            return 0.0

        samples = pcm_16k.astype(np.float32) / 32768.0
        state = np.zeros((2, 1, 128), dtype=np.float32)
        sr = np.array(self.RATE, dtype=np.int64)
        context = np.zeros(self.CONTEXT, dtype=np.float32)
        hits = 0

        try:
            with self._lock:
                sess = self._session
                if sess is None:
                    return -1.0
                for start in range(0, len(samples) - self.CHUNK + 1, self.CHUNK):
                    chunk = samples[start : start + self.CHUNK]
                    frame = np.concatenate((context, chunk)).reshape(1, self.CONTEXT + self.CHUNK)
                    out, state = sess.run(["output", "stateN"], {"input": frame, "state": state, "sr": sr})
                    if float(out[0, 0]) >= threshold:
                        hits += 1
                    context = frame[0, -self.CONTEXT :].copy()
        except Exception:
            with self._lock:
                self._failed = True
                self._session = None
            return -1.0

        return (hits * self.CHUNK) / float(self.RATE)
