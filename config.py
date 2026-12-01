"""Typed configuration, settings persistence, and .env migration for Pragma v2."""

from __future__ import annotations

import json
import os
import sys
import threading
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal

from dotenv import dotenv_values, load_dotenv

from storage.secrets import SecretStore

load_dotenv()

OutputMode = Literal["overlay", "telegram", "both"]
AnswerLang = Literal["auto", "sk", "uk", "ru", "en"]
AsrLang = Literal["auto", "sk", "uk", "ru", "en"]
AsrBackend = Literal["cpu", "cuda"]
AsrModel = Literal["base", "small", "turbo"]
ProviderProtocol = Literal["openai", "anthropic", "gemini"]
ProviderPreset = Literal["openrouter", "mistral", "openai", "anthropic", "gemini", "ollama", "lmstudio", "custom"]
ModelRole = Literal["quick_answer", "deep_answer", "vision"]


def get_bundle_dir() -> Path:
    """Return directory containing bundled read-only assets (PyInstaller _MEIPASS or repo root)."""
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        return Path(meipass)
    return Path(__file__).resolve().parent


def get_runtime_dir() -> Path:
    """Return directory next to the executable when frozen, or repo root in source mode."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def get_resource_path(*parts: str) -> Path:
    """Resolve a bundled read-only resource path for both source and PyInstaller builds."""
    return get_bundle_dir().joinpath(*parts)


def get_app_data_dir() -> Path:
    """Return Pragma's persistent user data directory (%APPDATA%\\Pragma on Windows)."""
    override = os.getenv("PRAGMA_DATA_DIR")
    if override:
        p = Path(override)
        p.mkdir(parents=True, exist_ok=True)
        return p
    if sys.platform == "win32":
        base = Path(os.getenv("APPDATA") or (Path.home() / "AppData" / "Roaming"))
    else:
        base = Path(os.getenv("XDG_CONFIG_HOME") or (Path.home() / ".config"))
    p = base / "Pragma"
    p.mkdir(parents=True, exist_ok=True)
    return p


@dataclass
class AudioSettings:
    device_id: str = "default"
    vad_threshold: float = 0.5
    asr_backend: AsrBackend = "cpu"
    asr_model: AsrModel = "base"
    asr_lang: AsrLang = "sk"
    end_pause_ms: int = 700


@dataclass
class OverlaySettings:
    bounds: dict[str, int] | None = None
    bg_alpha: float = 0.88
    font_scale: float = 1.0
    expanded: bool = False
    protect_capture: bool = True
    click_through: bool = False
    panic_quits: bool = False


@dataclass
class ShortcutSettings:
    answer_now: str = "ctrl+alt+enter"
    answer_voice_screen: str = "ctrl+alt+g"
    snap_region: str = "ctrl+alt+s"
    snap_fast: str = "f8"
    toggle_overlay: str = "ctrl+alt+h"
    toggle_clickthrough: str = "ctrl+alt+t"
    toggle_listen: str = "ctrl+alt+l"
    expand: str = "ctrl+alt+e"
    scroll_up: str = "ctrl+alt+up"
    scroll_down: str = "ctrl+alt+down"
    panic: str = "ctrl+alt+backspace"


@dataclass
class ModelPrice:
    input_per_mtok: float
    output_per_mtok: float


@dataclass
class BudgetLimits:
    per_session_usd: float | None = None
    per_day_usd: float | None = None
    requests_per_minute: int = 20
    pricing: dict[str, ModelPrice] = field(default_factory=dict)


@dataclass
class RoleTarget:
    provider_id: str
    model: str


@dataclass
class TelegramSettings:
    enabled: bool = True
    chat_id: str = ""


@dataclass
class ProviderConfig:
    id: str
    label: str
    preset: ProviderPreset
    protocol: ProviderProtocol
    base_url: str
    has_key: bool = False
    allow_fallback: bool = True
    timeout_ms: int = 15000


