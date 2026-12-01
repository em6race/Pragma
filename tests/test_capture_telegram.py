"""Tests for image preparation/redaction, Telegram <=3200-char chunking, and screen bounds."""

from __future__ import annotations

import io
import sys
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from PIL import Image
from PySide6.QtCore import QRect

import bot
import capture
from asr.assets import AsrAssets
from bot import TelegramBridge, chunk_telegram_message
from budget.budget import BudgetManager
from config import ProviderConfig, SettingsStore
from net.guard import NetGuard
from providers.registry import ProviderRegistry
from session.controller import AppSnapshot, SessionController
from storage.db import PragmaDB
from storage.secrets import SecretStore
from ui.win32_utils import display_protection_supported, sanitize_bounds


def test_prepare_image_crop_blur_and_resize() -> None:
    img = Image.new("RGB", (2400, 1200), (255, 255, 255))
    png = capture.prepare_image_for_llm(
        img,
        crop_box=(100, 100, 2100, 900),
        redactions=[(10, 10, 110, 110)],
        max_width=1600,
    )
    out = Image.open(io.BytesIO(png))
    assert out.width == 1600
    assert out.height == 640
    # Top-left redacted pixel should be solid gray ~ (122, 122, 122), not white
    px = out.getpixel((20, 20))
    assert px[0] < 150 and px[1] < 150 and px[2] < 150


def test_telegram_chunker_respects_3200_and_fences() -> None:
    code_lines = [f"echo line_{i}\n" for i in range(400)]
    text = "Суть функції:\n\n```bash\n" + "".join(code_lines) + "```\n\nКінець."
    chunks = chunk_telegram_message(text, max_len=3200)
    assert len(chunks) >= 2
    for ch in chunks:
        assert len(ch) <= 3200
        assert ch.count("```") % 2 == 0


def test_win32_protection_and_bounds_fallback() -> None:
    if sys.platform == "win32":
        assert isinstance(display_protection_supported(), bool)

    class _FakeScreen:
        def availableGeometry(self) -> QRect:
            return QRect(0, 0, 1920, 1080)

    screens = [_FakeScreen()]
    restored = sanitize_bounds({"x": 100, "y": 100, "w": 500, "h": 300}, screens)  # type: ignore[arg-type]
    assert restored == QRect(100, 100, 500, 300)

    offscreen = sanitize_bounds({"x": 5000, "y": 5000, "w": 500, "h": 300}, screens)  # type: ignore[arg-type]
    assert offscreen.x() < 1920 and offscreen.y() < 1080


def _make_ctrl(tmp_path: Path) -> tuple[SettingsStore, PragmaDB, SessionController, list[str]]:
    captured_bodies: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/chat/completions"):
            captured_bodies.append(request.content.decode("utf-8"))
            sse = (
                'data: {"choices":[{"delta":{"content":"STRIDE допомагає класифікувати загрози."}}]}\n\n'
                "data: [DONE]\n\n"
            ).encode("utf-8")
            return httpx.Response(200, content=sse, headers={"Content-Type": "text/event-stream"})
        return httpx.Response(404)

    data_dir = tmp_path / "appdata"
    secrets = SecretStore(data_dir / "secrets.bin")
    store = SettingsStore(data_dir, secrets)
    db = PragmaDB(data_dir / "pragma.db")
    guard = NetGuard(transport=httpx.MockTransport(handler))
    reg = ProviderRegistry(store, secrets, guard)

    store.upsert_provider(
        ProviderConfig(
            id="mock-oa",
            label="Mock OpenAI",
            preset="openai",
            protocol="openai",
            base_url="https://api.openai.com/v1",
        ),
        api_key="sk-test-1234567890",
    )
    store.set_telegram_token("bot-tok")
    store.patch(
        output_mode="overlay",
        screen_aware_defense=True,
        telegram={"enabled": True, "chat_id": "123456"},
        roles={
            "quick_answer": {"provider_id": "mock-oa", "model": "gpt-4o-mini"},
            "deep_answer": {"provider_id": "mock-oa", "model": "gpt-4o-mini"},
            "vision": {"provider_id": "mock-oa", "model": "gpt-4o-mini"},
        },
    )

    ctrl = SessionController(
        settings_store=store,
        db=db,
        registry=reg,
        guard=guard,
        budget=BudgetManager(db),
        asr_assets=AsrAssets(data_dir / "asr", guard),
        vad_model_path=Path("resources/silero_vad.onnx"),
    )
    return store, db, ctrl, captured_bodies


