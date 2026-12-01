"""Dark Slate theme matching Magerko/copilot aesthetic for PySide6 widgets."""

APP_QSS = """
QMainWindow, QDialog, QWidget#DashboardRoot {
    background-color: #0f1115;
    color: #e6edf3;
    font-family: "Segoe UI", Arial, sans-serif;
    font-size: 13px;
}

QWidget {
    color: #e6edf3;
    font-family: "Segoe UI", Arial, sans-serif;
}

QScrollArea, QScrollArea > QWidget, QScrollArea > QWidget > QWidget {
    background-color: transparent;
    border: none;
}

QLabel {
    color: #e6edf3;
    background: transparent;
}

QCheckBox, QRadioButton {
    color: #e6edf3;
    background: transparent;
    spacing: 8px;
}

QCheckBox::indicator {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    border: 1px solid #3d465b;
    background-color: #101319;
}
QCheckBox::indicator:checked {
    background-color: #f59e0b;
    border-color: #f59e0b;
}

QWidget#Sidebar {
    background-color: #13161d;
    border-right: 1px solid #222733;
}

QPushButton#NavBtn {
    text-align: left;
    padding: 10px 14px;
    border: none;
    border-radius: 8px;
    color: #9aa4b2;
    background: transparent;
    font-size: 13px;
    font-weight: 500;
}
QPushButton#NavBtn:hover {
    background-color: #1b202b;
    color: #e6edf3;
}
QPushButton#NavBtn[active="true"] {
    background-color: #212735;
    color: #ffffff;
    font-weight: 600;
}

QFrame#Card {
    background-color: #171a21;
    border: 1px solid #242936;
    border-radius: 10px;
}

QLabel#PageTitle {
    font-size: 20px;
    font-weight: 700;
    color: #ffffff;
}
QLabel#SectionTitle {
    font-size: 15px;
    font-weight: 600;
    color: #f3f6fa;
}
QLabel#Muted {
    color: #8b95a5;
    font-size: 12px;
}

QPushButton {
    background-color: #212632;
    border: 1px solid #2e3545;
    border-radius: 7px;
    padding: 7px 14px;
    color: #e6edf3;
    font-weight: 500;
}
QPushButton:hover {
    background-color: #2a3140;
    border-color: #3d465b;
}
QPushButton:disabled {
    color: #5f6878;
    background-color: #181c24;
}
QPushButton[iconBtn="true"] {
    padding: 4px 0px;
}

QPushButton#PrimaryBtn {
    background-color: #f59e0b;
    border: none;
    color: #111317;
    font-weight: 700;
}
QPushButton#PrimaryBtn:hover {
    background-color: #fbbf24;
}

QPushButton#DangerBtn {
    background-color: #33191c;
    border: 1px solid #6b2930;
    color: #f87171;
}
QPushButton#DangerBtn:hover {
    background-color: #492126;
}

QLineEdit, QTextEdit, QPlainTextEdit, QComboBox, QSpinBox, QDoubleSpinBox {
    background-color: #101319;
    border: 1px solid #2a303d;
    border-radius: 6px;
    padding: 6px 10px;
    color: #e6edf3;
    selection-background-color: #f59e0b;
    selection-color: #111317;
}
QLineEdit:focus, QTextEdit:focus, QPlainTextEdit:focus, QComboBox:focus {
    border-color: #f59e0b;
}

QComboBox::drop-down {
    border: none;
    width: 24px;
}
QComboBox QAbstractItemView {
    background-color: #151922;
    border: 1px solid #2e3545;
    color: #e6edf3;
    selection-background-color: #252d3d;
    selection-color: #ffffff;
    outline: 0;
}

QSpinBox, QDoubleSpinBox {
    padding-right: 22px;
}
QSpinBox::up-button, QDoubleSpinBox::up-button,
QSpinBox::down-button, QDoubleSpinBox::down-button {
    background-color: #1c212c;
    border-left: 1px solid #2a303d;
    width: 18px;
}
QSpinBox::up-button:hover, QDoubleSpinBox::up-button:hover,
QSpinBox::down-button:hover, QDoubleSpinBox::down-button:hover {
    background-color: #2a3140;
}

QSlider::groove:horizontal {
    height: 6px;
    background: #222733;
    border-radius: 3px;
}
QSlider::sub-page:horizontal {
    background: #f59e0b;
    border-radius: 3px;
}
QSlider::handle:horizontal {
    background: #e6edf3;
    border: 1px solid #2e3545;
    width: 14px;
    height: 14px;
    margin: -4px 0;
    border-radius: 7px;
}

QTabWidget::pane {
    border: none;
    margin-top: 8px;
    background: transparent;
}
QTabBar::tab {
    background: transparent;
    color: #8b95a5;
    padding: 7px 11px;
    border-bottom: 2px solid transparent;
    font-weight: 500;
}
QTabBar::tab:selected {
    color: #ffffff;
    border-bottom: 2px solid #f59e0b;
}
QTabBar::tab:hover {
    color: #e6edf3;
}
QTabBar QToolButton {
    background-color: #171a21;
    color: #e6edf3;
    border: 1px solid #2a303d;
    border-radius: 4px;
}

QListWidget, QTextBrowser {
    background-color: #101319;
    border: 1px solid #242936;
    border-radius: 8px;
    padding: 4px;
    color: #e6edf3;
}
QListWidget::item {
    padding: 6px 8px;
    border-radius: 6px;
    color: #e6edf3;
}
QListWidget::item:selected {
    background-color: #232938;
    color: #ffffff;
}

QProgressBar {
    background-color: #101319;
    border: 1px solid #242936;
    border-radius: 5px;
    height: 10px;
    text-align: center;
}
QProgressBar::chunk {
    background-color: #f59e0b;
    border-radius: 4px;
}

QScrollBar:vertical {
    background: transparent;
    width: 8px;
    margin: 2px;
}
QScrollBar::handle:vertical {
    background: #2f3646;
    border-radius: 4px;
    min-height: 24px;
}
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical,
QScrollBar::add-page:vertical, QScrollBar::sub-page:vertical {
    height: 0px;
    background: transparent;
}
QScrollBar:horizontal {
    background: transparent;
    height: 8px;
    margin: 2px;
}
QScrollBar::handle:horizontal {
    background: #2f3646;
    border-radius: 4px;
    min-width: 24px;
}
QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal,
QScrollBar::add-page:horizontal, QScrollBar::sub-page:horizontal {
    width: 0px;
    background: transparent;
}
"""
