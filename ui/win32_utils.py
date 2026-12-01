"""Win32 stealth window flags (WDA_EXCLUDEFROMCAPTURE, WS_EX_NOACTIVATE, click-through) and bounds checks."""

from __future__ import annotations

import sys
from typing import Sequence

from PySide6.QtCore import QRect
from PySide6.QtGui import QScreen

IS_WIN = sys.platform == "win32"

GWL_EXSTYLE = -20
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_LAYERED = 0x00080000
WS_EX_NOACTIVATE = 0x08000000

WDA_NONE = 0x00000000
WDA_EXCLUDEFROMCAPTURE = 0x00000011


def display_protection_supported() -> bool:
    """WDA_EXCLUDEFROMCAPTURE requires Windows 10 2004 (build 19041) or newer."""
    if not IS_WIN:
        return False
    try:
        return int(sys.getwindowsversion().build) >= 19041
    except Exception:
        return False


def apply_window_stealth(
    hwnd: int,
    *,
    protect_capture: bool = True,
    no_activate: bool = False,
    click_through: bool = False,
) -> bool:
    """Configure Win32 extended styles and capture exclusion on a native window handle."""
    if not IS_WIN or not hwnd:
        return False
    import ctypes

    user32 = ctypes.windll.user32
    style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
    style |= WS_EX_TOOLWINDOW
    if no_activate:
        style |= WS_EX_NOACTIVATE
    else:
        style &= ~WS_EX_NOACTIVATE
    if click_through:
        style |= WS_EX_TRANSPARENT | WS_EX_LAYERED
    else:
        style &= ~WS_EX_TRANSPARENT
    user32.SetWindowLongW(hwnd, GWL_EXSTYLE, style)

    if display_protection_supported():
        try:
            affinity = WDA_EXCLUDEFROMCAPTURE if protect_capture else WDA_NONE
            return bool(user32.SetWindowDisplayAffinity(hwnd, affinity))
        except Exception:
            return False
    return False


def default_overlay_rect(primary: QScreen | None) -> QRect:
    if primary is None:
        return QRect(80, 60, 480, 220)
    wa = primary.availableGeometry()
    w, h = 480, 220
    return QRect(wa.x() + wa.width() - w - 24, wa.y() + 24, w, h)


def sanitize_bounds(bounds: dict[str, int] | None, screens: Sequence[QScreen]) -> QRect:
    """Restore saved overlay bounds only if still visible on a connected monitor."""
    primary = screens[0] if screens else None
    if not bounds:
        return default_overlay_rect(primary)
    try:
        x = int(bounds["x"])
        y = int(bounds["y"])
        w = max(320, int(bounds.get("w", 480)))
        h = max(120, int(bounds.get("h", 220)))
    except Exception:
        return default_overlay_rect(primary)

    for scr in screens:
        wa = scr.availableGeometry()
        if x + 60 > wa.x() and x < wa.x() + wa.width() - 60 and y >= wa.y() - 10 and y < wa.y() + wa.height() - 40:
            return QRect(x, y, w, h)
    return default_overlay_rect(primary)
