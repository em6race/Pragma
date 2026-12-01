"""Environment preflight checks for whisper.cpp (VC++ Redist, AVX, loopback port)."""

from __future__ import annotations

import ctypes
import os
import socket
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from .whisper_sidecar import diagnose_whisper_failure

VC_DLLS = ("vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "vcomp140.dll")

CheckState = Literal["ok", "fail", "unknown"]


@dataclass
class PreflightIssue:
    id: Literal["vcredist", "avx", "port", "server"]
    fatal: bool
    message: str


@dataclass
class EnvFacts:
    windows_build: int | None = None
    avx: CheckState = "unknown"
    avx2: CheckState = "unknown"
    vc_runtime: CheckState = "unknown"
    missing_dlls: list[str] = field(default_factory=list)
    loopback_port: CheckState = "unknown"


def _can_bind_loopback() -> bool:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            return True
    except OSError:
        return False


def _windows_build() -> int | None:
    if sys.platform != "win32":
        return None
    try:
        return int(sys.getwindowsversion().build)
    except Exception:
        return None


def _check_avx_win32(build: int | None) -> tuple[CheckState, CheckState]:
    if sys.platform != "win32" or (build or 0) < 19041:
        return "unknown", "unknown"
    try:
        k32 = ctypes.windll.kernel32
        # PF_AVX_INSTRUCTIONS_AVAILABLE = 40, PF_AVX2_INSTRUCTIONS_AVAILABLE = 41
        avx = "ok" if k32.IsProcessorFeaturePresent(40) else "fail"
        avx2 = "ok" if k32.IsProcessorFeaturePresent(41) else "fail"
        return avx, avx2
    except Exception:
        return "unknown", "unknown"


def check_environment() -> tuple[EnvFacts, list[PreflightIssue]]:
    """Inspect OS build, VC++ DLLs, CPU AVX support, and loopback binding before ASR download."""
    facts = EnvFacts()
    issues: list[PreflightIssue] = []

    if sys.platform == "win32":
        facts.windows_build = _windows_build()
        sys32 = Path(os.getenv("SystemRoot") or r"C:\Windows") / "System32"
        facts.missing_dlls = [dll for dll in VC_DLLS if not (sys32 / dll).is_file()]
        facts.vc_runtime = "fail" if facts.missing_dlls else "ok"
        if facts.missing_dlls:
            issues.append(
                PreflightIssue(
                    id="vcredist",
                    fatal=False,
                    message="Не знайдено Microsoft Visual C++ Redistributable 2015–2022 (x64): без нього whisper-server не запуститься (vc_redist.x64.exe).",
                )
            )
        facts.avx, facts.avx2 = _check_avx_win32(facts.windows_build)
        if facts.avx == "fail":
            issues.append(
                PreflightIssue(
                    id="avx",
                    fatal=True,
                    message="Процесор не підтримує AVX: готові збірки whisper.cpp для Windows не запустяться.",
                )
            )

    bind_ok = _can_bind_loopback()
    facts.loopback_port = "ok" if bind_ok else "fail"
    if not bind_ok:
        issues.append(
            PreflightIssue(
                id="port",
                fatal=True,
                message="Не вдалося відкрити локальний порт на 127.0.0.1 — перевірте антивірус або фаєрвол.",
            )
        )
    return facts, issues


def check_server(server_path: Path) -> list[PreflightIssue]:
    """Run `whisper-server.exe --help` after unpacking binary to confirm it starts cleanly."""
    issues: list[PreflightIssue] = []
    srv = Path(server_path)
    sys32 = Path(os.getenv("SystemRoot") or r"C:\Windows") / "System32"
    missing = [dll for dll in VC_DLLS if not (sys32 / dll).is_file() and not (srv.parent / dll).is_file()] if sys.platform == "win32" else []

    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    code: int | None = None
    output: list[str] = []
    try:
        proc = subprocess.run(
            [str(srv), "--help"],
            cwd=str(srv.parent),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
            creationflags=creation_flags,
        )
        code = proc.returncode
        combined = f"{proc.stdout or ''}\n{proc.stderr or ''}"
        output = [ln.strip() for ln in combined.splitlines() if ln.strip()][-24:]
    except Exception as exc:
        output = [str(exc)]

    hint = None if code == 0 else diagnose_whisper_failure(code, output)
    if missing and (code != 0 or hint == diagnose_whisper_failure(0xC0000135, [])):
        issues.append(
            PreflightIssue(
                id="vcredist",
                fatal=True,
                message="Не вистачає Microsoft Visual C++ Redistributable 2015–2022 (x64) — встановіть vc_redist.x64.exe і перезапустіть.",
            )
        )
    elif code != 0 and hint:
        issues.append(PreflightIssue(id="server", fatal=True, message=f"Пробний запуск whisper-server не вдався: {hint}"))
    return issues
