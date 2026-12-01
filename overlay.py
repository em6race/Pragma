"""Non-focusing PySide6 stealth overlay with independent background alpha and Compact/Expanded views."""

from __future__ import annotations

import re
from typing import Callable

from PySide6.QtCore import QPoint, QRect, Qt, QTimer, Signal
from PySide6.QtGui import QColor, QGuiApplication, QPainter, QPainterPath, QPen
from PySide6.QtWidgets import (
    QApplication,
    QDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QScrollArea,
    QSizeGrip,
    QTabWidget,
    QTextBrowser,
    QVBoxLayout,
    QWidget,
)

from config import OverlaySettings
from session.controller import AnswerState, AppSnapshot
from ui.win32_utils import apply_window_stealth, sanitize_bounds

_CODE_FENCE_RE = re.compile(r"```[\w+-]*\n([\s\S]*?)```", re.MULTILINE)


def _extract_code_blocks(text: str) -> list[str]:
    return [m.group(1).strip() for m in _CODE_FENCE_RE.finditer(text or "") if m.group(1).strip()]


def _split_say_and_points(say_text: str, points_text: str) -> tuple[str, list[str]]:
    bullets: list[str] = []
    for line in (points_text or "").splitlines():
        s = line.strip()
        if s.startswith(("•", "-", "*")):
            bullets.append(s.lstrip("•-* ").strip())
    return (say_text or "").strip(), bullets


