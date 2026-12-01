"""Built-in provider presets matching OpenRouter, Mistral, Direct Cloud, and Local endpoints."""

from __future__ import annotations

from dataclasses import dataclass

from config import ProviderPreset, ProviderProtocol


@dataclass(frozen=True)
class PresetInfo:
    label: str
    protocol: ProviderProtocol
    base_url: str
    needs_key: bool
    key_url: str | None
    note: str
    default_models: tuple[str, ...]


PRESETS: dict[ProviderPreset, PresetInfo] = {
    "openrouter": PresetInfo(
        label="OpenRouter",
        protocol="openai",
        base_url="https://openrouter.ai/api/v1",
        needs_key=True,
        key_url="https://openrouter.ai/keys",
        note="Єдиний ключ для Gemini, OpenAI, Anthropic, DeepSeek, Qwen.",
        default_models=(
            "google/gemini-2.5-flash",
            "openai/gpt-4o-mini",
            "anthropic/claude-3.5-sonnet",
            "qwen/qwen-2.5-72b-instruct",
        ),
    ),
    "mistral": PresetInfo(
        label="Mistral AI",
        protocol="openai",
        base_url="https://api.mistral.ai/v1",
        needs_key=True,
        key_url="https://console.mistral.ai",
        note="Текст і Vision (Pixtral). Швидкі моделі Mistral.",
        default_models=("mistral-large-latest", "mistral-small-latest", "pixtral-12b-2409"),
    ),
    "openai": PresetInfo(
        label="OpenAI",
        protocol="openai",
        base_url="https://api.openai.com/v1",
        needs_key=True,
        key_url="https://platform.openai.com/api-keys",
        note="Текст і зображення. Прямий API OpenAI.",
        default_models=("gpt-4o-mini", "gpt-4o"),
    ),
    "anthropic": PresetInfo(
        label="Anthropic (Claude)",
        protocol="anthropic",
        base_url="https://api.anthropic.com",
        needs_key=True,
        key_url="https://platform.claude.com/settings/keys",
        note="Текст і зображення (Claude 3.5 / 3.7 Sonnet).",
        default_models=("claude-3-5-sonnet-latest", "claude-3-5-haiku-latest"),
    ),
    "gemini": PresetInfo(
        label="Google Gemini",
        protocol="gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        needs_key=True,
        key_url="https://aistudio.google.com/apikey",
        note="Прямий Gemini API (текст і Vision).",
        default_models=("gemini-flash-lite-latest", "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-2.5-pro"),
    ),
    "ollama": PresetInfo(
        label="Ollama (локально)",
        protocol="openai",
        base_url="http://127.0.0.1:11434/v1",
        needs_key=False,
        key_url=None,
        note="Повністю на цьому ПК без інтернету та ключів.",
        default_models=("qwen2.5:14b-instruct", "qwen2.5:7b-instruct"),
    ),
    "lmstudio": PresetInfo(
        label="LM Studio (локально)",
        protocol="openai",
        base_url="http://127.0.0.1:1234/v1",
        needs_key=False,
        key_url=None,
        note="Локальний OpenAI-сумісний сервер.",
        default_models=(),
    ),
    "custom": PresetInfo(
        label="Свій endpoint (OpenAI-compatible)",
        protocol="openai",
        base_url="http://127.0.0.1:8000/v1",
        needs_key=False,
        key_url=None,
        note="vLLM, LiteLLM або будь-який OpenAI-сумісний API.",
        default_models=(),
    ),
}