@dataclass
class Settings:
    active_profile_id: str | None = None
    output_mode: OutputMode = "both"
    offline_mode: bool = False
    answer_lang: AnswerLang = "sk"
    bilingual_ua_hint: bool = True
    auto_answer: bool = False
    screen_aware_defense: bool = True
    demo_monitor_index: int = 0
    ocr_only: bool = False
    history_enabled: bool = True
    audio: AudioSettings = field(default_factory=AudioSettings)
    overlay: OverlaySettings = field(default_factory=OverlaySettings)
    shortcuts: ShortcutSettings = field(default_factory=ShortcutSettings)
    roles: dict[ModelRole, RoleTarget | None] = field(
        default_factory=lambda: {"quick_answer": None, "deep_answer": None, "vision": None}
    )
    telegram: TelegramSettings = field(default_factory=TelegramSettings)
    budget: BudgetLimits = field(default_factory=BudgetLimits)


def _merge_dataclass(cls: type, data: dict[str, Any] | None) -> Any:
    inst = cls()
    if not isinstance(data, dict):
        return inst
    for key, val in data.items():
        if hasattr(inst, key):
            setattr(inst, key, val)
    return inst


def _settings_from_dict(raw: dict[str, Any]) -> Settings:
    s = Settings()
    for key in (
        "active_profile_id",
        "output_mode",
        "offline_mode",
        "answer_lang",
        "bilingual_ua_hint",
        "auto_answer",
        "screen_aware_defense",
        "demo_monitor_index",
        "ocr_only",
        "history_enabled",
    ):
        if key in raw:
            setattr(s, key, raw[key])
    s.audio = _merge_dataclass(AudioSettings, raw.get("audio"))
    s.overlay = _merge_dataclass(OverlaySettings, raw.get("overlay"))
    s.shortcuts = _merge_dataclass(ShortcutSettings, raw.get("shortcuts"))
    s.telegram = _merge_dataclass(TelegramSettings, raw.get("telegram"))

    raw_roles = raw.get("roles")
    if isinstance(raw_roles, dict):
        roles: dict[ModelRole, RoleTarget | None] = {"quick_answer": None, "deep_answer": None, "vision": None}
        for role_name in ("quick_answer", "deep_answer", "vision"):
            val = raw_roles.get(role_name)
            if isinstance(val, dict) and val.get("provider_id") and val.get("model"):
                roles[role_name] = RoleTarget(provider_id=str(val["provider_id"]), model=str(val["model"]))
        s.roles = roles

    raw_budget = raw.get("budget")
    if isinstance(raw_budget, dict):
        pricing: dict[str, ModelPrice] = {}
        for k, p in (raw_budget.get("pricing") or {}).items():
            if isinstance(p, dict):
                pricing[str(k)] = ModelPrice(
                    input_per_mtok=float(p.get("input_per_mtok", 0.0)),
                    output_per_mtok=float(p.get("output_per_mtok", 0.0)),
                )
        s.budget = BudgetLimits(
            per_session_usd=raw_budget.get("per_session_usd"),
            per_day_usd=raw_budget.get("per_day_usd"),
            requests_per_minute=int(raw_budget.get("requests_per_minute", 20)),
            pricing=pricing,
        )
    return s


def _settings_to_dict(s: Settings) -> dict[str, Any]:
    return asdict(s)


