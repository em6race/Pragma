"""DPAPI-backed secret storage so API/Telegram tokens never sit in plain JSON."""

import base64
import ctypes
import json
import os
import sys
import threading
from ctypes import wintypes
from pathlib import Path
from typing import Protocol

from .redact import register_secret, unregister_secret


class Cipher(Protocol):
    """Protocol for pluggable secret encryption backends."""

    def available(self) -> bool: ...

    def encrypt(self, plain: str) -> bytes: ...

    def decrypt(self, data: bytes) -> str: ...


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


class WindowsDpapiCipher:
    """Encrypts strings under the active Windows user via CryptProtectData."""

    def __init__(self) -> None:
        self._supported = sys.platform == "win32"

    def available(self) -> bool:
        return self._supported

    def encrypt(self, plain: str) -> bytes:
        if not self._supported:
            raise RuntimeError("Windows DPAPI is only available on win32")
        raw = plain.encode("utf-8")
        in_buf = (ctypes.c_ubyte * len(raw)).from_buffer_copy(raw) if raw else (ctypes.c_ubyte * 1)()
        in_blob = _DataBlob(len(raw), in_buf)
        out_blob = _DataBlob()
        crypt32 = ctypes.windll.crypt32
        kernel32 = ctypes.windll.kernel32
        ok = crypt32.CryptProtectData(ctypes.byref(in_blob), None, None, None, None, 0x01, ctypes.byref(out_blob))
        if not ok:
            raise OSError(f"CryptProtectData failed with error {ctypes.get_last_error()}")
        try:
            return ctypes.string_at(out_blob.pbData, out_blob.cbData)
        finally:
            if out_blob.pbData:
                kernel32.LocalFree(out_blob.pbData)

    def decrypt(self, data: bytes) -> str:
        if not self._supported:
            raise RuntimeError("Windows DPAPI is only available on win32")
        if not data:
            return ""
        in_buf = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
        in_blob = _DataBlob(len(data), in_buf)
        out_blob = _DataBlob()
        crypt32 = ctypes.windll.crypt32
        kernel32 = ctypes.windll.kernel32
        ok = crypt32.CryptUnprotectData(ctypes.byref(in_blob), None, None, None, None, 0x01, ctypes.byref(out_blob))
        if not ok:
            raise OSError(f"CryptUnprotectData failed with error {ctypes.get_last_error()}")
        try:
            return ctypes.string_at(out_blob.pbData, out_blob.cbData).decode("utf-8")
        finally:
            if out_blob.pbData:
                kernel32.LocalFree(out_blob.pbData)


class SecretStore:
    """Stores encrypted secrets in secrets.bin and registers values for redaction."""

    def __init__(self, path: Path, cipher: Cipher | None = None) -> None:
        self.path = Path(path)
        self.cipher: Cipher = cipher or WindowsDpapiCipher()
        self._lock = threading.RLock()
        self._blobs: dict[str, str] = {}
        self._load()

    def _load(self) -> None:
        if self.path.exists():
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    self._blobs = {str(k): str(v) for k, v in data.items()}
            except Exception:
                self._blobs = {}
        for key in list(self._blobs.keys()):
            val = self.get(key)
            if val:
                register_secret(val)

    def available(self) -> bool:
        return self.cipher.available()

    def has(self, key: str) -> bool:
        with self._lock:
            return key in self._blobs

    def get(self, key: str) -> str | None:
        with self._lock:
            blob_b64 = self._blobs.get(key)
        if not blob_b64:
            return None
        try:
            raw = base64.b64decode(blob_b64.encode("ascii"))
            return self.cipher.decrypt(raw)
        except Exception:
            return None

    def set(self, key: str, value: str) -> None:
        if not self.cipher.available():
            raise RuntimeError("Системне шифрування (DPAPI) недоступне — ключ не збережено")
        cleaned = value.strip()
        with self._lock:
            old = self.get(key)
            if old:
                unregister_secret(old)
            encrypted = self.cipher.encrypt(cleaned)
            self._blobs[key] = base64.b64encode(encrypted).decode("ascii")
            register_secret(cleaned)
            self._flush()

    def delete(self, key: str) -> None:
        with self._lock:
            old = self.get(key)
            if old:
                unregister_secret(old)
            if key in self._blobs:
                del self._blobs[key]
                self._flush()

    def clear_all(self) -> None:
        with self._lock:
            for key in list(self._blobs.keys()):
                old = self.get(key)
                if old:
                    unregister_secret(old)
            self._blobs.clear()
            self._flush()

    def _flush(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(self.path.suffix + ".tmp")
        tmp.write_text(json.dumps(self._blobs, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.path)
