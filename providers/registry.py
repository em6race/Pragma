"""Provider resolution, local target detection, fallback selection, and live diagnostics."""

from __future__ import annotations

import base64
import io
import re
import threading
import time
from dataclasses import dataclass

from PIL import Image

from config import ModelRole, ProviderConfig, Settings, SettingsStore
from net.guard import NetGuard, is_loopback_url
from providers.adapters import ChatRequest, ModelInfo, ProviderAdapter, create_adapter
from providers.errors import ProviderError, app_error, to_app_error
from providers.runner import run_stream
from storage.secrets import SecretStore


def _make_red_test_png_b64() -> str:
    img = Image.new("RGB", (32, 32), (220, 20, 20))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


_RED_PNG_B64 = _make_red_test_png_b64()


def is_local_target(base_url: str, model: str) -> bool:
    """True only when endpoint is loopback AND model is not a remote `*:cloud` proxy."""
    return is_loopback_url(base_url) and not re.search(r"[:-]cloud$", model or "", re.IGNORECASE)


@dataclass
class ResolvedTarget:
    cfg: ProviderConfig
    model: str
    adapter: ProviderAdapter
    is_local: bool


@dataclass
class ProviderTestReport:
    models_ok: bool
    models_count: int = 0
    models_ms: int | None = None
    models_error: str | None = None
    text_ok: bool | None = None
    text_ms: int | None = None
    text_sample: str | None = None
    text_error: str | None = None
    vision_ok: bool | None = None
    vision_error: str | None = None