class SettingsStore:
    """Thread-safe JSON configuration and provider list backed by SecretStore."""

    def __init__(self, data_dir: Path, secrets: SecretStore) -> None:
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.secrets = secrets
        self._settings_path = self.data_dir / "settings.json"
        self._providers_path = self.data_dir / "providers.json"
        self._lock = threading.RLock()
        self._settings = self._load_settings()
        self._providers = self._load_providers()

    def _load_settings(self) -> Settings:
        if self._settings_path.exists():
            try:
                raw = json.loads(self._settings_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    return _settings_from_dict(raw)
            except Exception:
                pass
        return Settings()

    def _load_providers(self) -> list[ProviderConfig]:
        if not self._providers_path.exists():
            return []
        try:
            raw = json.loads(self._providers_path.read_text(encoding="utf-8"))
            if not isinstance(raw, list):
                return []
            out: list[ProviderConfig] = []
            for item in raw:
                if isinstance(item, dict) and item.get("id"):
                    pid = str(item["id"])
                    out.append(
                        ProviderConfig(
                            id=pid,
                            label=str(item.get("label", pid)),
                            preset=item.get("preset", "custom"),
                            protocol=item.get("protocol", "openai"),
                            base_url=str(item.get("base_url", "")),
                            has_key=self.secrets.has(f"provider:{pid}"),
                            allow_fallback=bool(item.get("allow_fallback", True)),
                            timeout_ms=int(item.get("timeout_ms", 15000)),
                        )
                    )
            return out
        except Exception:
            return []

    def _atomic_write(self, path: Path, payload: Any) -> None:
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, path)

    def get(self) -> Settings:
        with self._lock:
            return _settings_from_dict(_settings_to_dict(self._settings))

    def save(self, settings: Settings) -> Settings:
        with self._lock:
            self._settings = _settings_from_dict(_settings_to_dict(settings))
            self._atomic_write(self._settings_path, _settings_to_dict(self._settings))
            return self.get()

    def patch(self, **kwargs: Any) -> Settings:
        with self._lock:
            cur = _settings_to_dict(self._settings)
            for k, v in kwargs.items():
                if isinstance(v, dict) and isinstance(cur.get(k), dict) and k != "roles":
                    cur[k].update(v)
                elif k == "roles" and isinstance(v, dict):
                    cur.setdefault("roles", {}).update(v)
                else:
                    cur[k] = v
            self._settings = _settings_from_dict(cur)
            self._atomic_write(self._settings_path, _settings_to_dict(self._settings))
            return self.get()

    def providers(self) -> list[ProviderConfig]:
        with self._lock:
            return [
                ProviderConfig(
                    id=p.id,
                    label=p.label,
                    preset=p.preset,
                    protocol=p.protocol,
                    base_url=p.base_url,
                    has_key=self.secrets.has(f"provider:{p.id}"),
                    allow_fallback=p.allow_fallback,
                    timeout_ms=p.timeout_ms,
                )
                for p in self._providers
            ]

    def get_provider(self, provider_id: str) -> ProviderConfig | None:
        return next((p for p in self.providers() if p.id == provider_id), None)

    def upsert_provider(self, cfg: ProviderConfig, api_key: str | None = None) -> ProviderConfig:
        with self._lock:
            if api_key is not None and api_key.strip():
                self.secrets.set(f"provider:{cfg.id}", api_key.strip())
            updated = [p for p in self._providers if p.id != cfg.id]
            saved = ProviderConfig(
                id=cfg.id,
                label=cfg.label,
                preset=cfg.preset,
                protocol=cfg.protocol,
                base_url=cfg.base_url.rstrip("/"),
                has_key=self.secrets.has(f"provider:{cfg.id}"),
                allow_fallback=cfg.allow_fallback,
                timeout_ms=cfg.timeout_ms,
            )
            updated.append(saved)
            self._providers = updated
            self._atomic_write(self._providers_path, [asdict(p) for p in updated])
            return saved

    def remove_provider(self, provider_id: str) -> None:
        with self._lock:
            self.secrets.delete(f"provider:{provider_id}")
            self._providers = [p for p in self._providers if p.id != provider_id]
            self._atomic_write(self._providers_path, [asdict(p) for p in self._providers])
            roles = dict(self._settings.roles)
            changed = False
            for r, tgt in list(roles.items()):
                if tgt and tgt.provider_id == provider_id:
                    roles[r] = None
                    changed = True
            if changed:
                self._settings.roles = roles
                self._atomic_write(self._settings_path, _settings_to_dict(self._settings))

    def set_telegram_token(self, token: str) -> None:
        cleaned = token.strip()
        if cleaned:
            self.secrets.set("telegram:bot_token", cleaned)
        else:
            self.secrets.delete("telegram:bot_token")

    def get_telegram_token(self) -> str | None:
        return self.secrets.get("telegram:bot_token")

    def import_from_dotenv(self, env_path: Path = Path(".env")) -> bool:
        """Import legacy .env credentials into SecretStore and SettingsStore once."""
        if not env_path.exists():
            return False
        values = dotenv_values(env_path)
        if not values:
            return False

        imported = False
        with self._lock:
            bot_token = (values.get("BOT_TOKEN") or "").strip()
            chat_id = (values.get("CHAT_ID") or "").strip()
            if bot_token and not bot_token.startswith("...") and not self.get_telegram_token():
                self.set_telegram_token(bot_token)
                imported = True
            if chat_id and not chat_id.startswith("...") and not self._settings.telegram.chat_id:
                self._settings.telegram.chat_id = chat_id
                imported = True

            if not self._providers:
                mistral_key = (values.get("MISTRAL_API_KEY") or "").strip()
                openrouter_key = (values.get("OPENROUTER_API_KEY") or "").strip()
                solver_model = (values.get("SOLVER_MODEL") or "mistral-large-latest").strip()

                if mistral_key and not mistral_key.startswith("...."):
                    pid = f"mistral-{uuid.uuid4().hex[:6]}"
                    self.upsert_provider(
                        ProviderConfig(
                            id=pid,
                            label="Mistral AI (імпортовано)",
                            preset="mistral",
                            protocol="openai",
                            base_url="https://api.mistral.ai/v1",
                        ),
                        api_key=mistral_key,
                    )
                    self._settings.roles["quick_answer"] = RoleTarget(pid, solver_model)
                    self._settings.roles["deep_answer"] = RoleTarget(pid, solver_model)
                    self._settings.roles["vision"] = RoleTarget(pid, "pixtral-12b-2409")
                    imported = True

                if openrouter_key and not openrouter_key.endswith("..."):
                    pid = f"openrouter-{uuid.uuid4().hex[:6]}"
                    self.upsert_provider(
                        ProviderConfig(
                            id=pid,
                            label="OpenRouter (імпортовано)",
                            preset="openrouter",
                            protocol="openai",
                            base_url="https://openrouter.ai/api/v1",
                        ),
                        api_key=openrouter_key,
                    )
                    if not self._settings.roles["quick_answer"]:
                        self._settings.roles["quick_answer"] = RoleTarget(pid, "google/gemini-2.5-flash")
                        self._settings.roles["deep_answer"] = RoleTarget(pid, "google/gemini-2.5-flash")
                    if not self._settings.roles["vision"]:
                        self._settings.roles["vision"] = RoleTarget(pid, "google/gemini-2.5-flash")
                    imported = True

            hotkey = (values.get("HOTKEY") or "").strip()
            quit_hotkey = (values.get("QUIT_HOTKEY") or "").strip()
            if hotkey and not self._settings_path.exists():
                self._settings.shortcuts.snap_fast = hotkey
                imported = True
            if quit_hotkey and not self._settings_path.exists():
                self._settings.shortcuts.panic = quit_hotkey
                imported = True

            if imported:
                self._atomic_write(self._settings_path, _settings_to_dict(self._settings))
        return imported


