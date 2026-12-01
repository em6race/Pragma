"""DPI-aware multi-monitor capture, redaction blur/fill, and LLM image sizing."""

from __future__ import annotations

import io
import sys
from dataclasses import dataclass

import mss
from PIL import Image, ImageDraw

IS_WIN = sys.platform == "win32"

if IS_WIN:
    import ctypes

    class _RECT(ctypes.Structure):
        _fields_ = [
            ("left", ctypes.c_long),
            ("top", ctypes.c_long),
            ("right", ctypes.c_long),
            ("bottom", ctypes.c_long),
        ]

    class _POINT(ctypes.Structure):
        _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


def enable_dpi_awareness() -> None:
    """Enable Per-Monitor v2 DPI awareness on Windows so coordinates match pixels 1:1."""
    if not IS_WIN:
        return
    try:
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


@dataclass(frozen=True)
class MonitorInfo:
    index: int
    left: int
    top: int
    width: int
    height: int
    label: str


def get_mouse_position() -> tuple[int, int]:
    if IS_WIN:
        pt = _POINT()
        ctypes.windll.user32.GetCursorPos(ctypes.byref(pt))
        return int(pt.x), int(pt.y)
    return 0, 0


def _get_foreground_center() -> tuple[int, int] | None:
    if not IS_WIN:
        return None
    try:
        hwnd = ctypes.windll.user32.GetForegroundWindow()
        if not hwnd:
            return None
        rc = _RECT()
        if ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(rc)):
            return (rc.left + rc.right) // 2, (rc.top + rc.bottom) // 2
    except Exception:
        pass
    return None


def list_monitors() -> list[MonitorInfo]:
    """Enumerate individual connected monitors (1-based index matching mss.monitors)."""
    with mss.MSS() as sct:
        out: list[MonitorInfo] = []
        for idx, m in enumerate(sct.monitors[1:], start=1):
            out.append(
                MonitorInfo(
                    index=idx,
                    left=int(m["left"]),
                    top=int(m["top"]),
                    width=int(m["width"]),
                    height=int(m["height"]),
                    label=f"Монітор {idx} ({m['width']}×{m['height']})",
                )
            )
        return out


def get_target_monitor(demo_monitor_index: int = 0) -> tuple[int, dict[str, int]]:
    """Resolve pinned demo monitor, or monitor under foreground window / mouse cursor."""
    with mss.MSS() as sct:
        mons = sct.monitors
        if len(mons) <= 1:
            return 0, dict(mons[0])

        if 1 <= demo_monitor_index < len(mons):
            return demo_monitor_index, dict(mons[demo_monitor_index])

        # Prefer foreground window center (where the IDE/terminal actually is), then cursor.
        for pt in (_get_foreground_center(), get_mouse_position()):
            if not pt:
                continue
            px, py = pt
            for idx, m in enumerate(mons[1:], start=1):
                if m["left"] <= px < m["left"] + m["width"] and m["top"] <= py < m["top"] + m["height"]:
                    return idx, dict(m)

        return 1, dict(mons[1])


def capture_monitor_image(demo_monitor_index: int = 0) -> tuple[Image.Image, dict[str, int]]:
    """Capture RGB PIL image of the target monitor along with its virtual-screen geometry."""
    enable_dpi_awareness()
    _, mon = get_target_monitor(demo_monitor_index)
    with mss.MSS() as sct:
        shot = sct.grab(mon)
        img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")
        return img, mon


def prepare_image_for_llm(
    img: Image.Image,
    *,
    crop_box: tuple[int, int, int, int] | None = None,
    redactions: list[tuple[int, int, int, int]] | tuple[tuple[int, int, int, int], ...] = (),
    max_width: int = 1600,
) -> bytes:
    """Crop, apply solid redaction rectangles over sensitive regions, resize, and encode PNG."""
    work = img.copy()
    if crop_box is not None:
        left, top, right, bottom = crop_box
        left = max(0, min(work.width - 1, left))
        top = max(0, min(work.height - 1, top))
        right = max(left + 1, min(work.width, right))
        bottom = max(top + 1, min(work.height, bottom))
        work = work.crop((left, top, right, bottom))

    if redactions:
        draw = ImageDraw.Draw(work)
        for rx1, ry1, rx2, ry2 in redactions:
            x1, x2 = sorted((max(0, rx1), min(work.width, rx2)))
            y1, y2 = sorted((max(0, ry1), min(work.height, ry2)))
            if x2 > x1 and y2 > y1:
                draw.rectangle((x1, y1, x2, y2), fill=(122, 122, 122))

    if work.width > max_width > 0:
        new_h = max(1, int(round(work.height * (max_width / float(work.width)))))
        work = work.resize((max_width, new_h), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    work.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def make_screenshot(demo_monitor_index: int = 0) -> io.BytesIO:
    """Legacy JPEG BytesIO screenshot helper."""
    img, _ = capture_monitor_image(demo_monitor_index)
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90, optimize=True)
    buf.seek(0)
    return buf