class StealthOverlay(QWidget):
    """Always-on-top, non-focusing overlay excluded from capture where supported."""

    answer_now_requested = Signal()
    voice_screen_requested = Signal()
    expand_toggled = Signal(bool)
    bounds_changed = Signal(dict)
    confirm_candidate_requested = Signal(str)
    dismiss_candidate_requested = Signal(str)

    COMPACT_MIN_H = 135
    COMPACT_MAX_H = 440

    def __init__(self, settings: OverlaySettings, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._bg_alpha = max(0.15, min(1.0, float(settings.bg_alpha)))
        self._font_scale = max(0.8, min(1.6, float(settings.font_scale)))
        self._expanded = bool(settings.expanded)
        self._protect_capture = bool(settings.protect_capture)
        self._click_through = bool(settings.click_through)
        self._waiting_qid: str | None = None

        self._drag_offset: QPoint | None = None
        self._last_snap: AppSnapshot | None = None
        self._copied_timer = QTimer(self)
        self._copied_timer.setSingleShot(True)

        self._bounds_timer = QTimer(self)
        self._bounds_timer.setSingleShot(True)
        self._bounds_timer.setInterval(350)
        self._bounds_timer.timeout.connect(self._emit_bounds)

        self.setWindowFlags(
            Qt.WindowType.Tool
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint
            | Qt.WindowType.WindowDoesNotAcceptFocus
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivating, True)
        self.setMinimumSize(320, 120)

        rect = sanitize_bounds(settings.bounds, QGuiApplication.screens())
        self.setGeometry(rect)

        self._build_ui()
        self._apply_styles()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(12, 10, 12, 10)
        root.setSpacing(6)

        # Header (drag handle)
        self._header = QWidget()
        self._header.setCursor(Qt.CursorShape.OpenHandCursor)
        hl = QHBoxLayout(self._header)
        hl.setContentsMargins(0, 0, 0, 0)
        hl.setSpacing(6)

        self._dot = QLabel("●")
        self._dot.setFixedWidth(14)
        self._state_lbl = QLabel("Готовий")
        self._shield_lbl = QLabel("◈")
        self._shield_lbl.setToolTip("WDA_EXCLUDEFROMCAPTURE")
        self._shield_lbl.setStyleSheet("color: #2ea44f; font-size: 13px;")

        self._btn_answer = self._make_head_btn("↵", "Відповісти зараз (Ctrl+Alt+Enter)", self.answer_now_requested.emit)
        self._btn_vs = self._make_head_btn("👁", "Голос + Екран (Ctrl+Alt+G)", self.voice_screen_requested.emit)
        self._btn_expand = self._make_head_btn("⤢", "Розгорнути / Згорнути (Ctrl+Alt+E)", self._on_toggle_expand)
        self._btn_hide = self._make_head_btn("×", "Сховати (Ctrl+Alt+H)", self.hide)

        hl.addWidget(self._dot)
        hl.addWidget(self._state_lbl)
        hl.addWidget(self._shield_lbl)
        hl.addStretch(1)
        hl.addWidget(self._btn_answer)
        hl.addWidget(self._btn_vs)
        hl.addWidget(self._btn_expand)
        hl.addWidget(self._btn_hide)
        root.addWidget(self._header)

        # Notice / Budget alert banner
        self._notice_lbl = QLabel("")
        self._notice_lbl.setWordWrap(True)
        self._notice_lbl.setStyleSheet("color: #fbbf24; font-size: 11px; padding: 2px 4px;")
        self._notice_lbl.hide()
        root.addWidget(self._notice_lbl)

        # WaitingCard (when reading an answer and a new question arrives)
        self._waiting_card = QFrame()
        self._waiting_card.setStyleSheet(
            "QFrame { background-color: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 6px; }"
        )
        wl = QHBoxLayout(self._waiting_card)
        wl.setContentsMargins(8, 5, 8, 5)
        wl.setSpacing(6)
        self._waiting_lbl = QLabel("")
        self._waiting_lbl.setWordWrap(True)
        self._waiting_lbl.setStyleSheet("color: #fde68a; font-size: 12px; border: none; background: transparent;")
        _wait_btn_css = (
            "QPushButton { background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.16); "
            "border-radius: 5px; color: #fde68a; padding: 0px; font-weight: 700; }"
            "QPushButton:hover { background: rgba(245,158,11,0.32); color: #ffffff; }"
        )
        self._waiting_go = QPushButton("↵")
        self._waiting_go.setFixedSize(26, 22)
        self._waiting_go.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self._waiting_go.setToolTip("Перейти до цього питання")
        self._waiting_go.setStyleSheet(_wait_btn_css)
        self._waiting_go.clicked.connect(lambda: self._waiting_qid and self.confirm_candidate_requested.emit(self._waiting_qid))
        self._waiting_drop = QPushButton("×")
        self._waiting_drop.setFixedSize(24, 22)
        self._waiting_drop.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self._waiting_drop.setToolTip("Прибрати питання")
        self._waiting_drop.setStyleSheet(_wait_btn_css)
        self._waiting_drop.clicked.connect(lambda: self._waiting_qid and self.dismiss_candidate_requested.emit(self._waiting_qid))
        wl.addWidget(self._waiting_lbl, 1)
        wl.addWidget(self._waiting_go)
        wl.addWidget(self._waiting_drop)
        self._waiting_card.hide()
        root.addWidget(self._waiting_card)

        # Compact scrollable body
        self._compact_scroll = QScrollArea()
        self._compact_scroll.setWidgetResizable(True)
        self._compact_scroll.setFrameShape(QFrame.Shape.NoFrame)
        self._compact_scroll.setStyleSheet(
            "QScrollArea { background: transparent; border: none; }"
            "QScrollBar:vertical { background: transparent; width: 6px; margin: 2px; }"
            "QScrollBar::handle:vertical { background: rgba(148,163,184,0.35); border-radius: 3px; min-height: 20px; }"
            "QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical { height: 0px; }"
        )
        self._compact_inner = QWidget()
        self._compact_inner.setStyleSheet("background: transparent;")
        cil = QVBoxLayout(self._compact_inner)
        cil.setContentsMargins(0, 2, 0, 2)
        cil.setSpacing(6)

        self._q_lbl = QLabel("")
        self._q_lbl.setWordWrap(True)
        self._q_lbl.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        self._say_lbl = QLabel("")
        self._say_lbl.setWordWrap(True)
        self._say_lbl.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        self._points_lbl = QLabel("")
        self._points_lbl.setWordWrap(True)
        self._points_lbl.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)

        cil.addWidget(self._q_lbl)
        cil.addWidget(self._say_lbl)
        cil.addWidget(self._points_lbl)
        cil.addStretch(1)
        self._compact_scroll.setWidget(self._compact_inner)
        root.addWidget(self._compact_scroll, 1)

        # Expanded tabs
        self._tabs = QTabWidget()
        self._tabs.setStyleSheet(
            """
            QTabWidget::pane { border: none; background: transparent; }
            QTabBar::tab { background: transparent; color: #9aa4b2; padding: 5px 8px; border-bottom: 2px solid transparent; font-size: 12px; }
            QTabBar::tab:selected { color: #ffffff; border-bottom: 2px solid #f59e0b; }
            QTabBar QToolButton { background: #171a21; color: #e6edf3; border: 1px solid #2e3545; border-radius: 4px; }
            QTextBrowser { background: transparent; border: none; color: #e6edf3; }
            QScrollBar:vertical { background: transparent; width: 6px; margin: 2px; }
            QScrollBar::handle:vertical { background: rgba(148,163,184,0.35); border-radius: 3px; min-height: 20px; }
            QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical { height: 0px; }
            """
        )
        self._tab_answer = QTextBrowser()
        self._tab_answer.setOpenExternalLinks(False)
        self._tab_code = QWidget()
        self._tab_code_layout = QVBoxLayout(self._tab_code)
        self._tab_code_layout.setContentsMargins(0, 4, 0, 0)
        self._tab_code_browser = QTextBrowser()
        self._btn_copy_code = QPushButton("Копіювати код")
        self._btn_copy_code.clicked.connect(self._copy_latest_code)
        self._copied_timer.timeout.connect(lambda: self._btn_copy_code.setText("Копіювати код"))
        self._tab_code_layout.addWidget(self._tab_code_browser, 1)
        self._tab_code_layout.addWidget(self._btn_copy_code, 0, Qt.AlignmentFlag.AlignRight)

        self._tab_deep = QTextBrowser()
        self._tab_tx = QTextBrowser()

        self._tabs.addTab(self._tab_answer, "Відповідь")
        self._tabs.addTab(self._tab_code, "Рядки / Код")
        self._tabs.addTab(self._tab_deep, "Докладно")
        self._tabs.addTab(self._tab_tx, "Транскрипт")
        self._tabs.currentChanged.connect(self._on_tab_changed)
        root.addWidget(self._tabs, 1)

        # Footer provenance + resize grip
        footer = QHBoxLayout()
        footer.setContentsMargins(0, 0, 0, 0)
        self._prov_lbl = QLabel("")
        self._prov_lbl.setStyleSheet("color: #7c8596; font-size: 11px;")
        self._grip = QSizeGrip(self)
        self._grip.setFixedSize(14, 14)
        footer.addWidget(self._prov_lbl, 1)
        footer.addWidget(self._grip)
        root.addLayout(footer)

        self._sync_expand_visibility()

    def _make_head_btn(self, text: str, tip: str, cb: Callable[[], None]) -> QPushButton:
        b = QPushButton(text)
        b.setFixedSize(26, 22)
        b.setToolTip(tip)
        b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        b.setStyleSheet(
            "QPushButton { background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.10); "
            "border-radius: 5px; color: #cbd5e1; padding: 0px; font-weight: 600; }"
            "QPushButton:hover { background: rgba(245,158,11,0.22); color: #ffffff; }"
        )
        b.clicked.connect(cb)
        return b

    def _apply_styles(self) -> None:
        fs_say = int(round(16 * self._font_scale))
        fs_body = int(round(13 * self._font_scale))
        fs_q = int(round(12 * self._font_scale))
        self._state_lbl.setStyleSheet("color: #cbd5e1; font-size: 12px; font-weight: 600;")
        self._q_lbl.setStyleSheet(f"color: #94a3b8; font-size: {fs_q}px; font-style: italic;")
        self._say_lbl.setStyleSheet(f"color: #ffffff; font-size: {fs_say}px; font-weight: 600;")
        self._points_lbl.setStyleSheet(f"color: #e2e8f0; font-size: {fs_body}px;")
        for tb in (self._tab_answer, self._tab_code_browser, self._tab_deep, self._tab_tx):
            tb.setStyleSheet(f"background: transparent; border: none; color: #e6edf3; font-size: {fs_body}px;")

    def apply_overlay_settings(self, st: OverlaySettings) -> None:
        self._bg_alpha = max(0.15, min(1.0, float(st.bg_alpha)))
        self._font_scale = max(0.8, min(1.6, float(st.font_scale)))
        self._expanded = bool(st.expanded)
        self._protect_capture = bool(st.protect_capture)
        self._click_through = bool(st.click_through)
        self._apply_styles()
        self._sync_expand_visibility()
        self._refresh_win32_flags()
        self.update()

    def set_click_through(self, enabled: bool) -> None:
        self._click_through = enabled
        self._refresh_win32_flags()

    def _refresh_win32_flags(self) -> None:
        try:
            hwnd = int(self.winId())
            apply_window_stealth(
                hwnd,
                protect_capture=self._protect_capture,
                no_activate=True,
                click_through=self._click_through,
            )
        except Exception:
            pass

    def showEvent(self, event) -> None:  # type: ignore[override]
        super().showEvent(event)
        self._refresh_win32_flags()

    def show_inactive(self) -> None:
        self.show()
        self._refresh_win32_flags()

    def paintEvent(self, event) -> None:  # type: ignore[override]
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        path = QPainterPath()
        rect = QRect(1, 1, self.width() - 2, self.height() - 2)
        path.addRoundedRect(rect, 10, 10)
        alpha_byte = int(round(self._bg_alpha * 255))
        painter.fillPath(path, QColor(15, 18, 25, alpha_byte))
        painter.setPen(QPen(QColor(46, 56, 74, min(255, alpha_byte + 40)), 1.2))
        painter.drawPath(path)

    def mousePressEvent(self, event) -> None:  # type: ignore[override]
        if event.button() == Qt.MouseButton.LeftButton and event.position().y() <= 38:
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()
            self._header.setCursor(Qt.CursorShape.ClosedHandCursor)

    def mouseMoveEvent(self, event) -> None:  # type: ignore[override]
        if self._drag_offset is not None and event.buttons() & Qt.MouseButton.LeftButton:
            self.move(event.globalPosition().toPoint() - self._drag_offset)
            self._bounds_timer.start()

    def mouseReleaseEvent(self, event) -> None:  # type: ignore[override]
        if self._drag_offset is not None:
            self._drag_offset = None
            self._header.setCursor(Qt.CursorShape.OpenHandCursor)
            self._bounds_timer.start()

    def resizeEvent(self, event) -> None:  # type: ignore[override]
        super().resizeEvent(event)
        if self._expanded:
            self._bounds_timer.start()

    def _emit_bounds(self) -> None:
        g = self.geometry()
        self.bounds_changed.emit({"x": g.x(), "y": g.y(), "w": g.width(), "h": g.height()})

    def _on_toggle_expand(self) -> None:
        self._expanded = not self._expanded
        self._sync_expand_visibility()
        self.expand_toggled.emit(self._expanded)
        if self._expanded:
            self.resize(max(self.width(), 540), max(self.height(), 460))
        else:
            self._fit_compact_height()

    def _sync_expand_visibility(self) -> None:
        self._compact_scroll.setVisible(not self._expanded)
        self._tabs.setVisible(self._expanded)
        self._btn_expand.setText("▭" if self._expanded else "⤢")

    def _on_tab_changed(self, idx: int) -> None:
        if idx == 2 and self._last_snap and "deep" not in self._last_snap.answers:
            # Trigger deep answer lazily when user opens Докладно tab
            self.expand_toggled.emit(True)

    def scroll_step(self, direction: int) -> None:
        bar = self._compact_scroll.verticalScrollBar() if not self._expanded else self._tab_answer.verticalScrollBar()
        bar.setValue(bar.value() + direction * 110)

    def _fit_compact_height(self) -> None:
        if self._expanded:
            return
        self._compact_inner.adjustSize()
        content_h = self._compact_inner.sizeHint().height()
        chrome_h = 84 + (36 if self._waiting_card.isVisible() else 0) + (24 if self._notice_lbl.isVisible() else 0)
        want_h = max(self.COMPACT_MIN_H, min(self.COMPACT_MAX_H, content_h + chrome_h))
        if abs(want_h - self.height()) > 8:
            self.resize(self.width(), want_h)

    def _copy_latest_code(self) -> None:
        if not self._last_snap:
            return
        all_texts = [a.text for a in self._last_snap.answers.values() if a.text]
        blocks = []
        for t in all_texts:
            blocks.extend(_extract_code_blocks(t))
        text_to_copy = "\n\n".join(blocks) if blocks else self._tab_code_browser.toPlainText()
        if text_to_copy:
            QApplication.clipboard().setText(text_to_copy)
            self._btn_copy_code.setText("Скопійовано ✓")
            self._copied_timer.start(1500)

    def update_snapshot(self, snap: AppSnapshot) -> None:
        self._last_snap = snap
        state_map = {
            "listening": ("#2ea44f", "Слухаю…"),
            "partial_transcript": ("#2ea44f", "Розпізнаю…"),
            "question_candidate": ("#f59e0b", "Можливе питання"),
            "question_confirmed": ("#f59e0b", "Питання"),
            "generating": ("#38bdf8", "Генерую…"),
            "answer_ready": ("#2ea44f", "Відповідь готова"),
            "paused": ("#f59e0b", "Пауза"),
            "stopped": ("#64748b", "Зупинено"),
            "idle": ("#64748b", "Готовий"),
            "error": ("#e5534b", "Помилка"),
        }
        dot_color, state_text = state_map.get(snap.conv_state, ("#64748b", snap.conv_state))
        self._dot.setStyleSheet(f"color: {dot_color}; font-size: 13px;")
        self._state_lbl.setText(state_text)
        self._shield_lbl.setVisible(snap.protection_ok)

        notice = snap.budget_blocked or snap.notice
        if notice:
            self._notice_lbl.setText(notice)
            self._notice_lbl.show()
        else:
            self._notice_lbl.hide()

        # WaitingCard / Candidate
        wait_item = snap.waiting or (snap.candidates[-1] if snap.candidates and not snap.active_question else None)
        if wait_item:
            prefix = "Наступне питання: " if wait_item.held else "Почуто (натисніть ↵): "
            self._waiting_lbl.setText(f"{prefix}{wait_item.text}")
            self._waiting_qid = wait_item.question_id
            self._waiting_card.show()
        else:
            self._waiting_qid = None
            self._waiting_card.hide()

        # Question & Answers
        q = snap.active_question
        if q:
            self._q_lbl.setText(f"« {q.text}")
            self._q_lbl.show()
        elif snap.partial_text:
            self._q_lbl.setText(f"🎙 {snap.partial_text} …")
            self._q_lbl.show()
        else:
            self._q_lbl.hide()

        ans_map = snap.answers
        say_ans = ans_map.get("say") or ans_map.get("screen") or ans_map.get("line_breakdown")
        pts_ans = ans_map.get("points")
        deep_ans = ans_map.get("deep")

        if say_ans and say_ans.error_message:
            self._say_lbl.setText(f"⚠ {say_ans.error_message}")
            self._points_lbl.setText("")
        else:
            say_txt, bullets = _split_say_and_points(say_ans.text if say_ans else "", pts_ans.text if pts_ans else "")
            self._say_lbl.setText(say_txt or ("Думаю…" if snap.conv_state == "generating" else ""))
            self._points_lbl.setText("\n".join(f"• {b}" for b in bullets) if bullets else (pts_ans.text if pts_ans and not bullets else ""))

        # Provenance footer
        prov_ans: AnswerState | None = say_ans or pts_ans or deep_ans
        if prov_ans and prov_ans.model:
            parts = [prov_ans.model]
            if prov_ans.first_token_ms is not None:
                parts.append(f"{prov_ans.first_token_ms / 1000.0:.1f} с")
            if prov_ans.status == "done":
                if prov_ans.cost_usd is None:
                    parts.append("ціна невідома")
                elif prov_ans.cost_usd == 0.0:
                    parts.append("локально")
                else:
                    parts.append(f"${prov_ans.cost_usd:.4f}")
            self._prov_lbl.setText(" · ".join(parts))
        else:
            self._prov_lbl.setText("")

        # Expanded tabs content
        self._tab_answer.setPlainText("\n\n".join(x for x in (self._say_lbl.text(), self._points_lbl.text()) if x))
        lb = ans_map.get("line_breakdown") or ans_map.get("screen") or deep_ans
        code_blocks = _extract_code_blocks("\n".join(a.text for a in ans_map.values() if a.text))
        if lb and lb.text:
            self._tab_code_browser.setPlainText(lb.text)
        elif code_blocks:
            self._tab_code_browser.setPlainText("\n\n---\n\n".join(code_blocks))
        else:
            self._tab_code_browser.setPlainText("Поки немає розбору коду або рядків.")

        self._tab_deep.setPlainText(deep_ans.text if deep_ans and deep_ans.text else "Натисніть Ctrl+Alt+E або відкрийте цю вкладку для докладного розбору.")
        tx_lines = [f"[{s['source']}] {s['text']}" for s in snap.transcript[-20:]]
        self._tab_tx.setPlainText("\n".join(tx_lines) if tx_lines else "Транскрипт порожній.")

        if not self._expanded:
            self._fit_compact_height()


# Legacy no-op compatibility helper
def choose_output_mode() -> str:
    return "both"