# ------------------------------------------------------------------
# Legacy compatibility & prompt templates
# ------------------------------------------------------------------
BOT_TOKEN = os.getenv("BOT_TOKEN")
CHAT_ID = os.getenv("CHAT_ID")
MISTRAL_API_KEY = os.getenv("MISTRAL_API_KEY")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")
HOTKEY = os.getenv("HOTKEY", "f8")
QUIT_HOTKEY = os.getenv("QUIT_HOTKEY", "ctrl+alt+shift+q")
SOLVER_MODEL = os.getenv("SOLVER_MODEL", "mistral-large-latest")
ENABLE_LOGGING = os.getenv("ENABLE_LOGGING", "false").lower() == "true"
PROVIDER_ORDER = ["mistral", "gemini", "openai", "anthropic"]

_DEFAULT_PROMPTS = {
    "EXTRACT_PROMPT": "Витягни текст з екрану дослівно.",
    "SOLVE_PROMPT_MISTRAL": "Дай правильну відповідь.",
    "SOLVE_PROMPT_GEMINI": "Розв'яжи задачу докладно.",
    "SOLVE_PROMPT_DEFAULT": "Дай відповідь.",
    "COMPRESS_PROMPT": "Видай ТІЛЬКИ фінальну відповідь: {solution}",
    "DEFENSE_SAY_HINT": "1-2 природні фрази від першої особи, готові для усної відповіді.",
    "DEFENSE_POINTS_HINT": "3-5 коротких тез з посиланням на код [file:line] та теорію.",
    "DEFENSE_LINE_BREAKDOWN_HINT": "Огляд функції, покроковий розбір рядків (L...) та словник символів/прапорців.",
}

PROMPTS: dict[str, str] = dict(_DEFAULT_PROMPTS)
try:
    for _prompts_file in (get_resource_path("prompts.json"), get_runtime_dir() / "prompts.json"):
        if _prompts_file.exists():
            PROMPTS.update(json.loads(_prompts_file.read_text(encoding="utf-8")))
except Exception as exc:
    print(f"Warning: Could not load prompts.json: {exc}")


def get_prompt(key: str, **kwargs: Any) -> str:
    text = PROMPTS.get(key, "")
    if kwargs:
        text = text.format(**kwargs)
    return text
