"""Fullscreen region capture picker with Blur/Redact masking and defense action toolbar."""

from __future__ import annotations

import io
from typing import Callable

from PIL import Image
from PySide6.QtCore import QPoint, QRect, Qt, Signal
from PySide6.QtGui import QColor, QImage, QPainter, QPainterPath, QPen, QPixmap
from PySide6.QtWidgets import QFrame, QHBoxLayout, QLabel, QPushButton, QVBoxLayout, QWidget

import capture
from context.prompt import ScreenTask
from ui.win32_utils import apply_window_stealth


def _pil_to_qpixmap(img: Image.Image) -> QPixmap:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    qimg = QImage.fromData(buf.getvalue(), "PNG")
    return QPixmap.fromImage(qimg)


class RegionPickerOverlay(QWidget):
    """Captures a user-selected screen region with optional redaction rectangles and action choice."""

    submitted = Signal(bytes, str)  # (png_bytes, ScreenTask)
    cancelled = Signal()

    def __init__(
        self,
        pil_img: Image.Image,
        mon_geom: dict[str, int],
        *,
        protect_capture: bool = True,
        has_vision: bool = True,
    ) -> None:
        super().__init__()
        self._pil_img = pil_img
        self._pixmap = _pil_to_qpixmap(pil_img)
        self._mon = mon_geom
        self._protect = protect_capture
        self._has_vision = has_vision

        self._sel: QRect | None = None
        self._cur: QRect | None = None
        self._drag_origin: QPoint | None = None
        self._blur_mode = False
        self._blurs: list[QRect] = []

        self.setWindowFlags(
            Qt.WindowType.Tool
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint
        )
        self.setCursor(Qt.CursorShape.CrossCursor)
        self.setGeometry(mon_geom["left"], mon_geom["top"], mon_geom["width"], mon_geom["height"])

        self._build_bar()

    def _build_bar(self) -> None:
        self._bar = QFrame(self)
        self._bar.setStyleSheet(
            "QFrame { background-color: #171a21; border: 1px solid #303746; border-radius: 9px; }"
            "QPushButton { background-color: #212632; border: 1px solid #303746; border-radius: 6px; padding: 6px 10px; color: #e6edf3; font-size: 12px; }"
            "QPushButton:hover { background-color: #2c3344; }"
            "QPushButton#Primary { background-color: #f59e0b; color: #111317; border: none; font-weight: 700; }"
            "QPushButton#ActiveBlur { background-color: #2ea44f; color: #ffffff; border: none; font-weight: 600; }"
        )
        v = QVBoxLayout(self._bar)
        v.setContentsMargins(10, 8, 10, 8)
        v.setSpacing(6)

        row1 = QHBoxLayout()
        row1.setSpacing(6)
        b_explain = QPushButton("💬 Поясни простими словами")
        b_explain.setObjectName("Primary")
        b_explain.clicked.connect(lambda: self._submit("explain"))

        b_lines = QPushButton("🔍 Рядок за рядком")
        b_lines.clicked.connect(lambda: self._submit("line_breakdown"))

        b_theory = QPushButton("📚 Теорія з лекцій")
        b_theory.clicked.connect(lambda: self._submit("theory"))

        b_review = QPushButton("🛠 Код / Рев'ю")
        b_review.clicked.connect(lambda: self._submit("review"))

        row1.addWidget(b_explain)
        row1.addWidget(b_lines)
        row1.addWidget(b_theory)
        row1.addWidget(b_review)
        v.addLayout(row1)

        row2 = QHBoxLayout()
        row2.setSpacing(6)
        self._btn_blur = QPushButton("Замалювати (Blur)")
        self._btn_blur.clicked.connect(self._toggle_blur)
        b_cancel = QPushButton("Скасувати (Esc)")
        b_cancel.clicked.connect(self._cancel)
        hint = QLabel("Vision готовий" if self._has_vision else "Модель без Vision — працюватиме локальний OCR")
        hint.setStyleSheet("color: #9aa4b2; font-size: 11px; border: none; background: transparent;")
        row2.addWidget(self._btn_blur)
        row2.addWidget(b_cancel)
        row2.addWidget(hint, 1)
        v.addLayout(row2)
        self._bar.hide()

    def showEvent(self, event) -> None:  # type: ignore[override]
        super().showEvent(event)
        try:
            apply_window_stealth(int(self.winId()), protect_capture=self._protect, no_activate=False)
        except Exception:
            pass
        self.activateWindow()
        self.raise_()

    def keyPressEvent(self, event) -> None:  # type: ignore[override]
        if event.key() == Qt.Key.Key_Escape:
            self._cancel()

    def _toggle_blur(self) -> None:
        self._blur_mode = not self._blur_mode
        self._btn_blur.setObjectName("ActiveBlur" if self._blur_mode else "")
        self._btn_blur.style().unpolish(self._btn_blur)
        self._btn_blur.style().polish(self._btn_blur)
        self.setCursor(Qt.CursorShape.CrossCursor)

    def _cancel(self) -> None:
        self.close()
        self.cancelled.emit()

    def mousePressEvent(self, event) -> None:  # type: ignore[override]
        if event.button() != Qt.MouseButton.LeftButton:
            return
        pt = event.position().toPoint()
        if self._bar.isVisible() and self._bar.geometry().contains(pt):
            return
        if self._sel and not self._blur_mode:
            self._sel = None
            self._blurs.clear()
            self._bar.hide()
        self._drag_origin = pt
        self._cur = QRect(pt, pt)
        self.update()

    def mouseMoveEvent(self, event) -> None:  # type: ignore[override]
        if self._drag_origin is None:
            return
        self._cur = QRect(self._drag_origin, event.position().toPoint()).normalized()
        self.update()

    def mouseReleaseEvent(self, event) -> None:  # type: ignore[override]
        if self._drag_origin is None or self._cur is None:
            return
        self._drag_origin = None
        if self._cur.width() > 8 and self._cur.height() > 8:
            if self._blur_mode and self._sel is not None:
                self._blurs.append(self._cur)
            else:
                self._sel = self._cur
        self._cur = None
        self._position_bar()
        self.update()

    def _position_bar(self) -> None:
        if not self._sel:
            self._bar.hide()
            return
        self._bar.adjustSize()
        bw, bh = self._bar.width(), self._bar.height()
        x = max(8, min(self.width() - bw - 8, self._sel.x()))
        y = self._sel.bottom() + 10 if (self._sel.bottom() + bh + 16) < self.height() else max(8, self._sel.top() - bh - 10)
        self._bar.move(x, y)
        self._bar.show()

    def paintEvent(self, event) -> None:  # type: ignore[override]
        painter = QPainter(self)
        painter.drawPixmap(self.rect(), self._pixmap)

        shade = QPainterPath()
        shade.addRect(self.rect())
        if self._sel is not None:
            hole = QPainterPath()
            hole.addRect(self._sel)
            shade = shade.subtracted(hole)
        painter.fillPath(shade, QColor(0, 0, 0, 145))

        if self._sel is not None:
            painter.setPen(QPen(QColor("#f59e0b"), 2))
            painter.drawRect(self._sel)
        for b in self._blurs:
            painter.fillRect(b, QColor(122, 122, 122, 220))
        if self._cur is not None:
            color = QColor("#2ea44f") if (self._blur_mode and self._sel is not None) else QColor("#f59e0b")
            painter.setPen(QPen(color, 2, Qt.PenStyle.DashLine))
            painter.drawRect(self._cur)
        if self._sel is None and self._cur is None:
            painter.setPen(QColor("#ffffff"))
            painter.drawText(24, 34, "Виділіть область екрана мишею. Esc — скасувати.")

    def _submit(self, task: ScreenTask) -> None:
        if self._sel is None:
            return
        kx = self._pil_img.width / float(max(1, self.width()))
        ky = self._pil_img.height / float(max(1, self.height()))
        crop_box = (
            int(round(self._sel.left() * kx)),
            int(round(self._sel.top() * ky)),
            int(round(self._sel.right() * kx)),
            int(round(self._sel.bottom() * ky)),
        )
        redactions = [
            (
                int(round((b.left() - self._sel.left()) * kx)),
                int(round((b.top() - self._sel.top()) * ky)),
                int(round((b.right() - self._sel.left()) * kx)),
                int(round((b.bottom() - self._sel.top()) * ky)),
            )
            for b in self._blurs
        ]
        png_bytes = capture.prepare_image_for_llm(self._pil_img, crop_box=crop_box, redactions=redactions)
        self.close()
        self.submitted.emit(png_bytes, task)
