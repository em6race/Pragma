"""Legacy compatibility facade over modular providers/ and screen/ocr.py."""

from __future__ import annotations

import datetime
from typing import Any

from config import ENABLE_LOGGING, PROVIDER_ORDER, SettingsStore, get_app_data_dir
from net.guard import NetGuard
from providers.adapters import ChatRequest
from providers.registry import ProviderRegistry
from providers.runner import run_stream
from screen.ocr import extract_text_local
from storage.secrets import SecretStore

__all__ = ["check_tokens", "extract_text_local", "get_next_provider", "log_history", "process_task"]


def log_history(question: str, answer: str, provider: str) -> None:
    if not ENABLE_LOGGING:
        return
    try:
        with open("history.log", "a", encoding="utf-8") as f:
            f.write(f"=== {datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')} [{provider.upper()}] ===\n")
            f.write(f"Question: {question}\n")
            f.write(f"Answer: {answer}\n\n")
    except Exception as exc:
        print(f"Error logging to history: {exc}")


def check_tokens() -> dict[str, bool]:
    data_dir = get_app_data_dir()
    secrets = SecretStore(data_dir / "secrets.bin")
    store = SettingsStore(data_dir, secrets)
    store.import_from_dotenv()
    guard = NetGuard()
    reg = ProviderRegistry(store, secrets, guard)
    st = store.get()
    status: dict[str, bool] = {}
    for role in ("quick_answer", "deep_answer", "vision"):
        tgt = st.roles.get(role)
        if tgt:
            rep = reg.test_provider(tgt.provider_id, tgt.model)
            status[tgt.provider_id] = bool(rep.text_ok)
    return status


def get_next_provider(current: str) -> str | None:
    try:
        idx = PROVIDER_ORDER.index(current)
        for candidate in PROVIDER_ORDER[idx + 1 :]:
            return candidate
    except ValueError:
        pass
    return None


def process_task(image_b64: str, image_bytes: bytes, provider: str) -> str:
    """Legacy synchronous wrapper retained for backwards compatibility."""
    import threading

    data_dir = get_app_data_dir()
    secrets = SecretStore(data_dir / "secrets.bin")
    store = SettingsStore(data_dir, secrets)
    store.import_from_dotenv()
    guard = NetGuard()
    reg = ProviderRegistry(store, secrets, guard)
    st = store.get()
    resolved = reg.resolve("vision", st) or reg.resolve("quick_answer", st)
    if not resolved:
        raise RuntimeError("Немає налаштованого AI-провайдера")
    req = ChatRequest(
        model=resolved.model,
        messages=[
            {
                "role": "user",
                "content": "Дай коротку, точну відповідь без LaTeX за скріном.",
                "images": [{"mime": "image/jpeg", "base64": image_b64}],
            }
        ],
        max_tokens=600,
    )
    res = run_stream(resolved.adapter, req, threading.Event())
    log_history(f"[{provider}] screen", res.text, resolved.cfg.label)
    return res.text
