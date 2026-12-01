"""Screen capture text extraction (local Tesseract OCR fallback)."""

from .ocr import extract_text_local, ocr_available

__all__ = ["extract_text_local", "ocr_available"]
