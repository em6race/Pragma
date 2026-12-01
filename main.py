"""Application entry point wiring storage, controller, PySide6 UI, hotkeys, and Telegram."""

from __future__ import annotations

import os
import sys
import threading
from pathlib import Path

from PySide6.QtCore import QObject, Qt, Signal
from PySide6.QtWidgets import QApplication

import capture
from asr.assets import AsrAssets
from bot import TelegramBridge
from budget.budget import BudgetManager
from config import SettingsStore, get_app_data_dir
from net.guard import NetGuard
from overlay import StealthOverlay
from providers.registry import ProviderRegistry
from session.controller import AppSnapshot, SessionController
from storage.db import PragmaDB
from storage.secrets import SecretStore
from ui.dashboard import DashboardWindow
from ui.picker import RegionPickerOverlay
from ui.tray import PragmaTray
from ui.win32_utils import display_protection_supported


class _QtSignalBus(QObject):
    """Marshals background-thread callbacks safely onto the Qt GUI thread."""

    snapshot_updated = Signal(object)
    hotkey_triggered = Signal(str)
    tg_fast_snap = Signal()
    tg_stop_app = Signal()


def _write_pid_file(data_dir: Path) -> Path:
    pid_path = data_dir / "pragma.pid"
    pid_path.write_text(str(os.getpid()), encoding="utf-8")
    return pid_path


def _remove_pid_file(pid_path: Path) -> None:
    try:
        if pid_path.exists() and pid_path.read_text(encoding="utf-8").strip() == str(os.getpid()):
            pid_path.unlink(missing_ok=True)
    except Exception:
        pass


