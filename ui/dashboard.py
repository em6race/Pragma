"""Modern Dark Slate PySide6 Dashboard for profiles, live session, history, and settings."""

from __future__ import annotations

import html
import threading
import uuid
from pathlib import Path
from typing import Any, Callable

from PySide6.QtCore import Qt, Signal
from PySide6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDoubleSpinBox,
    QFileDialog,
    QFormLayout,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QScrollArea,
    QSizePolicy,
    QSlider,
    QSpinBox,
    QStackedWidget,
    QTabWidget,
    QTextBrowser,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

import bot
import capture
from asr.assets import BINARIES, MODELS, AsrAssets, DownloadProgress
from asr.preflight import check_environment, check_server
from audio.loopback import list_playback_devices
from config import ProviderConfig, RoleTarget, SettingsStore
from providers.presets import PRESETS
from providers.registry import ProviderRegistry
from session.controller import AppSnapshot, SessionController
from storage.db import PragmaDB
from ui.theme import APP_QSS
from ui.tray import generate_pragma_icon
from ui.win32_utils import apply_window_stealth


def _make_card(title: str | None = None) -> tuple[QFrame, QVBoxLayout]:
    card = QFrame()
    card.setObjectName("Card")
    lay = QVBoxLayout(card)
    lay.setContentsMargins(16, 14, 16, 14)
    lay.setSpacing(10)
    if title:
        lbl = QLabel(title)
        lbl.setObjectName("SectionTitle")
        lbl.setWordWrap(True)
        lay.addWidget(lbl)
    return card, lay


def _configure_combo(cmb: QComboBox, min_chars: int = 12) -> QComboBox:
    """Prevent long QComboBox items from forcing layouts wider than the window."""
    cmb.setSizeAdjustPolicy(QComboBox.SizeAdjustPolicy.AdjustToMinimumContentsLengthWithIcon)
    cmb.setMinimumContentsLength(min_chars)
    cmb.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
    return cmb


def _configure_form(form: QFormLayout) -> QFormLayout:
    form.setFieldGrowthPolicy(QFormLayout.FieldGrowthPolicy.ExpandingFieldsGrow)
    form.setHorizontalSpacing(12)
    form.setVerticalSpacing(8)
    return form


