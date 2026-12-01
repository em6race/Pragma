"""Local Tesseract OCR fallback supporting Slovak, Ukrainian, Russian, and English."""

from __future__ import annotations

import io
import shutil
from pathlib import Path

from PIL import Image
import pytesseract

_DEFAULT_TESS_PATHS = (
    Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
    Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
)


def _configure_tesseract_cmd() -> bool:
    if shutil.which("tesseract"):
        return True
    for p in _DEFAULT_TESS_PATHS:
        if p.is_file():
            pytesseract.pytesseract.tesseract_cmd = str(p)
            return True
    return False


def ocr_available() -> bool:
    """Return True if local Tesseract binary is reachable."""
    return _configure_tesseract_cmd()


def extract_text_local(image_bytes: bytes, langs: str = "slk+ukr+rus+eng") -> str:
    """Extract text locally via Tesseract, gracefully falling back if a lang pack is absent."""
    if not image_bytes:
        return ""
    if not _configure_tesseract_cmd():
        return ""
    try:
        img = Image.open(io.BytesIO(image_bytes))
    except Exception:
        return ""

    for lang_candidate in (langs, "ukr+rus+eng", "eng"):
        try:
            text = pytesseract.image_to_string(img, lang=lang_candidate)
            return text.strip()
        except pytesseract.TesseractError:
            continue
        except Exception:
            break
    return ""