def main() -> int:
    capture.enable_dpi_awareness()
    data_dir = get_app_data_dir()
    pid_path = _write_pid_file(data_dir)

    secrets = SecretStore(data_dir / "secrets.bin")
    store = SettingsStore(data_dir, secrets)
    store.import_from_dotenv(Path(__file__).resolve().parent / ".env")
    db = PragmaDB(data_dir / "pragma.db")

    guard = NetGuard()
    budget = BudgetManager(db)
    registry = ProviderRegistry(store, secrets, guard)
    asr_assets = AsrAssets(data_dir / "asr", guard)
    vad_path = Path(__file__).resolve().parent / "resources" / "silero_vad.onnx"

    controller = SessionController(
        settings_store=store,
        db=db,
        registry=registry,
        guard=guard,
        budget=budget,
        asr_assets=asr_assets,
        vad_model_path=vad_path,
        protection_check=display_protection_supported,
    )

    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)

    st = store.get()
    overlay = StealthOverlay(st.overlay)
    dashboard = DashboardWindow(
        store=store,
        db=db,
        registry=registry,
        controller=controller,
        asr_assets=asr_assets,
    )
    tray = PragmaTray()
    tray.show()

    bus = _QtSignalBus()
    active_picker: list[RegionPickerOverlay] = []

    def open_region_picker() -> None:
        if active_picker:
            return
        cur_st = store.get()
        ov_visible = overlay.isVisible()
        if ov_visible and not (cur_st.overlay.protect_capture and display_protection_supported()):
            overlay.hide()

        try:
            img, mon = capture.capture_monitor_image(cur_st.demo_monitor_index)
        except Exception as exc:
            controller.set_notice(f"Не вдалося захопити екран: {exc}")
            if ov_visible:
                overlay.show_inactive()
            return

        has_vis = bool(registry.resolve("vision", cur_st))
        picker = RegionPickerOverlay(
            img,
            mon,
            protect_capture=cur_st.overlay.protect_capture,
            has_vision=has_vis,
        )
        active_picker.append(picker)

        def cleanup() -> None:
            if picker in active_picker:
                active_picker.remove(picker)
            if ov_visible:
                overlay.show_inactive()

        def on_submit(png_bytes: bytes, task: str) -> None:
            cleanup()
            overlay.show_inactive()
            controller.submit_screen_capture(png_bytes, task=task)  # type: ignore[arg-type]

        picker.submitted.connect(on_submit)
        picker.cancelled.connect(cleanup)
        picker.show()

    def do_fast_snap() -> None:
        cur_st = store.get()
        try:
            img, _ = capture.capture_monitor_image(cur_st.demo_monitor_index)
            png = capture.prepare_image_for_llm(img)
            if cur_st.output_mode in ("overlay", "both"):
                overlay.show_inactive()
            controller.submit_screen_capture(png, task="explain")
        except Exception as exc:
            controller.set_notice(f"Помилка швидкого скріну: {exc}")

    def toggle_overlay() -> None:
        if overlay.isVisible():
            overlay.hide()
        else:
            overlay.show_inactive()

    def toggle_clickthrough() -> None:
        cur = not store.get().overlay.click_through
        store.patch(overlay={"click_through": cur})
        overlay.set_click_through(cur)
        controller.set_notice(f"Клік наскрізь: {'УВІМК' if cur else 'ВИМК'}")

    def do_panic() -> None:
        controller.panic()
        overlay.hide()
        for p in list(active_picker):
            p.close()
        if store.get().overlay.panic_quits:
            do_quit()

    def do_quit() -> None:
        tg_bridge.stop()
        controller.stop_session()
        dashboard.set_quitting()
        tray.hide()
        if sys.platform == "win32":
            try:
                import keyboard

                keyboard.unhook_all()
            except Exception:
                pass
        db.close()
        _remove_pid_file(pid_path)
        app.quit()

    # Wire overlay, dashboard, tray, controller signals cleanly on Qt main thread
    def on_snapshot(snap: AppSnapshot) -> None:
        overlay.update_snapshot(snap)
        dashboard.update_snapshot(snap)
        tray.update_state(snap.active, snap.paused)
        cur_st = store.get()
        if (
            cur_st.output_mode in ("overlay", "both")
            and (snap.conv_state == "generating" or snap.waiting or snap.answers)
            and not overlay.isVisible()
            and snap.active
        ):
            overlay.show_inactive()

    bus.snapshot_updated.connect(on_snapshot, Qt.ConnectionType.QueuedConnection)
    controller.subscribe(lambda s: bus.snapshot_updated.emit(s))

    overlay.answer_now_requested.connect(lambda: controller.answer_now(with_screen=False))
    overlay.voice_screen_requested.connect(lambda: controller.answer_now(with_screen=True))
    overlay.confirm_candidate_requested.connect(controller.confirm_candidate)
    overlay.dismiss_candidate_requested.connect(controller.dismiss_candidate)
    overlay.expand_toggled.connect(
        lambda exp: (
            store.patch(overlay={"expanded": exp}),
            controller.expand_deep() if exp else None,
        )
    )
    overlay.bounds_changed.connect(lambda b: store.patch(overlay={"bounds": b}))

    dashboard.toggle_overlay_requested.connect(toggle_overlay)
    tray.open_dashboard_requested.connect(lambda: (dashboard.show(), dashboard.raise_(), dashboard.activateWindow()))
    tray.toggle_overlay_requested.connect(toggle_overlay)
    tray.toggle_session_requested.connect(controller.toggle_pause)
    tray.snap_region_requested.connect(open_region_picker)
    tray.panic_requested.connect(do_panic)
    tray.quit_requested.connect(do_quit)

    def handle_hotkey(action: str) -> None:
        cur_st = store.get()
        if action == "answer_now":
            if cur_st.output_mode in ("overlay", "both"):
                overlay.show_inactive()
            controller.answer_now(with_screen=False)
        elif action == "answer_voice_screen":
            if cur_st.output_mode in ("overlay", "both"):
                overlay.show_inactive()
            controller.answer_now(with_screen=True)
        elif action == "snap_region":
            open_region_picker()
        elif action == "snap_fast":
            do_fast_snap()
        elif action == "toggle_overlay":
            toggle_overlay()
        elif action == "toggle_clickthrough":
            toggle_clickthrough()
        elif action == "toggle_listen":
            controller.toggle_pause()
        elif action == "expand":
            if not overlay.isVisible():
                overlay.show_inactive()
            overlay._on_toggle_expand()
        elif action == "scroll_up":
            overlay.scroll_step(-1)
        elif action == "scroll_down":
            overlay.scroll_step(1)
        elif action == "panic":
            do_panic()

    bus.hotkey_triggered.connect(handle_hotkey, Qt.ConnectionType.QueuedConnection)

    def register_hotkeys() -> None:
        if sys.platform != "win32":
            return
        try:
            import keyboard

            keyboard.unhook_all()
            hk = store.get().shortcuts
            mapping = {
                "answer_now": hk.answer_now,
                "answer_voice_screen": hk.answer_voice_screen,
                "snap_region": hk.snap_region,
                "snap_fast": hk.snap_fast,
                "toggle_overlay": hk.toggle_overlay,
                "toggle_clickthrough": hk.toggle_clickthrough,
                "toggle_listen": hk.toggle_listen,
                "expand": hk.expand,
                "scroll_up": hk.scroll_up,
                "scroll_down": hk.scroll_down,
                "panic": hk.panic,
            }
            for act, combo in mapping.items():
                if combo:
                    try:
                        keyboard.add_hotkey(combo, lambda a=act: bus.hotkey_triggered.emit(a), suppress=True)
                    except Exception:
                        pass
        except Exception:
            pass

    register_hotkeys()
    dashboard.hotkeys_updated.connect(lambda: (register_hotkeys(), overlay.apply_overlay_settings(store.get().overlay)))

    bus.tg_fast_snap.connect(do_fast_snap, Qt.ConnectionType.QueuedConnection)
    bus.tg_stop_app.connect(do_quit, Qt.ConnectionType.QueuedConnection)

    tg_bridge = TelegramBridge(
        store=store,
        db=db,
        controller=controller,
        on_snap_fast=lambda: bus.tg_fast_snap.emit(),
        on_stop_app=lambda: bus.tg_stop_app.emit(),
    )
    tg_bridge.start()

    dashboard.show()
    exit_code = app.exec()
    _remove_pid_file(pid_path)
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