def test_telegram_chat_qa_replies_even_in_overlay_mode(tmp_path: Path, monkeypatch: Any) -> None:
    store, db, ctrl, _ = _make_ctrl(tmp_path)

    screen_calls = 0

    def fail_if_captured(*_a: Any, **_kw: Any) -> Any:
        nonlocal screen_calls
        screen_calls += 1
        raise AssertionError("Typed chat question without screen ref should not capture screen")

    monkeypatch.setattr(capture, "capture_monitor_image", fail_if_captured)

    sent: list[dict[str, Any]] = []
    edited: list[dict[str, Any]] = []
    lock = threading.Lock()
    next_mid = [500]

    def fake_send(
        text: str,
        *,
        token: str | None = None,
        chat_id: str | None = None,
        reply_markup: dict[str, Any] | None = None,
        reply_to_message_id: int | None = None,
    ) -> int:
        with lock:
            next_mid[0] += 1
            mid = next_mid[0]
            sent.append(
                {
                    "mid": mid,
                    "text": text,
                    "chat_id": chat_id,
                    "reply_markup": reply_markup,
                    "reply_to": reply_to_message_id,
                }
            )
            return mid

    def fake_edit(
        message_id: int,
        text: str,
        *,
        token: str | None = None,
        chat_id: str | None = None,
        reply_markup: dict[str, Any] | None = None,
    ) -> bool:
        with lock:
            edited.append(
                {
                    "mid": message_id,
                    "text": text,
                    "chat_id": chat_id,
                    "reply_markup": reply_markup,
                }
            )
        return True

    monkeypatch.setattr(bot, "send_message", fake_send)
    monkeypatch.setattr(bot, "edit_message", fake_edit)

    done_ev = threading.Event()

    def on_snap(s: AppSnapshot) -> None:
        say = s.answers.get("say")
        pts = s.answers.get("points")
        if say and pts and say.status == "done" and pts.status == "done":
            done_ev.set()

    ctrl.subscribe(on_snap)

    bridge = TelegramBridge(
        store=store,
        db=db,
        controller=ctrl,
        on_snap_fast=lambda: None,
        on_stop_app=lambda: None,
    )
    ctrl.set_telegram_callback(bridge.on_answer_update)

    bridge._handle_message(
        {"message_id": 77, "chat": {"id": 123456}, "text": "Що таке STRIDE?"},
        "bot-tok",
        "123456",
    )
    assert done_ev.wait(timeout=5.0)
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline:
        with lock:
            if edited and "expand:" in str(edited[-1]["reply_markup"]):
                break
        time.sleep(0.02)

    assert screen_calls == 0
    assert len(sent) == 1
    assert sent[0]["reply_to"] == 77
    assert edited
    assert edited[-1]["mid"] == sent[0]["mid"]
    assert "STRIDE" in edited[-1]["text"]
    assert "expand:" in str(edited[-1]["reply_markup"])

    # Also test reply_to_message context forwarding
    done_ev.clear()
    bridge._handle_message(
        {
            "message_id": 78,
            "chat": {"id": 123456},
            "text": "Поясни детальніше",
            "reply_to_message": {"text": "Threat modeling methodology"},
        },
        "bot-tok",
        "123456",
    )
    assert done_ev.wait(timeout=5.0)
    q = ctrl.snapshot().active_question
    assert q is not None and "Threat modeling methodology" in q.text

    # Typed line-reference question still classifies as screen_reference and captures screen
    ref_captures = [0]

    def fake_ref_capture(*_a: Any, **_kw: Any) -> Any:
        ref_captures[0] += 1
        return Image.new("RGB", (64, 64), (10, 10, 10)), {"left": 0, "top": 0, "width": 64, "height": 64}

    monkeypatch.setattr(capture, "capture_monitor_image", fake_ref_capture)
    done_ev.clear()
    q_ref = ctrl.ask_typed("Що відбувається на 123 строці?")
    assert done_ev.wait(timeout=5.0)
    assert q_ref is not None and q_ref.kind == "screen_reference"
    assert ref_captures[0] >= 1


def test_telegram_photo_message_question(tmp_path: Path, monkeypatch: Any) -> None:
    store, db, ctrl, captured_bodies = _make_ctrl(tmp_path)

    img = Image.new("RGB", (80, 60), (40, 80, 120))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    fake_photo = buf.getvalue()

    monkeypatch.setattr(bot, "download_file_bytes", lambda _tok, fid: fake_photo if fid == "big" else None)

    sent: list[dict[str, Any]] = []
    edited: list[dict[str, Any]] = []
    monkeypatch.setattr(
        bot,
        "send_message",
        lambda text, **_kw: (sent.append({"text": text, "reply_to": _kw.get("reply_to_message_id")}), 901)[1],
    )
    monkeypatch.setattr(
        bot,
        "edit_message",
        lambda mid, text, **_kw: (edited.append({"mid": mid, "text": text, "kb": _kw.get("reply_markup")}), True)[1],
    )

    done_ev = threading.Event()
    ctrl.subscribe(
        lambda s: done_ev.set() if (s.answers.get("screen") and s.answers["screen"].status == "done") else None
    )

    bridge = TelegramBridge(
        store=store,
        db=db,
        controller=ctrl,
        on_snap_fast=lambda: None,
        on_stop_app=lambda: None,
    )
    ctrl.set_telegram_callback(bridge.on_answer_update)

    bridge._handle_message(
        {
            "message_id": 88,
            "chat": {"id": 123456},
            "photo": [{"file_id": "small"}, {"file_id": "big"}],
            "caption": "Поясни код на фото",
        },
        "bot-tok",
        "123456",
    )
    assert done_ev.wait(timeout=5.0)
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline:
        if edited and "STRIDE" in edited[-1]["text"]:
            break
        time.sleep(0.02)

    assert len(sent) == 1
    assert sent[0]["reply_to"] == 88
    assert edited and "STRIDE" in edited[-1]["text"]
    assert captured_bodies and "image_url" in captured_bodies[-1]


def test_resource_path_helpers(tmp_path: Path, monkeypatch: Any) -> None:
    import config as cfg

    assert cfg.get_resource_path("resources", "silero_vad.onnx").is_file()
    assert cfg.get_resource_path("prompts.json").is_file()

    fake_bundle = tmp_path / "meipass"
    (fake_bundle / "resources").mkdir(parents=True)
    vad_copy = fake_bundle / "resources" / "silero_vad.onnx"
    vad_copy.write_bytes(b"vad")
    monkeypatch.setattr(sys, "_MEIPASS", str(fake_bundle), raising=False)
    assert cfg.get_bundle_dir() == fake_bundle
    assert cfg.get_resource_path("resources", "silero_vad.onnx") == vad_copy

    fake_exe = tmp_path / "portable" / "Pragma.exe"
    fake_exe.parent.mkdir(parents=True)
    fake_exe.write_bytes(b"exe")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(fake_exe))
    assert cfg.get_runtime_dir() == fake_exe.parent