class ProviderRegistry:
    """Caches provider adapters, model lists, and verified text/vision capabilities."""

    _MODEL_TTL_S = 600.0

    def __init__(self, store: SettingsStore, secrets: SecretStore, guard: NetGuard) -> None:
        self.store = store
        self.secrets = secrets
        self.guard = guard
        self._lock = threading.RLock()
        self._adapters: dict[str, ProviderAdapter] = {}
        self._model_cache: dict[str, tuple[float, list[ModelInfo]]] = {}
        self.text_ok: dict[str, bool] = {}
        self.vision_ok: dict[str, bool] = {}

    def invalidate(self, provider_id: str | None = None) -> None:
        with self._lock:
            if provider_id:
                self._adapters.pop(provider_id, None)
                self._model_cache.pop(provider_id, None)
            else:
                self._adapters.clear()
                self._model_cache.clear()

    def adapter(self, provider_id: str) -> ProviderAdapter | None:
        cfg = self.store.get_provider(provider_id)
        if not cfg:
            return None
        with self._lock:
            ad = self._adapters.get(provider_id)
            if ad is None:
                key = self.secrets.get(f"provider:{provider_id}")
                ad = create_adapter(cfg, key, self.guard)
                self._adapters[provider_id] = ad
            return ad

    def list_models(self, provider_id: str, refresh: bool = False) -> list[ModelInfo]:
        with self._lock:
            cached = self._model_cache.get(provider_id)
            if cached and not refresh and (time.monotonic() - cached[0]) < self._MODEL_TTL_S:
                return list(cached[1])
        ad = self.adapter(provider_id)
        if not ad:
            return []
        models = ad.list_models(timeout_s=15.0)
        with self._lock:
            self._model_cache[provider_id] = (time.monotonic(), list(models))
        return models

    def resolve(self, role: ModelRole, settings: Settings | None = None) -> ResolvedTarget | None:
        st = settings or self.store.get()
        target = st.roles.get(role)
        if not target or not target.model:
            return None
        cfg = self.store.get_provider(target.provider_id)
        if not cfg:
            return None
        ad = self.adapter(cfg.id)
        if not ad:
            return None
        return ResolvedTarget(cfg=cfg, model=target.model, adapter=ad, is_local=is_local_target(cfg.base_url, target.model))

    def fallback(self, role: ModelRole, exclude_provider_id: str, settings: Settings | None = None) -> ResolvedTarget | None:
        st = settings or self.store.get()
        order: list[ModelRole] = [role] + [r for r in ("quick_answer", "deep_answer") if r != role]
        for r in order:
            t = st.roles.get(r)
            if not t or t.provider_id == exclude_provider_id or not t.model:
                continue
            cfg = self.store.get_provider(t.provider_id)
            if cfg and cfg.allow_fallback:
                ad = self.adapter(cfg.id)
                if ad:
                    return ResolvedTarget(cfg=cfg, model=t.model, adapter=ad, is_local=is_local_target(cfg.base_url, t.model))
        # Also allow falling back to any other configured provider with allow_fallback=True using its preset/first model
        for cfg in self.store.providers():
            if cfg.id == exclude_provider_id or not cfg.allow_fallback:
                continue
            for r in ("quick_answer", "deep_answer", "vision"):
                t = st.roles.get(r)
                if t and t.provider_id == cfg.id and t.model:
                    ad = self.adapter(cfg.id)
                    if ad:
                        return ResolvedTarget(cfg=cfg, model=t.model, adapter=ad, is_local=is_local_target(cfg.base_url, t.model))
        return None

    def test_provider(self, provider_id: str, model: str | None = None) -> ProviderTestReport:
        cfg = self.store.get_provider(provider_id)
        ad = self.adapter(provider_id)
        if not cfg or not ad:
            return ProviderTestReport(models_ok=False, models_error="Провайдер не знайдений")
        return self._probe_adapter(cfg, ad, model=model, cache_provider_id=provider_id)

    def test_credentials(self, cfg: ProviderConfig, api_key: str, model: str | None = None) -> ProviderTestReport:
        """Probe an unsaved/temporary provider configuration and API key without mutating SecretStore."""
        ad = create_adapter(cfg, api_key, self.guard)
        return self._probe_adapter(cfg, ad, model=model, cache_provider_id=None)

    def _probe_adapter(
        self,
        cfg: ProviderConfig,
        ad: ProviderAdapter,
        *,
        model: str | None = None,
        cache_provider_id: str | None = None,
    ) -> ProviderTestReport:
        t0 = time.monotonic()
        try:
            models = self.list_models(cache_provider_id, refresh=True) if cache_provider_id else ad.list_models()
            models_ms = int((time.monotonic() - t0) * 1000)
        except Exception as exc:
            err = to_app_error(exc)
            detail = f"{err.message}: {err.detail}" if err.detail else err.message
            return ProviderTestReport(models_ok=False, models_error=detail)

        report = ProviderTestReport(models_ok=True, models_count=len(models), models_ms=models_ms)
        if not model:
            return report

        local = is_local_target(cfg.base_url, model)
        timeout_ms = 90000 if local else max(cfg.timeout_ms, 20000)
        cancel = threading.Event()

        try:
            res = run_stream(
                ad,
                ChatRequest(model=model, messages=[{"role": "user", "content": "Reply with exactly: OK"}], max_tokens=32, temperature=0.0),
                cancel,
                timeout_ms=timeout_ms,
                idle_ms=timeout_ms,
                retries=1,
            )
            report.text_ok = bool(res.text.strip())
            report.text_ms = res.first_token_ms
            report.text_sample = res.text.strip()[:60]
        except Exception as exc:
            err = to_app_error(exc)
            report.text_ok = False
            report.text_error = f"{err.message}: {err.detail}" if err.detail else err.message

        if cache_provider_id:
            self.text_ok[f"{cache_provider_id}/{model}"] = bool(report.text_ok)

        known_model = next((m for m in models if m.id == model), None)
        if known_model and known_model.vision is False:
            if cache_provider_id:
                self.vision_ok[f"{cache_provider_id}/{model}"] = False
            report.vision_ok = False
            report.vision_error = "Модель без підтримки зображень — для скрінів працюватиме локальний OCR"
            return report

        try:
            vis_res = run_stream(
                ad,
                ChatRequest(
                    model=model,
                    messages=[
                        {
                            "role": "user",
                            "content": "What is the main color of this image? Reply in one word.",
                            "images": [{"mime": "image/png", "base64": _RED_PNG_B64}],
                        }
                    ],
                    max_tokens=32,
                    temperature=0.0,
                ),
                cancel,
                timeout_ms=timeout_ms,
                idle_ms=timeout_ms,
                retries=0,
            )
            ok = bool(re.search(r"red|красн|червон|červen", vis_res.text, re.IGNORECASE))
            report.vision_ok = ok
            if not ok:
                report.vision_error = f"Модель не розпізнала тестовий червоний PNG («{vis_res.text.strip()[:40]}»)"
        except Exception as exc:
            err = to_app_error(exc)
            report.vision_ok = False
            report.vision_error = err.message

        if cache_provider_id:
            self.vision_ok[f"{cache_provider_id}/{model}"] = bool(report.vision_ok)
        return report

    def warmup_local(self, role: ModelRole = "quick_answer") -> None:
        """Warm up a local loopback model (e.g. Ollama) with a 1-token background request."""
        resolved = self.resolve(role)
        if not resolved or not resolved.is_local:
            return

        def _bg() -> None:
            try:
                run_stream(
                    resolved.adapter,
                    ChatRequest(model=resolved.model, messages=[{"role": "user", "content": "hi"}], max_tokens=1, temperature=0.0),
                    threading.Event(),
                    timeout_ms=90000,
                    idle_ms=90000,
                    retries=0,
                )
            except Exception:
                pass

        threading.Thread(target=_bg, daemon=True).start()
