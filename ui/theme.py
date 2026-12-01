"""Dark Slate theme matching Magerko/copilot aesthetic for PySide6 widgets."""

APP_QSS = """
QMainWindow, QDialog, QWidget#DashboardRoot {
    background-color: #0f1115;
    color: #e6edf3;
    font-family: "Segoe UI", Arial, sans-serif;
    font-size: 13px;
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

QTabWidget::pane {
    border: none;
    margin-top: 8px;
}
QTabBar::tab {
    background: transparent;
    color: #8b95a5;
    padding: 8px 14px;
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

QListWidget {
    background-color: #101319;
    border: 1px solid #242936;
    border-radius: 8px;
    padding: 4px;
}
QListWidget::item {
    padding: 6px 8px;
    border-radius: 6px;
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
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
    height: 0px;
}
"""
