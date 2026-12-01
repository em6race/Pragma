"""Download and SHA-256 verification of pinned whisper.cpp binaries and ggml models."""

from __future__ import annotations

import hashlib
import os
import shutil
import threading
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from config import AsrBackend
from net.guard import NetGuard


@dataclass(frozen=True)
class ModelAsset:
    name: str
    file: str
    size_mb: int
    sha256: str
    label: str


@dataclass(frozen=True)
class BinaryAsset:
    url: str
    sha256: str
    size_mb: int
    label: str


MODELS: dict[str, ModelAsset] = {
    "base": ModelAsset(
        name="base",
        file="ggml-base.bin",
        size_mb=148,
        sha256="60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
        label="Base — швидка (CPU)",
    ),
    "small": ModelAsset(
        name="small",
        file="ggml-small.bin",
        size_mb=488,
        sha256="1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
        label="Small — точніша (CPU)",
    ),
    "turbo": ModelAsset(
        name="turbo",
        file="ggml-large-v3-turbo-q5_0.bin",
        size_mb=574,
        sha256="394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
        label="Large v3 Turbo — максимум якості (NVIDIA CUDA)",
    ),
}

_RELEASE = "b5454"

BINARIES: dict[AsrBackend, BinaryAsset] = {
    "cpu": BinaryAsset(
        url=f"https://github.com/ggml-org/whisper.cpp/releases/download/{_RELEASE}/whisper-bin-x64.zip",
        sha256="6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb",
        size_mb=9,
        label="whisper.cpp (CPU)",
    ),
    "cuda": BinaryAsset(
        url=f"https://github.com/ggml-org/whisper.cpp/releases/download/{_RELEASE}/whisper-bin-win-cuda-12.4.0-x64.zip",
        sha256="afef0b881c500958921c3f5523b50e59ee2ec9b6f5cbd25b324c51ed308a957a",
        size_mb=685,
        label="whisper.cpp (NVIDIA CUDA)",
    ),
}


@dataclass(frozen=True)
class DownloadProgress:
    name: str
    received: int
    total: int


class AsrAssets:
    """Manages local whisper-server.exe binaries and ggml models under %APPDATA%/Pragma/asr."""

    def __init__(self, root: Path, guard: NetGuard) -> None:
        self.root = Path(root)
        self.guard = guard
        (self.root / "models").mkdir(parents=True, exist_ok=True)

    def model_path(self, name: str) -> Path:
        asset = MODELS.get(name)
        fname = asset.file if asset else f"ggml-{name}.bin"
        return self.root / "models" / fname

    def has_model(self, name: str) -> bool:
        return self.model_path(name).is_file()

    def server_path(self, backend: AsrBackend) -> Path | None:
        target_dir = self.root / backend
        if not target_dir.is_dir():
            return None
        for p in target_dir.rglob("whisper-server.exe"):
            if p.is_file():
                return p
        return None

    def _download(
        self,
        url: str,
        dest: Path,
        label: str,
        on_progress: Callable[[DownloadProgress], None] | None,
        cancel_event: threading.Event | None,
    ) -> str:
        dest.parent.mkdir(parents=True, exist_ok=True)
        sha = hashlib.sha256()
        received = 0
        last_emit = 0.0
        try:
            with self.guard.stream("GET", url, timeout=120.0) as resp:
                if resp.status_code >= 400:
                    raise RuntimeError(f"Завантаження не вдалося: HTTP {resp.status_code}")
                total = int(resp.headers.get("content-length") or 0)
                with dest.open("wb") as f:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        if cancel_event and cancel_event.is_set():
                            raise RuntimeError("Завантаження скасовано")
                        if not chunk:
                            continue
                        f.write(chunk)
                        sha.update(chunk)
                        received += len(chunk)
                        if on_progress:
                            import time

                            now = time.monotonic()
                            if now - last_emit >= 0.2:
                                last_emit = now
                                on_progress(DownloadProgress(label, received, total))
                if on_progress:
                    on_progress(DownloadProgress(label, received, total or received))
            return sha.hexdigest().lower()
        except Exception:
            dest.unlink(missing_ok=True)
            raise

    def download_model(
        self,
        name: str,
        on_progress: Callable[[DownloadProgress], None] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Path:
        asset = MODELS.get(name)
        if not asset:
            raise ValueError(f"Невідома модель ASR: {name}")
        url = f"https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{asset.file}"
        final_path = self.model_path(name)
        part_path = final_path.with_suffix(final_path.suffix + ".part")
        digest = self._download(url, part_path, asset.label, on_progress, cancel_event)
        if digest != asset.sha256:
            part_path.unlink(missing_ok=True)
            raise RuntimeError(f"Контрольна сумма моделі не збіглася ({digest[:12]}…) — файл видалено")
        os.replace(part_path, final_path)
        return final_path

    def download_binary(
        self,
        backend: AsrBackend,
        on_progress: Callable[[DownloadProgress], None] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Path:
        asset = BINARIES.get(backend)
        if not asset:
            raise ValueError(f"Невідомий ASR backend: {backend}")
        zip_part = self.root / f"{backend}.zip.part"
        digest = self._download(asset.url, zip_part, asset.label, on_progress, cancel_event)
        if digest != asset.sha256:
            zip_part.unlink(missing_ok=True)
            raise RuntimeError(f"Контрольна сумма архіву не збіглася ({digest[:12]}…) — файл видалено")

        out_dir = self.root / backend
        if out_dir.exists():
            shutil.rmtree(out_dir, ignore_errors=True)
        out_dir.mkdir(parents=True, exist_ok=True)

        with zipfile.ZipFile(zip_part, "r") as zf:
            zf.extractall(out_dir)
        zip_part.unlink(missing_ok=True)

        srv = self.server_path(backend)
        if not srv:
            raise RuntimeError("В архіві відсутній whisper-server.exe")
        return srv