class DashboardWindow(QMainWindow):
    """Main control dashboard for Pragma v2 (minimizes to system tray)."""

    # Background -> UI signals
    _models_loaded = Signal(str, list, str)  # (role_or_err, models, error)
    _provider_tested = Signal(object)  # ProviderTestReport
    _new_key_checked = Signal(object, str)  # (ProviderTestReport, tested_model)
    _tg_chat_detected = Signal(str, str)  # (chat_id, error)
    _tg_test_done = Signal(bool, str)
    _asr_progress = Signal(str, int, int)
    _asr_finished = Signal(bool, str)

    toggle_overlay_requested = Signal()
    hotkeys_updated = Signal()

    def __init__(
        self,
        *,
        store: SettingsStore,
        db: PragmaDB,
        registry: ProviderRegistry,
        controller: SessionController,
        asr_assets: AsrAssets,
    ) -> None:
        super().__init__()
        self.store = store
        self.db = db
        self.registry = registry
        self.ctrl = controller
        self.asr_assets = asr_assets
        self._quitting = False
        self._allow_close = False

        self.setWindowTitle("Pragma — Копілот захисту проєктів")
        self.setWindowIcon(generate_pragma_icon())
        self.resize(1120, 740)
        self.setMinimumSize(860, 580)
        self.setStyleSheet(APP_QSS)

        self._models_loaded.connect(self._on_models_loaded)
        self._provider_tested.connect(self._on_provider_tested)
        self._new_key_checked.connect(self._on_new_key_checked)
        self._tg_chat_detected.connect(self._on_tg_chat_detected)
        self._tg_test_done.connect(self._on_tg_test_done)
        self._asr_progress.connect(self._on_asr_progress)
        self._asr_finished.connect(self._on_asr_finished)

        self._build_shell()
        self._refresh_all_views()

    def set_quitting(self) -> None:
        self._allow_close = True

    def showEvent(self, event) -> None:  # type: ignore[override]
        super().showEvent(event)
        try:
            apply_window_stealth(
                int(self.winId()),
                protect_capture=self.store.get().overlay.protect_capture,
                no_activate=False,
            )
        except Exception:
            pass

    def closeEvent(self, event) -> None:  # type: ignore[override]
        if not self._allow_close:
            event.ignore()
            self.hide()
            return
        super().closeEvent(event)

    # ------------------------------------------------------------------
    # Shell Layout
    # ------------------------------------------------------------------
    def _build_shell(self) -> None:
        root = QWidget()
        root.setObjectName("DashboardRoot")
        self.setCentralWidget(root)
        h = QHBoxLayout(root)
        h.setContentsMargins(0, 0, 0, 0)
        h.setSpacing(0)

        # Sidebar
        sb = QWidget()
        sb.setObjectName("Sidebar")
        sb.setFixedWidth(196)
        sl = QVBoxLayout(sb)
        sl.setContentsMargins(14, 18, 14, 14)
        sl.setSpacing(6)

        brand = QLabel("⚡ Pragma")
        brand.setStyleSheet("font-size: 18px; font-weight: 700; color: #ffffff; padding: 4px 6px 12px 6px;")
        sl.addWidget(brand)

        self._nav_btns: list[QPushButton] = []
        nav_items = [
            "Головна",
            "Проєкти та лекції",
            "Live-сесія",
            "Історія",
            "Налаштування",
        ]
        for idx, title in enumerate(nav_items):
            btn = QPushButton(title)
            btn.setObjectName("NavBtn")
            btn.setProperty("active", idx == 0)
            btn.clicked.connect(lambda _=False, i=idx: self._switch_page(i))
            sl.addWidget(btn)
            self._nav_btns.append(btn)

        sl.addStretch(1)
        ver = QLabel("v2.0 · Захист проєктів")
        ver.setObjectName("Muted")
        sl.addWidget(ver)

        self._pages = QStackedWidget()
        self._pages.addWidget(self._build_home_page())
        self._pages.addWidget(self._build_profiles_page())
        self._pages.addWidget(self._build_live_page())
        self._pages.addWidget(self._build_history_page())
        self._pages.addWidget(self._build_settings_page())

        h.addWidget(sb)
        h.addWidget(self._pages, 1)

    def _switch_page(self, idx: int) -> None:
        self._pages.setCurrentIndex(idx)
        for i, btn in enumerate(self._nav_btns):
            btn.setProperty("active", i == idx)
            btn.style().unpolish(btn)
            btn.style().polish(btn)
        if idx == 3:
            self._refresh_history()
        elif idx == 1:
            self._refresh_profiles_view()

    # ------------------------------------------------------------------
    # Page 0: Home
    # ------------------------------------------------------------------
    def _build_home_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        title = QLabel("Готові до захисту проєкту?")
        title.setObjectName("PageTitle")
        lay.addWidget(title)

        top_row = QHBoxLayout()
        top_row.setSpacing(14)

        hero_card, hl = _make_card("Керування сесією")
        desc = QLabel("Слухає звук ментора з Discord/Zoom локально (whisper.cpp), шукає точні рядки в коді та лекціях і підказує відповідь у стелс-оверлеї або Telegram.")
        desc.setObjectName("Muted")
        desc.setWordWrap(True)
        hl.addWidget(desc)

        prof_row = QHBoxLayout()
        prof_row.setSpacing(8)
        prof_lbl = QLabel("Профіль:")
        prof_lbl.setObjectName("Muted")
        self._home_profile_combo = _configure_combo(QComboBox(), 16)
        self._home_profile_combo.currentIndexChanged.connect(self._on_home_profile_selected)
        prof_row.addWidget(prof_lbl)
        prof_row.addWidget(self._home_profile_combo, 1)
        hl.addLayout(prof_row)

        ctrl_row = QHBoxLayout()
        ctrl_row.setSpacing(8)
        self._home_start_btn = QPushButton("Почати захист")
        self._home_start_btn.setObjectName("PrimaryBtn")
        self._home_start_btn.setMinimumHeight(38)
        self._home_start_btn.clicked.connect(self._toggle_session_from_home)

        btn_ov = QPushButton("Оверлей")
        btn_ov.setToolTip("Показати або сховати стелс-оверлей")
        btn_ov.setMinimumHeight(38)
        btn_ov.clicked.connect(self.toggle_overlay_requested.emit)

        ctrl_row.addWidget(self._home_start_btn, 1)
        ctrl_row.addWidget(btn_ov)
        hl.addLayout(ctrl_row)
        hl.addStretch(1)

        status_card, stl = _make_card("Статус готовності")
        st_grid = QGridLayout()
        st_grid.setHorizontalSpacing(10)
        st_grid.setVerticalSpacing(6)
        st_grid.setColumnStretch(1, 1)
        self._status_labels: dict[str, QLabel] = {}
        for row_idx, (key, caption) in enumerate(
            (
                ("audio", "Звук (WASAPI)"),
                ("asr", "Whisper ASR"),
                ("llm", "Модель LLM"),
                ("vision", "Vision / OCR"),
                ("protection", "Захист вікна"),
                ("telegram", "Telegram"),
                ("network", "Мережа"),
            )
        ):
            k_lbl = QLabel(caption)
            k_lbl.setObjectName("Muted")
            v_lbl = QLabel("—")
            v_lbl.setAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)
            st_grid.addWidget(k_lbl, row_idx, 0)
            st_grid.addWidget(v_lbl, row_idx, 1)
            self._status_labels[key] = v_lbl
        stl.addLayout(st_grid)
        stl.addStretch(1)

        top_row.addWidget(hero_card, 1)
        top_row.addWidget(status_card, 1)
        lay.addLayout(top_row)

        bot_row = QHBoxLayout()
        bot_row.setSpacing(14)

        hk_card, hkl = _make_card("Гарячі клавіші під час захисту")
        self._hk_summary = QTextBrowser()
        self._hk_summary.setStyleSheet("background: transparent; border: none; color: #cbd5e1;")
        hkl.addWidget(self._hk_summary, 1)

        priv_card, pvl = _make_card("Що передається назовні")
        priv_info = QLabel(
            "• Аудіо нікуди не йде — розпізнається локально (whisper.cpp + Silero VAD).\n"
            "• Провайдеру LLM йдуть лише: питання ментора, релевантні рядки коду проєкту й фрагменти лекцій.\n"
            "• При увімкненні Offline-режиму працює тільки локальна Ollama (127.0.0.1).\n"
            "• Усі API-ключі й токени зашифровані через Windows DPAPI."
        )
        priv_info.setWordWrap(True)
        priv_info.setObjectName("Muted")
        pvl.addWidget(priv_info)
        pvl.addStretch(1)

        bot_row.addWidget(hk_card, 1)
        bot_row.addWidget(priv_card, 1)
        lay.addLayout(bot_row, 1)
        return page

    # ------------------------------------------------------------------
    # Page 1: Projects & Lectures
    # ------------------------------------------------------------------
    def _build_profiles_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)

        t = QLabel("Проєкти та лекції")
        t.setObjectName("PageTitle")
        lay.addWidget(t)

        bar = QHBoxLayout()
        self._prof_combo = _configure_combo(QComboBox(), 16)
        self._prof_combo.currentIndexChanged.connect(self._on_profile_combo_changed)
        btn_new = QPushButton("+ Новий профіль")
        btn_new.setObjectName("PrimaryBtn")
        btn_new.clicked.connect(self._create_new_profile)
        btn_del = QPushButton("Видалити")
        btn_del.setObjectName("DangerBtn")
        btn_del.clicked.connect(self._delete_current_profile)
        bar.addWidget(self._prof_combo, 1)
        bar.addWidget(btn_new)
        bar.addWidget(btn_del)
        lay.addLayout(bar)

        card, cl = _make_card("Параметри профілю захисту")
        form = _configure_form(QFormLayout())
        self._prof_name = QLineEdit()
        self._prof_dir = QLineEdit()
        dir_row = QHBoxLayout()
        btn_browse_dir = QPushButton("Обрати папку...")
        btn_browse_dir.clicked.connect(self._pick_project_dir)
        dir_row.addWidget(self._prof_dir, 1)
        dir_row.addWidget(btn_browse_dir)

        self._prof_lang = _configure_combo(QComboBox(), 14)
        for code, lbl in (("sk", "Словацька (SK)"), ("uk", "Українська (UK)"), ("ru", "Російська (RU)"), ("en", "Англійська (EN)"), ("auto", "Авто за мовою питання")):
            self._prof_lang.addItem(lbl, code)

        self._prof_bilingual = QCheckBox("Коротке пояснення українською (🇺🇦), коли відповідь іншою мовою")
        self._prof_notes = QTextEdit()
        self._prof_notes.setMaximumHeight(70)
        self._prof_notes.setPlaceholderText("Додаткові нотатки: напр. «Це Zadanie 2 з OS, bash-скрипт на Ubuntu 24.04»")

        form.addRow("Назва предмета / проєкту:", self._prof_name)
        form.addRow("Папка з кодом проєкту:", dir_row)
        form.addRow("Мова відповіді ментору:", self._prof_lang)
        form.addRow("", self._prof_bilingual)
        form.addRow("Нотатки профілю:", self._prof_notes)
        cl.addLayout(form)

        act_row = QHBoxLayout()
        btn_save_idx = QPushButton("Зберегти та проіндексувати код")
        btn_save_idx.setObjectName("PrimaryBtn")
        btn_save_idx.clicked.connect(self._save_and_reindex_profile)
        btn_add_docs = QPushButton("+ Додати лекції (PDF / DOCX / Moodle HTML / MD)")
        btn_add_docs.clicked.connect(self._add_lecture_files)
        act_row.addWidget(btn_save_idx)
        act_row.addWidget(btn_add_docs)
        cl.addLayout(act_row)
        lay.addWidget(card)

        docs_card, dl = _make_card("Проіндексовані матеріали та глосарій")
        self._docs_list = QListWidget()
        self._docs_stats = QLabel("Чанків: 0")
        self._docs_stats.setObjectName("Muted")
        btn_rm_doc = QPushButton("Видалити вибраний документ")
        btn_rm_doc.clicked.connect(self._remove_selected_doc)
        dl.addWidget(self._docs_list, 1)
        row_d = QHBoxLayout()
        row_d.addWidget(self._docs_stats, 1)
        row_d.addWidget(btn_rm_doc)
        dl.addLayout(row_d)
        lay.addWidget(docs_card, 1)
        return page

    # ------------------------------------------------------------------
    # Page 2: Live Session
    # ------------------------------------------------------------------
    def _build_live_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)

        t = QLabel("Live-сесія захисту")
        t.setObjectName("PageTitle")
        lay.addWidget(t)

        lvl_row = QHBoxLayout()
        lvl_lbl = QLabel("Рівень звуку ментора:")
        self._live_rms = QProgressBar()
        self._live_rms.setRange(0, 100)
        self._live_rms.setTextVisible(False)
        self._live_pause_btn = QPushButton("Пауза / Старт")
        self._live_pause_btn.clicked.connect(self.ctrl.toggle_pause)
        lvl_row.addWidget(lvl_lbl)
        lvl_row.addWidget(self._live_rms, 1)
        lvl_row.addWidget(self._live_pause_btn)
        lay.addLayout(lvl_row)

        tx_card, txl = _make_card("Живий транскрипт (подвійний клік — відповісти на фразу)")
        self._live_tx_list = QListWidget()
        self._live_tx_list.itemDoubleClicked.connect(lambda it: self.ctrl.ask_typed(it.text()))
        txl.addWidget(self._live_tx_list, 1)
        lay.addWidget(tx_card, 1)

        ask_row = QHBoxLayout()
        self._live_input = QLineEdit()
        self._live_input.setPlaceholderText("Введіть питання вручну (напр. «Що робить рядок 123?» або теорія з лекцій)...")
        self._live_input.returnPressed.connect(self._send_manual_question)
        b_ask = QPushButton("Запитати")
        b_ask.setObjectName("PrimaryBtn")
        b_ask.clicked.connect(self._send_manual_question)
        b_ask_scr = QPushButton("Запитати + Екран")
        b_ask_scr.clicked.connect(lambda: self._send_manual_question(with_screen=True))
        ask_row.addWidget(self._live_input, 1)
        ask_row.addWidget(b_ask)
        ask_row.addWidget(b_ask_scr)
        lay.addLayout(ask_row)

        ans_card, al = _make_card("Поточна відповідь")
        self._live_answer_view = QTextBrowser()
        self._live_answer_view.setMinimumHeight(170)
        al.addWidget(self._live_answer_view)
        lay.addWidget(ans_card)
        return page

    # ------------------------------------------------------------------
    # Page 3: History
    # ------------------------------------------------------------------
    def _build_history_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)

        t = QLabel("Історія захистів")
        t.setObjectName("PageTitle")
        lay.addWidget(t)

        split = QHBoxLayout()
        split.setSpacing(12)

        left_card, ll = _make_card("Сесії")
        self._hist_list = QListWidget()
        self._hist_list.currentRowChanged.connect(self._on_history_selected)
        ll.addWidget(self._hist_list, 1)

        btn_row = QHBoxLayout()
        b_md = QPushButton("Експорт MD")
        b_md.clicked.connect(lambda: self._export_history("md"))
        b_json = QPushButton("Експорт JSON")
        b_json.clicked.connect(lambda: self._export_history("json"))
        b_del = QPushButton("Видалити")
        b_del.setObjectName("DangerBtn")
        b_del.clicked.connect(self._delete_history_session)
        btn_row.addWidget(b_md)
        btn_row.addWidget(b_json)
        btn_row.addWidget(b_del)
        ll.addLayout(btn_row)

        right_card, rl = _make_card("Деталі сесії")
        self._hist_detail = QTextBrowser()
        rl.addWidget(self._hist_detail, 1)

        split.addWidget(left_card, 2)
        split.addWidget(right_card, 3)
        lay.addLayout(split, 1)
        return page

    # ------------------------------------------------------------------
    # Page 4: Settings (5 tabs)
    # ------------------------------------------------------------------
    def _build_settings_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(10)

        t = QLabel("Налаштування")
        t.setObjectName("PageTitle")
        lay.addWidget(t)

        tabs = QTabWidget()
        tabs.addTab(self._build_tab_providers(), "Провайдери й токени")
        tabs.addTab(self._build_tab_telegram(), "Telegram-пульт")
        tabs.addTab(self._build_tab_audio_asr(), "Мова і звук")
        tabs.addTab(self._build_tab_overlay_hotkeys(), "Оверлей і Хоткеї")
        tabs.addTab(self._build_tab_privacy_budget(), "Приватність і Ліміти")
        lay.addWidget(tabs, 1)
        return page

    def _build_tab_providers(self) -> QWidget:
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        inner = QWidget()
        lay = QVBoxLayout(inner)
        lay.setSpacing(12)

        # Connected providers list + add form
        c1, l1 = _make_card("Підключені провайдери (ключі шифруються в Windows DPAPI)")
        self._prov_list = QListWidget()
        self._prov_list.setMaximumHeight(110)
        l1.addWidget(self._prov_list)

        row_rm = QHBoxLayout()
        btn_rm_prov = QPushButton("Видалити вибраного")
        btn_rm_prov.setObjectName("DangerBtn")
        btn_rm_prov.clicked.connect(self._remove_selected_provider)
        row_rm.addStretch(1)
        row_rm.addWidget(btn_rm_prov)
        l1.addLayout(row_rm)

        form = _configure_form(QFormLayout())
        self._new_prov_preset = _configure_combo(QComboBox(), 14)
        for k, info in PRESETS.items():
            self._new_prov_preset.addItem(info.label, k)
        self._new_prov_preset.currentIndexChanged.connect(self._on_preset_changed)

        self._new_prov_label = QLineEdit()
        self._new_prov_url = QLineEdit()
        self._new_prov_key = QLineEdit()
        self._new_prov_key.setEchoMode(QLineEdit.EchoMode.Password)
        self._new_prov_key.setPlaceholderText("Вставте API-ключ (для Ollama/LM Studio залиште порожнім)")
        self._new_prov_key_hint = QLabel("")
        self._new_prov_key_hint.setOpenExternalLinks(True)
        self._new_prov_key_hint.setObjectName("Muted")
        self._new_prov_fallback = QCheckBox("Дозволити автоматичний fallback на цього провайдера")
        self._new_prov_fallback.setChecked(True)

        key_row = QHBoxLayout()
        btn_eye = QPushButton("👁")
        btn_eye.setProperty("iconBtn", True)
        btn_eye.setFixedWidth(36)
        btn_eye.clicked.connect(self._toggle_prov_key_eye)
        key_row.addWidget(self._new_prov_key, 1)
        key_row.addWidget(btn_eye)

        form.addRow("Пресет:", self._new_prov_preset)
        form.addRow("Назва:", self._new_prov_label)
        form.addRow("Base URL:", self._new_prov_url)
        form.addRow("API-ключ:", key_row)
        form.addRow("", self._new_prov_key_hint)
        form.addRow("", self._new_prov_fallback)
        l1.addLayout(form)

        add_row = QHBoxLayout()
        add_row.setSpacing(8)
        btn_add_prov = QPushButton("+ Додати / Оновити провайдера")
        btn_add_prov.setObjectName("PrimaryBtn")
        btn_add_prov.clicked.connect(self._save_new_provider)
        self._btn_check_new_key = QPushButton("Перевірити ключ")
        self._btn_check_new_key.setToolTip("Перевірити API-ключ і модель перед або після збереження")
        self._btn_check_new_key.clicked.connect(self._check_new_provider_key)
        add_row.addWidget(btn_add_prov)
        add_row.addWidget(self._btn_check_new_key)
        add_row.addStretch(1)
        l1.addLayout(add_row)

        self._new_prov_status = QLabel("")
        self._new_prov_status.setWordWrap(True)
        self._new_prov_status.setObjectName("Muted")
        l1.addWidget(self._new_prov_status)
        lay.addWidget(c1)

        # Role assignments + connection test
        c2, l2 = _make_card("Яка модель за що відповідає")
        self._role_widgets: dict[str, tuple[QComboBox, QComboBox]] = {}
        rf = _configure_form(QFormLayout())
        for role, caption in (
            ("quick_answer", "Швидка відповідь:"),
            ("deep_answer", "Докладний розбір:"),
            ("vision", "Скріни (Vision):"),
        ):
            r_row = QHBoxLayout()
            r_row.setSpacing(6)
            p_cmb = _configure_combo(QComboBox(), 8)
            m_cmb = _configure_combo(QComboBox(), 8)
            m_cmb.setEditable(True)
            p_cmb.currentIndexChanged.connect(lambda _=0, r=role: self._on_role_provider_changed(r))
            btn_ref = QPushButton("↻")
            btn_ref.setProperty("iconBtn", True)
            btn_ref.setFixedWidth(34)
            btn_ref.setToolTip("Завантажити список моделей із API")
            btn_ref.clicked.connect(lambda _=False, r=role: self._fetch_models_for_role(r))
            btn_test = QPushButton("Тест")
            btn_test.setToolTip("Перевірити підключення та Vision")
            btn_test.clicked.connect(lambda _=False, r=role: self._test_role_connection(r))
            r_row.addWidget(p_cmb, 2)
            r_row.addWidget(m_cmb, 3)
            r_row.addWidget(btn_ref)
            r_row.addWidget(btn_test)
            rf.addRow(caption, r_row)
            self._role_widgets[role] = (p_cmb, m_cmb)
        l2.addLayout(rf)

        self._prov_test_result = QLabel("")
        self._prov_test_result.setWordWrap(True)
        self._prov_test_result.setObjectName("Muted")
        l2.addWidget(self._prov_test_result)

        btn_save_roles = QPushButton("Зберегти призначення моделей")
        btn_save_roles.setObjectName("PrimaryBtn")
        btn_save_roles.clicked.connect(self._save_roles)
        l2.addWidget(btn_save_roles, 0, Qt.AlignmentFlag.AlignLeft)
        lay.addWidget(c2)
        lay.addStretch(1)

        self._on_preset_changed()
        scroll.setWidget(inner)
        return scroll

    def _build_tab_telegram(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        c, cl = _make_card("Прив’язка Telegram-бота (другий екран на телефоні та пульт)")

        info = QLabel(
            "1. Отримайте BOT_TOKEN у @BotFather і вставте нижче.\n"
            "2. Натисніть «Автовизначити Chat ID» і відправте /start вашому боту з телефону."
        )
        info.setObjectName("Muted")
        info.setWordWrap(True)
        cl.addWidget(info)

        form = _configure_form(QFormLayout())
        self._tg_enabled = QCheckBox("Увімкнути Telegram-бота")
        self._tg_token = QLineEdit()
        self._tg_token.setEchoMode(QLineEdit.EchoMode.Password)
        self._tg_token.setPlaceholderText("123456789:AAH...")
        self._tg_chat_id = QLineEdit()
        self._tg_chat_id.setPlaceholderText("Напр. 512345678")

        chat_row = QHBoxLayout()
        self._btn_tg_detect = QPushButton("Автовизначити Chat ID")
        self._btn_tg_detect.clicked.connect(self._detect_telegram_chat_id)
        chat_row.addWidget(self._tg_chat_id, 1)
        chat_row.addWidget(self._btn_tg_detect)

        self._out_mode_combo = _configure_combo(QComboBox(), 16)
        self._out_mode_combo.addItem("Оверлей + Telegram (Обидва)", "both")
        self._out_mode_combo.addItem("Тільки стелс-оверлей", "overlay")
        self._out_mode_combo.addItem("Тільки Telegram (на телефон)", "telegram")

        form.addRow("", self._tg_enabled)
        form.addRow("BOT_TOKEN:", self._tg_token)
        form.addRow("CHAT_ID:", chat_row)
        form.addRow("Куди показувати відповіді:", self._out_mode_combo)
        cl.addLayout(form)

        row_b = QHBoxLayout()
        btn_save = QPushButton("Зберегти Telegram")
        btn_save.setObjectName("PrimaryBtn")
        btn_save.clicked.connect(self._save_telegram_settings)
        btn_test = QPushButton("Надіслати тест у Telegram")
        btn_test.clicked.connect(self._send_telegram_test)
        row_b.addWidget(btn_save)
        row_b.addWidget(btn_test)
        row_b.addStretch(1)
        cl.addLayout(row_b)

        self._tg_status_lbl = QLabel("")
        self._tg_status_lbl.setObjectName("Muted")
        cl.addWidget(self._tg_status_lbl)

        lay.addWidget(c)
        lay.addStretch(1)
        return page

    def _build_tab_audio_asr(self) -> QWidget:
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        inner = QWidget()
        lay = QVBoxLayout(inner)
        lay.setSpacing(12)

        c1, l1 = _make_card("Звук ментора (Windows WASAPI Loopback)")
        dev_row = QHBoxLayout()
        self._audio_dev_combo = _configure_combo(QComboBox(), 16)
        btn_ref_dev = QPushButton("↻ Оновити")
        btn_ref_dev.clicked.connect(self._populate_audio_devices)
        dev_row.addWidget(self._audio_dev_combo, 1)
        dev_row.addWidget(btn_ref_dev)
        l1.addLayout(dev_row)
        lay.addWidget(c1)

        c2, l2 = _make_card("Локальне розпізнавання мовлення (whisper.cpp + Silero VAD)")
        form = _configure_form(QFormLayout())
        self._asr_profile_combo = _configure_combo(QComboBox(), 16)
        self._asr_profile_combo.addItem("Швидка (CPU) — Base (148 МБ + 9 МБ рушій)", ("cpu", "base"))
        self._asr_profile_combo.addItem("Точніша (CPU) — Small (488 МБ + 9 МБ рушій)", ("cpu", "small"))
        self._asr_profile_combo.addItem("NVIDIA CUDA — Large v3 Turbo (574 МБ + CUDA)", ("cuda", "turbo"))

        self._asr_lang_combo = _configure_combo(QComboBox(), 16)
        for code, lbl in (("sk", "Словацька (SK)"), ("uk", "Українська (UK)"), ("ru", "Російська (RU)"), ("en", "Англійська (EN)"), ("auto", "Змішана — автовизначення (повільніше)")):
            self._asr_lang_combo.addItem(lbl, code)

        self._asr_pause_combo = _configure_combo(QComboBox(), 16)
        self._asr_pause_combo.addItem("Стандарт (пауза 0.7 с — ціліші фрази)", 700)
        self._asr_pause_combo.addItem("Швидше (пауза 0.4 с — менша затримка)", 400)

        self._auto_answer_chk = QCheckBox("Автовідповідь одразу на кожне розпізнане питання")
        self._auto_answer_chk.setToolTip("Якщо вимкнено — відповідь генерується за Ctrl+Alt+Enter")
        form.addRow("Модель та рушій:", self._asr_profile_combo)
        form.addRow("Мова ментора:", self._asr_lang_combo)
        form.addRow("Кінець фрази:", self._asr_pause_combo)
        form.addRow("", self._auto_answer_chk)
        l2.addLayout(form)

        dl_row = QHBoxLayout()
        self._btn_asr_preflight = QPushButton("Перевірити ПК (Preflight)")
        self._btn_asr_preflight.clicked.connect(self._run_asr_preflight)
        self._btn_asr_dl = QPushButton("Завантажити / Встановити ASR")
        self._btn_asr_dl.setObjectName("PrimaryBtn")
        self._btn_asr_dl.clicked.connect(self._download_asr_assets)
        btn_save_asr = QPushButton("Зберегти параметри звуку")
        btn_save_asr.clicked.connect(self._save_audio_asr_settings)
        dl_row.addWidget(self._btn_asr_preflight)
        dl_row.addWidget(self._btn_asr_dl)
        dl_row.addWidget(btn_save_asr)
        l2.addLayout(dl_row)

        self._asr_dl_bar = QProgressBar()
        self._asr_dl_bar.hide()
        self._asr_dl_lbl = QLabel("")
        self._asr_dl_lbl.setObjectName("Muted")
        l2.addWidget(self._asr_dl_bar)
        l2.addWidget(self._asr_dl_lbl)
        lay.addWidget(c2)
        lay.addStretch(1)
        scroll.setWidget(inner)
        return scroll

    def _build_tab_overlay_hotkeys(self) -> QWidget:
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        inner = QWidget()
        lay = QVBoxLayout(inner)
        lay.setSpacing(12)

        c1, l1 = _make_card("Вигляд і поведінка оверлея")
        form = _configure_form(QFormLayout())
        self._ov_alpha_slider = QSlider(Qt.Orientation.Horizontal)
        self._ov_alpha_slider.setRange(15, 100)
        self._ov_font_slider = QSlider(Qt.Orientation.Horizontal)
        self._ov_font_slider.setRange(80, 160)
        self._mon_combo = _configure_combo(QComboBox(), 14)
        self._screen_aware_chk = QCheckBox("Додавати тихий скрін екрана до голосових питань (Screen-Aware)")
        self._ocr_only_chk = QCheckBox("OCR-only режим (завжди розпізнавати скріни локально через Tesseract)")
        self._protect_chk = QCheckBox("Захист вікон від захоплення екрана (WDA_EXCLUDEFROMCAPTURE)")
        self._panic_quits_chk = QCheckBox("Аварійна зупинка (Panic) повністю закриває програму")

        form.addRow("Непрозорість фону (15–100%):", self._ov_alpha_slider)
        form.addRow("Масштаб шрифту (80–160%):", self._ov_font_slider)
        form.addRow("Монітор демки:", self._mon_combo)
        form.addRow("", self._screen_aware_chk)
        form.addRow("", self._ocr_only_chk)
        form.addRow("", self._protect_chk)
        form.addRow("", self._panic_quits_chk)
        l1.addLayout(form)
        lay.addWidget(c1)

        c2, l2 = _make_card("Гарячі клавіші (формат keyboard, напр. ctrl+alt+enter)")
        hk_form = _configure_form(QFormLayout())
        self._hk_edits: dict[str, QLineEdit] = {}
        for key, label in (
            ("answer_now", "Відповісти зараз:"),
            ("answer_voice_screen", "Голос + Погляд на екран:"),
            ("snap_region", "Виділити область (Region Picker):"),
            ("snap_fast", "Швидкий скрін:"),
            ("toggle_overlay", "Показати / сховати оверлей:"),
            ("toggle_clickthrough", "Клік наскрізь (Click-Through):"),
            ("toggle_listen", "Пауза / продовжити звук:"),
            ("expand", "Розгорнути / згорнути оверлей:"),
            ("scroll_up", "Прокрутка вгору:"),
            ("scroll_down", "Прокрутка вниз:"),
            ("panic", "Аварійна зупинка (Panic):"),
        ):
            ed = QLineEdit()
            hk_form.addRow(label, ed)
            self._hk_edits[key] = ed
        l2.addLayout(hk_form)

        btn_save = QPushButton("Застосувати оверлей і хоткеї")
        btn_save.setObjectName("PrimaryBtn")
        btn_save.clicked.connect(self._save_overlay_hotkeys)
        l2.addWidget(btn_save, 0, Qt.AlignmentFlag.AlignLeft)
        lay.addWidget(c2)
        scroll.setWidget(inner)
        return scroll

    def _build_tab_privacy_budget(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        c, cl = _make_card("Приватність, офлайн-режим і ліміти витрат")
        form = _configure_form(QFormLayout())

        self._offline_chk = QCheckBox("Offline-режим (блокувати все, крім localhost / 127.0.0.1)")
        self._history_chk = QCheckBox("Зберігати історію захистів локально (SQLite)")
        self._budget_session = QDoubleSpinBox()
        self._budget_session.setButtonSymbols(QDoubleSpinBox.ButtonSymbols.NoButtons)
        self._budget_session.setRange(0.0, 500.0)
        self._budget_session.setDecimals(2)
        self._budget_session.setSpecialValueText("Без ліміту")
        self._budget_day = QDoubleSpinBox()
        self._budget_day.setButtonSymbols(QDoubleSpinBox.ButtonSymbols.NoButtons)
        self._budget_day.setRange(0.0, 1000.0)
        self._budget_day.setDecimals(2)
        self._budget_day.setSpecialValueText("Без ліміту")
        self._budget_rpm = QSpinBox()
        self._budget_rpm.setButtonSymbols(QSpinBox.ButtonSymbols.NoButtons)
        self._budget_rpm.setRange(1, 300)

        form.addRow("", self._offline_chk)
        form.addRow("", self._history_chk)
        form.addRow("Ліміт за сесію ($ USD):", self._budget_session)
        form.addRow("Ліміт за день ($ USD):", self._budget_day)
        form.addRow("Макс. запитів за хвилину:", self._budget_rpm)
        cl.addLayout(form)

        btn_save = QPushButton("Зберегти параметри приватності")
        btn_save.setObjectName("PrimaryBtn")
        btn_save.clicked.connect(self._save_privacy_budget)

        row_danger = QHBoxLayout()
        b_clear_hist = QPushButton("Очистити всю історію")
        b_clear_hist.setObjectName("DangerBtn")
        b_clear_hist.clicked.connect(self._clear_all_history)
        b_clear_keys = QPushButton("Видалити всі збережені ключі")
        b_clear_keys.setObjectName("DangerBtn")
        b_clear_keys.clicked.connect(self._clear_all_secrets)
        row_danger.addWidget(btn_save)
        row_danger.addStretch(1)
        row_danger.addWidget(b_clear_hist)
        row_danger.addWidget(b_clear_keys)
        cl.addLayout(row_danger)

        lay.addWidget(c)
        lay.addStretch(1)
        return page

    # ------------------------------------------------------------------
    # Refresh & Snapshot Sync
    # ------------------------------------------------------------------
    def _refresh_all_views(self) -> None:
        self._refresh_profiles_view()
        self._refresh_providers_view()
        self._refresh_telegram_view()
        self._populate_audio_devices()
        self._refresh_asr_view()
        self._refresh_overlay_hotkeys_view()
        self._refresh_privacy_view()
        self._refresh_history()
        self.update_snapshot(self.ctrl.snapshot())

    def update_snapshot(self, snap: AppSnapshot) -> None:
        self._home_start_btn.setText("Зупинити захист" if snap.active else "Почати захист")
        self._live_rms.setValue(int(round(snap.audio_level * 100)))

        st = self.store.get()
        audio_short = snap.audio_status.split("(")[0].strip() if "(" in snap.audio_status else snap.audio_status
        self._status_labels["audio"].setText(audio_short)
        self._status_labels["audio"].setToolTip(snap.audio_status)

        asr_ready = self.ctrl.asr.is_ready()
        asr_txt = f"{st.audio.asr_model} ({st.audio.asr_backend}) · готовий" if asr_ready else "не встановлено"
        self._status_labels["asr"].setText(asr_txt)
        self._status_labels["asr"].setToolTip("" if asr_ready else "Завантажте модель у Налаштування → Мова і звук")

        qa = self.registry.resolve("quick_answer", st)
        if qa:
            self._status_labels["llm"].setText(qa.model)
            self._status_labels["llm"].setToolTip(f"{qa.cfg.label} · {qa.model}")
        else:
            self._status_labels["llm"].setText("не налаштовано")
            self._status_labels["llm"].setToolTip("")

        vis = self.registry.resolve("vision", st)
        if vis:
            self._status_labels["vision"].setText(vis.model)
            self._status_labels["vision"].setToolTip(f"{vis.cfg.label} · {vis.model}")
        else:
            self._status_labels["vision"].setText("локальний OCR")
            self._status_labels["vision"].setToolTip("")

        self._status_labels["protection"].setText("активний" if snap.protection_ok else "вимк. / не підтр.")
        self._status_labels["protection"].setToolTip(snap.protection_label)
        tg_ok = bool(st.telegram.enabled and self.store.get_telegram_token() and st.telegram.chat_id)
        self._status_labels["telegram"].setText("підключено" if tg_ok else "не налаштовано")
        self._status_labels["network"].setText("офлайн (localhost)" if st.offline_mode else "онлайн")

        hk_rows = [
            ("Відповісти зараз", st.shortcuts.answer_now),
            ("Голос + погляд на екран", st.shortcuts.answer_voice_screen),
            ("Виділити область", st.shortcuts.snap_region),
            ("Швидкий скрін", st.shortcuts.snap_fast),
            ("Показати / сховати оверлей", st.shortcuts.toggle_overlay),
            ("Клік наскрізь", st.shortcuts.toggle_clickthrough),
            ("Пауза звуку", st.shortcuts.toggle_listen),
            ("Розгорнути / згорнути", st.shortcuts.expand),
            ("Аварійна зупинка (Panic)", st.shortcuts.panic),
        ]
        table_html = "".join(
            f"<tr><td style='padding:2px 6px 2px 0; color:#cbd5e1;'>{html.escape(label)}</td>"
            f"<td align='right' style='padding:2px 0;'><code style='color:#fbbf24; font-family:Consolas,monospace;'>{html.escape(key)}</code></td></tr>"
            for label, key in hk_rows
        )
        self._hk_summary.setHtml(
            f"<table width='100%' cellspacing='0' cellpadding='0'>{table_html}</table>"
        )

        # Live transcript update
        self._live_tx_list.clear()
        for seg in snap.transcript:
            self._live_tx_list.addItem(seg["text"])
        if snap.partial_text:
            self._live_tx_list.addItem(f"… {snap.partial_text}")
        self._live_tx_list.scrollToBottom()

        parts = []
        for k in ("say", "points", "line_breakdown", "screen", "deep"):
            ans = snap.answers.get(k)
            if not ans:
                continue
            if ans.text:
                parts.append(ans.text)
            elif ans.error_message:
                parts.append(f"❗ [{k}] {ans.error_message}")
        notice = snap.budget_blocked or snap.notice
        if notice and notice not in "\n".join(parts):
            parts.insert(0, f"⚠ {notice}")
        if not parts and snap.conv_state == "generating":
            parts.append("⏳ Генерую відповідь…")
        self._live_answer_view.setPlainText("\n\n".join(parts))

    # ------------------------------------------------------------------
    # Handlers: Home & Profiles
    # ------------------------------------------------------------------
    def _toggle_session_from_home(self) -> None:
        if self.ctrl.snapshot().active:
            self.ctrl.stop_session()
        else:
            self.ctrl.start_session(with_audio=True)

    def _refresh_profiles_view(self) -> None:
        profiles = self.db.list_profiles()
        active_id = self.store.get().active_profile_id
        for cmb in (self._home_profile_combo, self._prof_combo):
            cmb.blockSignals(True)
            cmb.clear()
            for p in profiles:
                cmb.addItem(p["name"], p["id"])
            if active_id:
                idx = cmb.findData(active_id)
                if idx >= 0:
                    cmb.setCurrentIndex(idx)
            cmb.blockSignals(False)
        self._load_selected_profile_fields()

    def _on_home_profile_selected(self) -> None:
        pid = self._home_profile_combo.currentData()
        if pid:
            self.store.patch(active_profile_id=pid)
            self.ctrl.apply_settings(self.store.get())
            self._refresh_profiles_view()

    def _on_profile_combo_changed(self) -> None:
        pid = self._prof_combo.currentData()
        if pid:
            self.store.patch(active_profile_id=pid)
            self.ctrl.apply_settings(self.store.get())
            self._load_selected_profile_fields()

    def _load_selected_profile_fields(self) -> None:
        pid = self._prof_combo.currentData()
        prof = self.db.get_profile(pid) if pid else None
        if not prof:
            self._prof_name.setText("")
            self._prof_dir.setText("")
            self._prof_notes.setPlainText("")
            self._docs_list.clear()
            self._docs_stats.setText("Створіть профіль («+ Новий профіль»)")
            return
        self._prof_name.setText(prof["name"])
        self._prof_dir.setText(prof["project_dir"])
        idx = self._prof_lang.findData(prof["answer_lang"])
        if idx >= 0:
            self._prof_lang.setCurrentIndex(idx)
        self._prof_bilingual.setChecked(prof["bilingual_ua"])
        self._prof_notes.setPlainText(prof["notes"])

        docs = self.db.list_profile_documents(pid)
        chunks = self.db.list_profile_chunks(pid)
        self._docs_list.clear()
        for d in docs:
            item = QListWidgetItem(f"[{d['kind']}] {d['name']} — {d['path']}")
            item.setData(Qt.ItemDataRole.UserRole, d["id"])
            self._docs_list.addItem(item)
        vocab = prof.get("vocabulary") or []
        self._docs_stats.setText(f"Документів: {len(docs)} · Чанків: {len(chunks)} · Термінів ASR: {len(vocab)}")

    def _create_new_profile(self) -> None:
        prof = self.db.create_profile(name="Новий проєкт / предмет")
        self.store.patch(active_profile_id=prof["id"])
        self._refresh_profiles_view()

    def _delete_current_profile(self) -> None:
        pid = self._prof_combo.currentData()
        if not pid:
            return
        self.db.delete_profile(pid)
        self.store.patch(active_profile_id=None)
        self._refresh_profiles_view()
        self.ctrl.apply_settings(self.store.get())

    def _pick_project_dir(self) -> None:
        d = QFileDialog.getExistingDirectory(self, "Виберіть папку проєкту з кодом")
        if d:
            self._prof_dir.setText(d)

    def _save_and_reindex_profile(self) -> None:
        pid = self._prof_combo.currentData()
        if not pid:
            prof = self.db.create_profile(name=self._prof_name.text().strip() or "Проєкт")
            pid = prof["id"]
            self.store.patch(active_profile_id=pid)
        self.db.update_profile(
            pid,
            name=self._prof_name.text().strip() or "Проєкт",
            project_dir=self._prof_dir.text().strip(),
            answer_lang=self._prof_lang.currentData(),
            bilingual_ua=self._prof_bilingual.isChecked(),
            notes=self._prof_notes.toPlainText().strip(),
        )
        n_docs, n_chunks = self.ctrl.reindex_profile(pid)
        self._refresh_profiles_view()
        QMessageBox.information(self, "Індексація", f"Код проєкту проіндексовано: {n_docs} файлів коду, усього {n_chunks} чанків у базі.")

    def _add_lecture_files(self) -> None:
        pid = self._prof_combo.currentData()
        if not pid:
            QMessageBox.warning(self, "Профіль", "Спочатку створіть профіль захисту.")
            return
        files, _ = QFileDialog.getOpenFileNames(
            self,
            "Додати лекції, конспекти або Moodle HTML",
            "",
            "Документи (*.pdf *.docx *.html *.htm *.md *.txt)",
        )
        if files:
            added = self.ctrl.add_lecture_files(pid, [Path(f) for f in files])
            self._load_selected_profile_fields()
            QMessageBox.information(self, "Документи", f"Додано та проіндексовано файлів: {added}")

    def _remove_selected_doc(self) -> None:
        item = self._docs_list.currentItem()
        if not item:
            return
        doc_id = item.data(Qt.ItemDataRole.UserRole)
        self.db.remove_document(doc_id)
        pid = self._prof_combo.currentData()
        if pid:
            self.ctrl.apply_settings(self.store.get())
        self._load_selected_profile_fields()

    # ------------------------------------------------------------------
    # Handlers: Live & History
    # ------------------------------------------------------------------
    def _send_manual_question(self, with_screen: bool = False) -> None:
        txt = self._live_input.text().strip()
        if txt:
            self._live_input.clear()
            self.ctrl.ask_typed(txt, with_screen=with_screen)

    def _refresh_history(self) -> None:
        self._hist_list.clear()
        for s in self.db.list_sessions():
            item = QListWidgetItem(f"{s['title']} ({s['answer_count']} відп.)")
            item.setData(Qt.ItemDataRole.UserRole, s["id"])
            self._hist_list.addItem(item)
        if self._hist_list.count() > 0:
            self._hist_list.setCurrentRow(0)
        else:
            self._hist_detail.setPlainText("")

    def _on_history_selected(self, row: int) -> None:
        item = self._hist_list.item(row)
        if not item:
            self._hist_detail.setPlainText("")
            return
        sid = item.data(Qt.ItemDataRole.UserRole)
        self._hist_detail.setPlainText(self.db.export_session_markdown(sid))

    def _export_history(self, fmt: str) -> None:
        item = self._hist_list.currentItem()
        if not item:
            return
        sid = item.data(Qt.ItemDataRole.UserRole)
        ext = "md" if fmt == "md" else "json"
        path, _ = QFileDialog.getSaveFileName(self, "Зберегти сесію", f"pragma-defense.{ext}", f"*.{ext}")
        if not path:
            return
        content = self.db.export_session_markdown(sid) if fmt == "md" else self.db.export_session_json(sid)
        Path(path).write_text(content, encoding="utf-8")

    def _delete_history_session(self) -> None:
        item = self._hist_list.currentItem()
        if not item:
            return
        self.db.delete_session(item.data(Qt.ItemDataRole.UserRole))
        self._refresh_history()

    # ------------------------------------------------------------------
    # Handlers: Providers & Tokens
    # ------------------------------------------------------------------
    def _on_preset_changed(self) -> None:
        key = self._new_prov_preset.currentData()
        info = PRESETS.get(key)
        if not info:
            return
        self._new_prov_label.setText(info.label)
        self._new_prov_url.setText(info.base_url)
        self._new_prov_key.setEnabled(True)
        if info.key_url:
            self._new_prov_key_hint.setText(f'Отримати ключ: <a href="{info.key_url}" style="color:#f59e0b;">{info.key_url}</a>')
        else:
            self._new_prov_key_hint.setText(info.note)

    def _toggle_prov_key_eye(self) -> None:
        mode = self._new_prov_key.echoMode()
        self._new_prov_key.setEchoMode(
            QLineEdit.EchoMode.Normal if mode == QLineEdit.EchoMode.Password else QLineEdit.EchoMode.Password
        )

    def _save_new_provider(self) -> None:
        preset = self._new_prov_preset.currentData()
        info = PRESETS[preset]
        label = self._new_prov_label.text().strip() or info.label
        url = self._new_prov_url.text().strip() or info.base_url
        api_key = self._new_prov_key.text().strip()
        if info.needs_key and not api_key:
            QMessageBox.warning(self, "API-ключ", "Для цього хмарного провайдера потрібен API-ключ.")
            return

        existing = next((p for p in self.store.providers() if p.preset == preset and p.base_url == url.rstrip("/")), None)
        pid = existing.id if existing else f"{preset}-{uuid.uuid4().hex[:6]}"
        saved = self.store.upsert_provider(
            ProviderConfig(
                id=pid,
                label=label,
                preset=preset,
                protocol=info.protocol,
                base_url=url,
                allow_fallback=self._new_prov_fallback.isChecked(),
            ),
            api_key=api_key or None,
        )
        self.registry.invalidate(saved.id)
        self._new_prov_key.clear()

        # Auto-assign roles if empty
        st = self.store.get()
        if not st.roles.get("quick_answer") and info.default_models:
            default_m = info.default_models[0]
            self.store.patch(
                roles={
                    "quick_answer": {"provider_id": saved.id, "model": default_m},
                    "deep_answer": {"provider_id": saved.id, "model": default_m},
                    "vision": {"provider_id": saved.id, "model": default_m},
                }
            )
        self._refresh_providers_view()
        self.update_snapshot(self.ctrl.snapshot())

        test_model = info.default_models[0] if info.default_models else ""
        self._new_prov_status.setStyleSheet("color: #fbbf24;")
        self._new_prov_status.setText(
            f"⏳ Провайдера «{saved.label}» збережено. Перевіряю ключ"
            + (f" і модель «{test_model}»..." if test_model else "...")
        )
        self._btn_check_new_key.setEnabled(False)

        def _bg() -> None:
            rep = self.registry.test_provider(saved.id, test_model or None)
            self._new_key_checked.emit(rep, test_model)

        threading.Thread(target=_bg, daemon=True).start()

    def _check_new_provider_key(self) -> None:
        preset = self._new_prov_preset.currentData()
        info = PRESETS[preset]
        label = self._new_prov_label.text().strip() or info.label
        url = self._new_prov_url.text().strip() or info.base_url
        api_key = self._new_prov_key.text().strip()
        test_model = info.default_models[0] if info.default_models else ""

        existing = next((p for p in self.store.providers() if p.preset == preset and p.base_url == url.rstrip("/")), None)
        if not api_key and info.needs_key and not (existing and existing.has_key):
            QMessageBox.warning(self, "API-ключ", "Спочатку вставте API-ключ у поле вище.")
            return

        self._btn_check_new_key.setEnabled(False)
        self._new_prov_status.setStyleSheet("color: #fbbf24;")
        self._new_prov_status.setText(
            "⏳ Перевіряю API-ключ" + (f" і модель «{test_model}»..." if test_model else "...")
        )

        def _bg() -> None:
            if not api_key and existing is not None:
                rep = self.registry.test_provider(existing.id, test_model or None)
            else:
                tmp_cfg = ProviderConfig(
                    id="_probe",
                    label=label,
                    preset=preset,
                    protocol=info.protocol,
                    base_url=url,
                    allow_fallback=self._new_prov_fallback.isChecked(),
                )
                rep = self.registry.test_credentials(tmp_cfg, api_key, test_model or None)
            self._new_key_checked.emit(rep, test_model)

        threading.Thread(target=_bg, daemon=True).start()

    def _on_new_key_checked(self, rep: Any, tested_model: str) -> None:
        self._btn_check_new_key.setEnabled(True)
        if not rep.models_ok:
            msg = f"❌ Ключ не працює: {rep.models_error}"
            self._new_prov_status.setStyleSheet("color: #f87171;")
            self._new_prov_status.setText(msg)
            self._prov_test_result.setText(msg)
            return

        if tested_model and rep.text_ok is False:
            msg = f"⚠ Ключ прийнято ({rep.models_count} моделей), але модель «{tested_model}» відповіла помилкою: {rep.text_error}"
            self._new_prov_status.setStyleSheet("color: #f87171;")
            self._new_prov_status.setText(msg)
            self._prov_test_result.setText(msg)
            return

        parts = [f"✅ Ключ працює! Моделей: {rep.models_count} ({rep.models_ms} мс)"]
        if rep.text_ok:
            parts.append(f"Текст: OK ({rep.text_ms} мс)")
        if rep.vision_ok is not None:
            parts.append("Vision: ✅" if rep.vision_ok else "Vision: ⚠ локальний OCR")
        msg = " · ".join(parts)
        self._new_prov_status.setStyleSheet("color: #4ade80;")
        self._new_prov_status.setText(msg)
        self._prov_test_result.setText(msg)

    def _remove_selected_provider(self) -> None:
        item = self._prov_list.currentItem()
        if not item:
            return
        pid = item.data(Qt.ItemDataRole.UserRole)
        self.store.remove_provider(pid)
        self.registry.invalidate(pid)
        self._refresh_providers_view()
        self.update_snapshot(self.ctrl.snapshot())

    def _refresh_providers_view(self) -> None:
        provs = self.store.providers()
        self._prov_list.clear()
        for p in provs:
            key_txt = "ключ збережено (DPAPI)" if p.has_key else "без ключа"
            item = QListWidgetItem(f"{p.label} — {p.base_url} [{key_txt}]")
            item.setData(Qt.ItemDataRole.UserRole, p.id)
            self._prov_list.addItem(item)

        st = self.store.get()
        for role, (p_cmb, m_cmb) in self._role_widgets.items():
            p_cmb.blockSignals(True)
            p_cmb.clear()
            p_cmb.addItem("— не використовувати —", "")
            for p in provs:
                p_cmb.addItem(p.label, p.id)
            tgt: RoleTarget | None = st.roles.get(role)  # type: ignore[arg-type]
            if tgt:
                idx = p_cmb.findData(tgt.provider_id)
                if idx >= 0:
                    p_cmb.setCurrentIndex(idx)
                self._populate_role_models(role, tgt.provider_id, selected_model=tgt.model)
            else:
                m_cmb.clear()
            p_cmb.blockSignals(False)

    def _on_role_provider_changed(self, role: str) -> None:
        p_cmb, _ = self._role_widgets[role]
        pid = p_cmb.currentData()
        self._populate_role_models(role, pid)

    def _populate_role_models(self, role: str, provider_id: str, selected_model: str = "") -> None:
        _, m_cmb = self._role_widgets[role]
        m_cmb.clear()
        cfg = self.store.get_provider(provider_id) if provider_id else None
        if cfg:
            for dm in PRESETS[cfg.preset].default_models:
                m_cmb.addItem(dm)
        if selected_model:
            if m_cmb.findText(selected_model) < 0:
                m_cmb.insertItem(0, selected_model)
            m_cmb.setCurrentText(selected_model)

    def _fetch_models_for_role(self, role: str) -> None:
        p_cmb, _ = self._role_widgets[role]
        pid = p_cmb.currentData()
        if not pid:
            return
        self._prov_test_result.setText("Оновлюю список моделей...")

        def _bg() -> None:
            try:
                models = [m.id for m in self.registry.list_models(pid, refresh=True)]
                self._models_loaded.emit(role, models, "")
            except Exception as exc:
                self._models_loaded.emit(role, [], str(exc))

        threading.Thread(target=_bg, daemon=True).start()

    def _on_models_loaded(self, role: str, models: list[str], error: str) -> None:
        if error:
            self._prov_test_result.setText(f"⚠ Не вдалося завантажити моделі: {error}")
            return
        _, m_cmb = self._role_widgets[role]
        cur = m_cmb.currentText()
        m_cmb.clear()
        for mid in models:
            m_cmb.addItem(mid)
        if cur:
            m_cmb.setCurrentText(cur)
        self._prov_test_result.setText(f"Завантажено моделей: {len(models)}")

    def _test_role_connection(self, role: str) -> None:
        p_cmb, m_cmb = self._role_widgets[role]
        pid = p_cmb.currentData()
        model = m_cmb.currentText().strip()
        if not pid:
            return
        self._prov_test_result.setText("Перевіряю з’єднання, швидкість і Vision...")

        def _bg() -> None:
            rep = self.registry.test_provider(pid, model or None)
            self._provider_tested.emit(rep)

        threading.Thread(target=_bg, daemon=True).start()

    def _on_provider_tested(self, rep: Any) -> None:
        if not rep.models_ok:
            self._prov_test_result.setText(f"❌ Помилка підключення: {rep.models_error}")
            return
        parts = [f"✅ Моделей: {rep.models_count} ({rep.models_ms} мс)"]
        if rep.text_ok is not None:
            if rep.text_ok:
                parts.append(f"Текст: OK ({rep.text_ms} мс)")
            else:
                parts.append(f"❌ Текст: {rep.text_error}")
        if rep.vision_ok is not None:
            parts.append("Vision: ✅" if rep.vision_ok else f"Vision: ⚠ {rep.vision_error}")
        self._prov_test_result.setText(" · ".join(parts))

    def _save_roles(self) -> None:
        roles_payload: dict[str, Any] = {}
        for role, (p_cmb, m_cmb) in self._role_widgets.items():
            pid = p_cmb.currentData()
            model = m_cmb.currentText().strip()
            roles_payload[role] = {"provider_id": pid, "model": model} if pid and model else None
        self.store.patch(roles=roles_payload)
        self.ctrl.apply_settings(self.store.get())
        self._prov_test_result.setText("✅ Призначення моделей збережено.")

    # ------------------------------------------------------------------
    # Handlers: Telegram
    # ------------------------------------------------------------------
    def _refresh_telegram_view(self) -> None:
        st = self.store.get()
        self._tg_enabled.setChecked(st.telegram.enabled)
        self._tg_chat_id.setText(st.telegram.chat_id)
        tok = self.store.get_telegram_token()
        self._tg_token.setText(tok or "")
        idx = self._out_mode_combo.findData(st.output_mode)
        if idx >= 0:
            self._out_mode_combo.setCurrentIndex(idx)

    def _detect_telegram_chat_id(self) -> None:
        tok = self._tg_token.text().strip()
        if not tok:
            QMessageBox.warning(self, "Telegram", "Спочатку вставте BOT_TOKEN від @BotFather.")
            return
        self._btn_tg_detect.setEnabled(False)
        self._tg_status_lbl.setText("Очікую /start у вашому боті впродовж 30 секунд...")

        def _bg() -> None:
            try:
                cid = bot.autodetect_chat_id(tok, timeout_s=30)
                if cid:
                    self._tg_chat_detected.emit(cid, "")
                else:
                    self._tg_chat_detected.emit("", "Не отримано повідомлення за 30 с — надішліть /start боту і спробуйте ще раз.")
            except Exception as exc:
                self._tg_chat_detected.emit("", str(exc))

        threading.Thread(target=_bg, daemon=True).start()

    def _on_tg_chat_detected(self, cid: str, err: str) -> None:
        self._btn_tg_detect.setEnabled(True)
        if cid:
            self._tg_chat_id.setText(cid)
            self._save_telegram_settings()
            self._tg_status_lbl.setText(f"✅ Chat ID знайдено та збережено: {cid}")
        else:
            self._tg_status_lbl.setText(f"⚠ {err}")

    def _save_telegram_settings(self) -> None:
        self.store.set_telegram_token(self._tg_token.text().strip())
        self.store.patch(
            output_mode=self._out_mode_combo.currentData(),
            telegram={
                "enabled": self._tg_enabled.isChecked(),
                "chat_id": self._tg_chat_id.text().strip(),
            },
        )
        self._tg_status_lbl.setText("✅ Налаштування Telegram збережено.")
        self.update_snapshot(self.ctrl.snapshot())

    def _send_telegram_test(self) -> None:
        self._save_telegram_settings()
        tok = self.store.get_telegram_token()
        cid = self._tg_chat_id.text().strip()
        if not tok or not cid:
            self._tg_status_lbl.setText("⚠ Заповніть BOT_TOKEN та CHAT_ID.")
            return

        def _bg() -> None:
            mid = bot.send_message("🤖 Pragma v2 підключена! Готова до захисту проєктів.", token=tok, chat_id=cid)
            if mid:
                self._tg_test_done.emit(True, "Тестове повідомлення надіслано в Telegram!")
            else:
                self._tg_test_done.emit(False, "Не вдалося надіслати повідомлення — перевірте токен і Chat ID.")

        threading.Thread(target=_bg, daemon=True).start()

    def _on_tg_test_done(self, ok: bool, msg: str) -> None:
        self._tg_status_lbl.setText(("✅ " if ok else "❌ ") + msg)

    # ------------------------------------------------------------------
    # Handlers: Audio & ASR
    # ------------------------------------------------------------------
    def _populate_audio_devices(self) -> None:
        cur_dev = self.store.get().audio.device_id
        self._audio_dev_combo.clear()
        self._audio_dev_combo.addItem("Авто (пристрій відтворення за замовчуванням)", "default")
        for d in list_playback_devices():
            suffix = " (за замовч.)" if d.is_default else ""
            self._audio_dev_combo.addItem(f"{d.label}{suffix}", d.id)
        idx = self._audio_dev_combo.findData(cur_dev)
        if idx >= 0:
            self._audio_dev_combo.setCurrentIndex(idx)

    def _refresh_asr_view(self) -> None:
        st = self.store.get()
        for i in range(self._asr_profile_combo.count()):
            if self._asr_profile_combo.itemData(i) == (st.audio.asr_backend, st.audio.asr_model):
                self._asr_profile_combo.setCurrentIndex(i)
                break
        idx = self._asr_lang_combo.findData(st.audio.asr_lang)
        if idx >= 0:
            self._asr_lang_combo.setCurrentIndex(idx)
        p_idx = self._asr_pause_combo.findData(st.audio.end_pause_ms)
        if p_idx >= 0:
            self._asr_pause_combo.setCurrentIndex(p_idx)
        self._auto_answer_chk.setChecked(st.auto_answer)

    def _run_asr_preflight(self) -> None:
        facts, issues = check_environment()
        lines = [
            f"Windows build: {facts.windows_build}",
            f"AVX: {facts.avx} · AVX2: {facts.avx2}",
            f"VC++ Redist x64: {facts.vc_runtime}",
            f"Loopback 127.0.0.1: {facts.loopback_port}",
        ]
        if issues:
            lines.append("\nЗауваження:")
            lines.extend(f"- {i.message}" for i in issues)
        else:
            lines.append("\n✅ Усі системні перевірки пройдено успішно.")
        self._asr_dl_lbl.setText("\n".join(lines))

    def _download_asr_assets(self) -> None:
        backend, model = self._asr_profile_combo.currentData()
        self._btn_asr_dl.setEnabled(False)
        self._asr_dl_bar.show()
        self._asr_dl_bar.setValue(0)

        def on_prog(p: DownloadProgress) -> None:
            self._asr_progress.emit(p.name, p.received, p.total)

        def _bg() -> None:
            try:
                srv = self.asr_assets.server_path(backend)
                if not srv:
                    srv = self.asr_assets.download_binary(backend, on_progress=on_prog)
                srv_issues = check_server(srv)
                if srv_issues:
                    raise RuntimeError(srv_issues[0].message)
                if not self.asr_assets.has_model(model):
                    self.asr_assets.download_model(model, on_progress=on_prog)
                self._asr_finished.emit(True, f"✅ Готово: {BINARIES[backend].label} + {MODELS[model].label}")
            except Exception as exc:
                self._asr_finished.emit(False, f"❌ Помилка: {exc}")

        threading.Thread(target=_bg, daemon=True).start()

    def _on_asr_progress(self, name: str, received: int, total: int) -> None:
        pct = int((received / float(total)) * 100) if total > 0 else 0
        self._asr_dl_bar.setValue(min(100, pct))
        mb = received / (1024 * 1024)
        tot_mb = total / (1024 * 1024) if total > 0 else 0
        self._asr_dl_lbl.setText(f"Завантажую {name}: {mb:.1f} / {tot_mb:.1f} МБ ({pct}%)")

    def _on_asr_finished(self, ok: bool, msg: str) -> None:
        self._btn_asr_dl.setEnabled(True)
        self._asr_dl_lbl.setText(msg)
        if ok:
            self._save_audio_asr_settings()

    def _save_audio_asr_settings(self) -> None:
        backend, model = self._asr_profile_combo.currentData()
        self.store.patch(
            auto_answer=self._auto_answer_chk.isChecked(),
            audio={
                "device_id": self._audio_dev_combo.currentData(),
                "asr_backend": backend,
                "asr_model": model,
                "asr_lang": self._asr_lang_combo.currentData(),
                "end_pause_ms": self._asr_pause_combo.currentData(),
            },
        )
        self.ctrl.apply_settings(self.store.get())
        self._asr_dl_lbl.setText("✅ Параметри звуку та ASR збережено.")

    # ------------------------------------------------------------------
    # Handlers: Overlay & Hotkeys & Privacy
    # ------------------------------------------------------------------
    def _refresh_overlay_hotkeys_view(self) -> None:
        st = self.store.get()
        self._ov_alpha_slider.setValue(int(round(st.overlay.bg_alpha * 100)))
        self._ov_font_slider.setValue(int(round(st.overlay.font_scale * 100)))

        self._mon_combo.clear()
        self._mon_combo.addItem("Авто (активне вікно / курсор)", 0)
        for m in capture.list_monitors():
            self._mon_combo.addItem(m.label, m.index)
        idx = self._mon_combo.findData(st.demo_monitor_index)
        if idx >= 0:
            self._mon_combo.setCurrentIndex(idx)

        self._screen_aware_chk.setChecked(st.screen_aware_defense)
        self._ocr_only_chk.setChecked(st.ocr_only)
        self._protect_chk.setChecked(st.overlay.protect_capture)
        self._panic_quits_chk.setChecked(st.overlay.panic_quits)

        for k, ed in self._hk_edits.items():
            ed.setText(getattr(st.shortcuts, k, ""))

    def _save_overlay_hotkeys(self) -> None:
        hk_patch = {k: ed.text().strip().lower() for k, ed in self._hk_edits.items() if ed.text().strip()}
        self.store.patch(
            demo_monitor_index=int(self._mon_combo.currentData() or 0),
            screen_aware_defense=self._screen_aware_chk.isChecked(),
            ocr_only=self._ocr_only_chk.isChecked(),
            overlay={
                "bg_alpha": round(self._ov_alpha_slider.value() / 100.0, 2),
                "font_scale": round(self._ov_font_slider.value() / 100.0, 2),
                "protect_capture": self._protect_chk.isChecked(),
                "panic_quits": self._panic_quits_chk.isChecked(),
            },
            shortcuts=hk_patch,
        )
        self.ctrl.apply_settings(self.store.get())
        self.hotkeys_updated.emit()
        QMessageBox.information(self, "Збережено", "Параметри оверлея та гарячі клавіші оновлено.")

    def _refresh_privacy_view(self) -> None:
        st = self.store.get()
        self._offline_chk.setChecked(st.offline_mode)
        self._history_chk.setChecked(st.history_enabled)
        self._budget_session.setValue(float(st.budget.per_session_usd or 0.0))
        self._budget_day.setValue(float(st.budget.per_day_usd or 0.0))
        self._budget_rpm.setValue(int(st.budget.requests_per_minute))

    def _save_privacy_budget(self) -> None:
        s_lim = self._budget_session.value()
        d_lim = self._budget_day.value()
        self.store.patch(
            offline_mode=self._offline_chk.isChecked(),
            history_enabled=self._history_chk.isChecked(),
            budget={
                "per_session_usd": s_lim if s_lim > 0 else None,
                "per_day_usd": d_lim if d_lim > 0 else None,
                "requests_per_minute": self._budget_rpm.value(),
            },
        )
        self.ctrl.apply_settings(self.store.get())
        QMessageBox.information(self, "Приватність", "Налаштування приватності та лімітів збережено.")

    def _clear_all_history(self) -> None:
        self.db.clear_all_history()
        self._refresh_history()
        QMessageBox.information(self, "Історія", "Усю локальну історію захистів видалено.")

    def _clear_all_secrets(self) -> None:
        self.store.secrets.clear_all()
        self._refresh_providers_view()
        self._refresh_telegram_view()
        self.update_snapshot(self.ctrl.snapshot())
        QMessageBox.information(self, "Ключі", "Усі збережені ключі DPAPI видалено.")
