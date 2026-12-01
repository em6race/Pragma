"""Build script for Pragma Windows executables (onefile .exe + onedir portable .zip)."""

from __future__ import annotations

import argparse
import hashlib
import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
DIST_DIR = ROOT / "dist"
BUILD_DIR = ROOT / "build"
ICON_PATH = ROOT / "resources" / "pragma.ico"

_EXCLUDED_MODULES = (
    "PySide6.QtWebEngineCore",
    "PySide6.QtWebEngineWidgets",
    "PySide6.QtWebEngineQuick",
    "PySide6.QtQuick",
    "PySide6.QtQml",
    "PySide6.Qt3DCore",
    "PySide6.Qt3DRender",
    "PySide6.QtMultimedia",
    "PySide6.QtMultimediaWidgets",
    "PySide6.QtPdf",
    "PySide6.QtPdfWidgets",
    "PySide6.QtCharts",
    "PySide6.QtDataVisualization",
    "PySide6.QtDesigner",
    "PySide6.QtSql",
    "PySide6.QtTest",
    "PySide6.QtBluetooth",
    "PySide6.QtNfc",
    "PySide6.QtPositioning",
    "PySide6.QtLocation",
    "PySide6.QtSensors",
    "PySide6.QtSerialPort",
    "PySide6.QtRemoteObjects",
    "PySide6.QtHelp",
    "tkinter",
    "matplotlib",
    "pytest",
)

_HIDDEN_IMPORTS = (
    "pyaudiowpatch",
    "keyboard",
    "mss",
    "pypdf",
    "docx",
    "bs4",
    "httpx",
    "httpcore",
    "dotenv",
)


def _draw_thick_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[int, int]],
    color: tuple[int, int, int, int],
    width: int,
) -> None:
    draw.line(pts, fill=color, width=width, joint="curve")
    r = width / 2.0
    for cx, cy in pts:
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)


