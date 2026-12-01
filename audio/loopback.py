"""WASAPI loopback audio capture (zero virtual-cable requirement) with 16kHz mono resampling."""

from __future__ import annotations

import math
import sys
import threading
import time
from dataclasses import dataclass
from typing import Callable

import numpy as np


@dataclass(frozen=True)
class PlaybackDevice:
    id: str
    label: str
    sample_rate: int
    channels: int
    is_default: bool = False


def resample_to_16k_mono(pcm_bytes: bytes, src_rate: int, src_channels: int) -> np.ndarray:
    """Convert raw PCM16 interleaved audio into 16kHz mono int16 numpy array."""
    if not pcm_bytes:
        return np.zeros(0, dtype=np.int16)
    samples = np.frombuffer(pcm_bytes, dtype=np.int16)
    if src_channels > 1:
        usable = (len(samples) // src_channels) * src_channels
        if usable == 0:
            return np.zeros(0, dtype=np.int16)
        samples = samples[:usable].reshape(-1, src_channels).mean(axis=1).astype(np.float32)
    else:
        samples = samples.astype(np.float32)

    if src_rate == 16000 or len(samples) == 0:
        return np.clip(samples, -32768, 32767).astype(np.int16)

    out_len = max(1, int(round(len(samples) * (16000.0 / float(src_rate)))))
    x_old = np.linspace(0.0, 1.0, num=len(samples), endpoint=False)
    x_new = np.linspace(0.0, 1.0, num=out_len, endpoint=False)
    resampled = np.interp(x_new, x_old, samples)
    return np.clip(resampled, -32768, 32767).astype(np.int16)


def compute_rms(pcm_16k: np.ndarray) -> float:
    """Return normalized RMS energy in [0.0, 1.0]."""
    if len(pcm_16k) == 0:
        return 0.0
    f = pcm_16k.astype(np.float32) / 32768.0
    val = float(math.sqrt(float(np.mean(f * f))))
    return min(1.0, max(0.0, val))


def list_playback_devices() -> list[PlaybackDevice]:
    """Enumerate Windows WASAPI loopback playback endpoints."""
    if sys.platform != "win32":
        return []
    import pyaudiowpatch as pyaudio

    devices: list[PlaybackDevice] = []
    with pyaudio.PyAudio() as p:
        default_name = ""
        try:
            default_lb = p.get_default_wasapi_loopback()
            default_name = str(default_lb.get("name", ""))
        except Exception:
            pass
        for info in p.get_loopback_device_info_generator():
            name = str(info.get("name", "Loopback"))
            clean_label = name.removesuffix(" [Loopback]").strip()
            devices.append(
                PlaybackDevice(
                    id=name,
                    label=clean_label,
                    sample_rate=int(info.get("defaultSampleRate", 48000)),
                    channels=max(1, int(info.get("maxInputChannels", 2))),
                    is_default=(name == default_name),
                )
            )
    return devices


class WasapiLoopbackCapture:
    """Streams 20ms 16kHz mono PCM16 frames from the selected Windows output device."""

    FRAME_SAMPLES = 320  # 20ms @ 16kHz

    def __init__(
        self,
        device_id: str = "default",
        on_frame: Callable[[np.ndarray], None] | None = None,
        on_level: Callable[[float], None] | None = None,
        on_status: Callable[[str, str], None] | None = None,
    ) -> None:
        self.device_id = device_id
        self.on_frame = on_frame
        self.on_level = on_level
        self.on_status = on_status
        self._stop = threading.Event()
        self._paused = threading.Event()
        self._thread: threading.Thread | None = None
        self._active_label = ""

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive() and not self._stop.is_set()

    @property
    def active_label(self) -> str:
        return self._active_label

    def set_device(self, device_id: str) -> None:
        restart = self.running and device_id != self.device_id
        self.device_id = device_id
        if restart:
            self.stop()
            self.start()

    def pause(self) -> None:
        self._paused.set()

    def resume(self) -> None:
        self._paused.clear()

    def start(self) -> None:
        if sys.platform != "win32":
            if self.on_status:
                self.on_status("error", "WASAPI loopback доступний лише на Windows")
            return
        if self.running:
            return
        self._stop.clear()
        self._paused.clear()
        self._thread = threading.Thread(target=self._run_loop, name="WasapiLoopback", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        self._thread = None

    def _resolve_device(self, pa: object) -> dict | None:
        if self.device_id in ("", "default"):
            try:
                return pa.get_default_wasapi_loopback()  # type: ignore[attr-defined]
            except Exception:
                return None
        for info in pa.get_loopback_device_info_generator():  # type: ignore[attr-defined]
            name = str(info.get("name", ""))
            if name == self.device_id or name.removesuffix(" [Loopback]").strip() == self.device_id:
                return info
        return None

    def _run_loop(self) -> None:
        import pyaudiowpatch as pyaudio

        while not self._stop.is_set():
            pa = None
            stream = None
            try:
                pa = pyaudio.PyAudio()
                dev = self._resolve_device(pa)
                if not dev:
                    if self.on_status:
                        self.on_status("warn", "Пристрій відтворення недоступний — очікую...")
                    time.sleep(1.5)
                    continue

                rate = int(dev.get("defaultSampleRate", 48000))
                channels = max(1, int(dev.get("maxInputChannels", 2)))
                self._active_label = str(dev.get("name", "")).removesuffix(" [Loopback]").strip()
                chunk = max(256, int(rate * 0.04))  # ~40ms native blocks

                stream = pa.open(
                    format=pyaudio.paInt16,
                    channels=channels,
                    rate=rate,
                    frames_per_buffer=chunk,
                    input=True,
                    input_device_index=int(dev["index"]),
                )
                if self.on_status:
                    self.on_status("ok", self._active_label)

                buf = np.zeros(0, dtype=np.int16)
                last_lvl = 0.0
                while not self._stop.is_set():
                    raw = stream.read(chunk, exception_on_overflow=False)
                    if self._paused.is_set():
                        if self.on_level:
                            self.on_level(0.0)
                        continue
                    pcm16 = resample_to_16k_mono(raw, rate, channels)
                    if len(pcm16) == 0:
                        continue
                    now = time.monotonic()
                    if self.on_level and now - last_lvl >= 0.06:
                        last_lvl = now
                        self.on_level(compute_rms(pcm16))
                    buf = np.concatenate((buf, pcm16)) if len(buf) else pcm16
                    while len(buf) >= self.FRAME_SAMPLES:
                        frame = buf[: self.FRAME_SAMPLES]
                        buf = buf[self.FRAME_SAMPLES :]
                        if self.on_frame:
                            self.on_frame(frame)
            except Exception as exc:
                if not self._stop.is_set():
                    if self.on_status:
                        self.on_status("warn", f"Перепідключення аудіо: {exc}")
                    time.sleep(1.2)
            finally:
                try:
                    if stream is not None:
                        stream.stop_stream()
                        stream.close()
                except Exception:
                    pass
                try:
                    if pa is not None:
                        pa.terminate()
                except Exception:
                    pass
