"""System tray icon and context menu for Pragma."""

from __future__ import annotations

from PySide6.QtCore import Qt, Signal
from PySide6.QtGui import QAction, QColor, QIcon, QPainter, QPen, QPixmap
from PySide6.QtWidgets import QMenu, QSystemTrayIcon, QWidget


def generate_pragma_icon() -> QIcon:
    """Draw a crisp dark-slate & amber chevron tray/app icon without external asset files."""
    pm = QPixmap(64, 64)
    pm.fill(Qt.GlobalColor.transparent)
    p = QPainter(pm)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    p.setBrush(QColor("#151922"))
    p.setPen(QPen(QColor("#2c3445"), 2))
    p.drawRoundedRect(4, 4, 56, 56, 14, 14)

    p.setPen(QPen(QColor("#f59e0b"), 6, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap, Qt.PenJoinStyle.RoundJoin))
    p.drawLine(18, 28, 32, 16)
    p.drawLine(32, 16, 46, 28)

    p.setPen(QPen(QColor("#e6edf3"), 6, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap, Qt.PenJoinStyle.RoundJoin))
    p.drawLine(18, 44, 32, 32)
    p.drawLine(32, 32, 46, 44)
    p.end()
    return QIcon(pm)


class PragmaTray(QSystemTrayIcon):
    """Tray icon exposing quick defense actions even when dashboard is minimized."""

    open_dashboard_requested = Signal()
    toggle_overlay_requested = Signal()
    toggle_session_requested = Signal()
    snap_region_requested = Signal()
    panic_requested = Signal()
    quit_requested = Signal()

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(generate_pragma_icon(), parent)
        self.setToolTip("Pragma — Копілот захисту проєктів")
        self._menu = QMenu()

        self._act_open = QAction("Відкрити Pragma", self)
        self._act_overlay = QAction("Показати / сховати оверлей", self)
        self._act_session = QAction("Почати захист", self)
        self._act_snap = QAction("Виділити область екрана", self)
        self._act_panic = QAction("Аварійна зупинка (Panic)", self)
        self._act_quit = QAction("Вихід", self)

        self._act_open.triggered.connect(self.open_dashboard_requested.emit)
        self._act_overlay.triggered.connect(self.toggle_overlay_requested.emit)
        self._act_session.triggered.connect(self.toggle_session_requested.emit)
        self._act_snap.triggered.connect(self.snap_region_requested.emit)
        self._act_panic.triggered.connect(self.panic_requested.emit)
        self._act_quit.triggered.connect(self.quit_requested.emit)

        self._menu.addAction(self._act_open)
        self._menu.addAction(self._act_overlay)
        self._menu.addAction(self._act_session)
        self._menu.addAction(self._act_snap)
        self._menu.addSeparator()
        self._menu.addAction(self._act_panic)
        self._menu.addAction(self._act_quit)

        self.setContextMenu(self._menu)
        self.activated.connect(self._on_activated)

    def _on_activated(self, reason: QSystemTrayIcon.ActivationReason) -> None:
        if reason in (QSystemTrayIcon.ActivationReason.Trigger, QSystemTrayIcon.ActivationReason.DoubleClick):
            self.open_dashboard_requested.emit()

    def update_state(self, active: bool, paused: bool) -> None:
        if active and not paused:
            self.setToolTip("Pragma — слухає ментора")
            self._act_session.setText("Пауза прослуховування")
        elif active and paused:
            self.setToolTip("Pragma — пауза")
            self._act_session.setText("Продовжити прослуховування")
        else:
            self.setToolTip("Pragma — очікування")
            self._act_session.setText("Почати захист")