def generate_icon(dest: Path = ICON_PATH) -> Path:
    """Render a multi-resolution Windows .ico matching Pragma's Dark Slate + Amber chevron branding."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    size = 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Dark Slate badge with subtle slate border
    pad = 32
    radius = 112
    draw.rounded_rectangle(
        (pad, pad, size - pad, size - pad),
        radius=radius,
        fill=(21, 25, 34, 255),
        outline=(44, 52, 69, 255),
        width=16,
    )

    stroke = 48
    # Upper Amber chevron
    _draw_thick_polyline(
        draw,
        [(144, 224), (256, 128), (368, 224)],
        (245, 158, 11, 255),
        stroke,
    )
    # Lower Frost chevron
    _draw_thick_polyline(
        draw,
        [(144, 352), (256, 256), (368, 352)],
        (230, 237, 243, 255),
        stroke,
    )

    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    img.save(dest, format="ICO", sizes=ico_sizes)
    return dest


def _pyinstaller_common_args(mode_flag: str, work_dir: Path) -> list[str]:
    sep = os.pathsep
    add_data = [
        f"{ROOT / 'resources' / 'silero_vad.onnx'}{sep}resources",
        f"{ROOT / 'prompts.json'}{sep}.",
        f"{ICON_PATH}{sep}resources",
    ]
    args = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--windowed",
        mode_flag,
        "--name",
        "Pragma",
        "--icon",
        str(ICON_PATH),
        "--distpath",
        str(DIST_DIR),
        "--workpath",
        str(work_dir),
        "--specpath",
        str(BUILD_DIR / "spec"),
    ]
    for item in add_data:
        args.extend(["--add-data", item])
    args.extend(
        [
            "--collect-binaries",
            "onnxruntime",
            "--collect-data",
            "onnxruntime",
            "--collect-all",
            "pyaudiowpatch",
            "--collect-data",
            "certifi",
        ]
    )
    for mod in _HIDDEN_IMPORTS:
        args.extend(["--hidden-import", mod])
    for mod in _EXCLUDED_MODULES:
        args.extend(["--exclude-module", mod])
    args.append(str(ROOT / "main.py"))
    return args


def _run_pyinstaller(mode: str) -> None:
    mode_flag = "--onefile" if mode == "onefile" else "--onedir"
    work_dir = BUILD_DIR / mode
    work_dir.mkdir(parents=True, exist_ok=True)
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    cmd = _pyinstaller_common_args(mode_flag, work_dir)
    print(f"[build_exe] Running PyInstaller ({mode})...")
    subprocess.run(cmd, cwd=ROOT, check=True)


def _zip_portable_dir() -> Path:
    src_dir = DIST_DIR / "Pragma"
    if not src_dir.is_dir():
        raise FileNotFoundError(f"Expected onedir output directory not found: {src_dir}")
    zip_path = DIST_DIR / "Pragma-win64-portable.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for file_path in sorted(src_dir.rglob("*")):
            if file_path.is_file():
                arcname = Path("Pragma") / file_path.relative_to(src_dir)
                zf.write(file_path, arcname.as_posix())
    return zip_path


def _write_checksums() -> Path:
    targets = [p for p in (DIST_DIR / "Pragma.exe", DIST_DIR / "Pragma-win64-portable.zip") if p.is_file()]
    lines: list[str] = []
    for path in targets:
        h = hashlib.sha256()
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                h.update(chunk)
        lines.append(f"{h.hexdigest()}  {path.name}")
    sums_path = DIST_DIR / "SHA256SUMS.txt"
    sums_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")
    return sums_path


def _verify_exe(exe_path: Path) -> None:
    if not exe_path.is_file():
        raise FileNotFoundError(f"Built executable not found: {exe_path}")
    with tempfile.TemporaryDirectory() as tmp:
        out_file = Path(tmp) / "self_check.txt"
        print(f"[build_exe] Verifying {exe_path} --self-check...")
        res = subprocess.run(
            [str(exe_path), "--self-check", "--self-check-out", str(out_file)],
            cwd=exe_path.parent,
            timeout=60,
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            raise RuntimeError(
                f"Self-check failed for {exe_path} (exit {res.returncode}):\n"
                f"stdout={res.stdout}\nstderr={res.stderr}"
            )
        if not out_file.is_file():
            raise RuntimeError(f"Self-check did not produce {out_file}")
        content = out_file.read_text(encoding="utf-8").strip()
        if "PRAGMA_SELF_CHECK_OK" not in content:
            raise RuntimeError(f"Unexpected self-check output in {exe_path}: {content!r}")
        print(f"[build_exe] Verified {exe_path.name}: {content}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build Pragma Windows executables.")
    parser.add_argument(
        "--target",
        choices=("onefile", "onedir", "both"),
        default="both",
        help="Build target (default: both).",
    )
    parser.add_argument("--verify", action="store_true", help="Run --self-check on built executables.")
    parser.add_argument("--icon-only", action="store_true", help="Only generate resources/pragma.ico and exit.")
    args = parser.parse_args()

    ico = generate_icon(ICON_PATH)
    print(f"[build_exe] Generated icon: {ico}")
    if args.icon_only:
        return 0

    built_exes: list[Path] = []
    if args.target in ("onedir", "both"):
        _run_pyinstaller("onedir")
        _zip_portable_dir()
        built_exes.append(DIST_DIR / "Pragma" / "Pragma.exe")

    if args.target in ("onefile", "both"):
        _run_pyinstaller("onefile")
        built_exes.append(DIST_DIR / "Pragma.exe")

    sums = _write_checksums()
    print(f"[build_exe] Checksums written to: {sums}")

    if args.verify:
        for exe in built_exes:
            _verify_exe(exe)

    for artifact in (DIST_DIR / "Pragma.exe", DIST_DIR / "Pragma-win64-portable.zip"):
        if artifact.is_file():
            size_mb = artifact.stat().st_size / (1024 * 1024)
            print(f"[build_exe] Ready: {artifact} ({size_mb:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
