"""Unified streaming adapters for OpenAI-compatible, Anthropic, and Gemini protocols."""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from typing import Any, Iterator, Protocol

import httpx

from config import ProviderConfig
from net.guard import NetGuard
from providers.errors import ProviderError, from_http_status, to_app_error


@dataclass
class ModelInfo:
    id: str
    label: str | None = None
    vision: bool | None = None


@dataclass
class ChatRequest:
    model: str
    messages: list[dict[str, Any]]
    max_tokens: int = 800
    temperature: float = 0.3


@dataclass
class StreamChunk:
    type: str  # "text" | "usage"
    text: str = ""
    input_tokens: int = 0
    output_tokens: int = 0


class ProviderAdapter(Protocol):
    """Protocol implemented by every LLM transport adapter."""

    def list_models(self, timeout_s: float = 15.0) -> list[ModelInfo]: ...

    def stream(
        self,
        req: ChatRequest,
        cancel_event: threading.Event,
        timeout_s: float = 25.0,
    ) -> Iterator[StreamChunk]: ...


def _iter_sse_json(resp: httpx.Response, cancel_event: threading.Event) -> Iterator[dict[str, Any]]:
    """Parse SSE `data:` payloads cleanly while honoring cancel_event."""
    for raw_line in resp.iter_lines():
        if cancel_event.is_set():
            return
        if not raw_line:
            continue
        line = raw_line.strip()
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if not payload or payload == "[DONE]":
            continue
        try:
            obj = json.loads(payload)
            if isinstance(obj, dict):
                yield obj
        except json.JSONDecodeError:
            continue


def _raise_for_bad_status(resp: httpx.Response) -> None:
    if resp.status_code >= 400:
        try:
            body = resp.read().decode("utf-8", errors="replace")
        except Exception:
            body = resp.text if hasattr(resp, "text") else ""
        raise ProviderError(
            from_http_status(
                resp.status_code,
                body_text=body,
                retry_after_header=resp.headers.get("retry-after"),
            )
        )


class OpenAICompatibleAdapter:
    """Adapter for OpenAI, OpenRouter, Mistral, Ollama, LM Studio, and custom OpenAI APIs."""

    def __init__(self, cfg: ProviderConfig, api_key: str | None, guard: NetGuard) -> None:
        self.cfg = cfg
        self.api_key = api_key or ""
        self.guard = guard
        self.base = cfg.base_url.rstrip("/")

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if self.cfg.preset == "openrouter":
            headers["HTTP-Referer"] = "https://github.com/em6race/Pragma"
            headers["X-Title"] = "Pragma"
        return headers

    def list_models(self, timeout_s: float = 15.0) -> list[ModelInfo]:
        try:
            resp = self.guard.request("GET", f"{self.base}/models", headers=self._headers(), timeout=timeout_s)
            _raise_for_bad_status(resp)
            data = resp.json()
            items = data.get("data") or data.get("models") or []
            models: list[ModelInfo] = []
            for item in items:
                if not isinstance(item, dict):
                    continue
                mid = str(item.get("id") or item.get("name") or "").strip()
                if not mid:
                    continue
                arch = item.get("architecture") or {}
                modality = str(arch.get("modality") or "")
                vision: bool | None = None
                if "image" in modality:
                    vision = True
                elif modality:
                    vision = False
                models.append(ModelInfo(id=mid, label=item.get("name") or mid, vision=vision))
            return models
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(to_app_error(exc)) from exc

    def _format_messages(self, messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for m in messages:
            images = m.get("images") or []
            if not images:
                out.append({"role": m["role"], "content": m["content"]})
            else:
                blocks: list[dict[str, Any]] = [{"type": "text", "text": m["content"]}]
                for img in images:
                    mime = img.get("mime", "image/png")
                    b64 = img.get("base64", "")
                    blocks.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
                out.append({"role": m["role"], "content": blocks})
        return out

    def stream(
        self,
        req: ChatRequest,
        cancel_event: threading.Event,
        timeout_s: float = 25.0,
    ) -> Iterator[StreamChunk]:
        body: dict[str, Any] = {
            "model": req.model,
            "messages": self._format_messages(req.messages),
            "max_tokens": req.max_tokens,
            "temperature": req.temperature,
            "stream": True,
        }
        if self.cfg.preset in ("openai", "openrouter", "ollama", "lmstudio"):
            body["stream_options"] = {"include_usage": True}

        timeout = httpx.Timeout(connect=10.0, read=timeout_s, write=15.0, pool=10.0)
        try:
            with self.guard.stream(
                "POST",
                f"{self.base}/chat/completions",
                headers=self._headers(),
                json=body,
                timeout=timeout,
            ) as resp:
                _raise_for_bad_status(resp)
                for chunk in _iter_sse_json(resp, cancel_event):
                    if cancel_event.is_set():
                        return
                    usage = chunk.get("usage")
                    if isinstance(usage, dict):
                        in_tok = int(usage.get("prompt_tokens") or 0)
                        out_tok = int(usage.get("completion_tokens") or 0)
                        if in_tok or out_tok:
                            yield StreamChunk(type="usage", input_tokens=in_tok, output_tokens=out_tok)
                    choices = chunk.get("choices") or []
                    if choices:
                        delta = choices[0].get("delta") or {}
                        text = delta.get("content")
                        if isinstance(text, str) and text:
                            yield StreamChunk(type="text", text=text)
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(to_app_error(exc)) from exc


class AnthropicAdapter:
    """Adapter for Anthropic Messages API with SSE streaming."""

    def __init__(self, cfg: ProviderConfig, api_key: str | None, guard: NetGuard) -> None:
        self.cfg = cfg
        self.api_key = api_key or ""
        self.guard = guard
        self.base = cfg.base_url.rstrip("/")

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
        }

    def list_models(self, timeout_s: float = 15.0) -> list[ModelInfo]:
        try:
            resp = self.guard.request("GET", f"{self.base}/v1/models", headers=self._headers(), timeout=timeout_s)
            _raise_for_bad_status(resp)
            items = resp.json().get("data") or []
            return [
                ModelInfo(id=str(it["id"]), label=it.get("display_name") or it["id"], vision=True)
                for it in items
                if isinstance(it, dict) and it.get("id")
            ]
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(to_app_error(exc)) from exc

    def stream(
        self,
        req: ChatRequest,
        cancel_event: threading.Event,
        timeout_s: float = 25.0,
    ) -> Iterator[StreamChunk]:
        system_parts = [m["content"] for m in req.messages if m["role"] == "system"]
        conv: list[dict[str, Any]] = []
        for m in req.messages:
            if m["role"] == "system":
                continue
            images = m.get("images") or []
            if not images:
                conv.append({"role": m["role"], "content": m["content"]})
            else:
                blocks: list[dict[str, Any]] = []
                for img in images:
                    blocks.append(
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": img.get("mime", "image/png"),
                                "data": img.get("base64", ""),
                            },
                        }
                    )
                blocks.append({"type": "text", "text": m["content"]})
                conv.append({"role": m["role"], "content": blocks})

        body: dict[str, Any] = {
            "model": req.model,
            "max_tokens": req.max_tokens,
            "temperature": req.temperature,
            "messages": conv,
            "stream": True,
        }
        if system_parts:
            body["system"] = "\n\n".join(system_parts)

        timeout = httpx.Timeout(connect=10.0, read=timeout_s, write=15.0, pool=10.0)
        in_tok = 0
        out_tok = 0
        try:
            with self.guard.stream(
                "POST",
                f"{self.base}/v1/messages",
                headers=self._headers(),
                json=body,
                timeout=timeout,
            ) as resp:
                _raise_for_bad_status(resp)
                for event in _iter_sse_json(resp, cancel_event):
                    if cancel_event.is_set():
                        return
                    etype = event.get("type")
                    if etype == "message_start":
                        u = (event.get("message") or {}).get("usage") or {}
                        in_tok = int(u.get("input_tokens") or 0)
                    elif etype == "content_block_delta":
                        delta = event.get("delta") or {}
                        if delta.get("type") == "text_delta" and delta.get("text"):
                            yield StreamChunk(type="text", text=str(delta["text"]))
                    elif etype == "message_delta":
                        u = event.get("usage") or {}
                        out_tok = int(u.get("output_tokens") or 0)
                        if in_tok or out_tok:
                            yield StreamChunk(type="usage", input_tokens=in_tok, output_tokens=out_tok)
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(to_app_error(exc)) from exc


class GeminiAdapter:
    """Adapter for Google Gemini REST SSE API."""

    def __init__(self, cfg: ProviderConfig, api_key: str | None, guard: NetGuard) -> None:
        self.cfg = cfg
        self.api_key = api_key or ""
        self.guard = guard
        self.base = cfg.base_url.rstrip("/")

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-goog-api-key": self.api_key,
        }

    def list_models(self, timeout_s: float = 15.0) -> list[ModelInfo]:
        try:
            resp = self.guard.request("GET", f"{self.base}/models", headers=self._headers(), timeout=timeout_s)
            _raise_for_bad_status(resp)
            items = resp.json().get("models") or []
            out: list[ModelInfo] = []
            for it in items:
                if not isinstance(it, dict):
                    continue
                methods = it.get("supportedGenerationMethods") or []
                if methods and "generateContent" not in methods:
                    continue
                mid = str(it.get("name") or "").removeprefix("models/")
                if mid:
                    out.append(ModelInfo(id=mid, label=it.get("displayName") or mid, vision=True))
            return out
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(to_app_error(exc)) from exc

    def stream(
        self,
        req: ChatRequest,
        cancel_event: threading.Event,
        timeout_s: float = 25.0,
    ) -> Iterator[StreamChunk]:
        system_parts = [m["content"] for m in req.messages if m["role"] == "system"]
        contents: list[dict[str, Any]] = []
        for m in req.messages:
            if m["role"] == "system":
                continue
            role = "model" if m["role"] == "assistant" else "user"
            parts: list[dict[str, Any]] = [{"text": m["content"]}]
            for img in m.get("images") or []:
                parts.append(
                    {
                        "inlineData": {
                            "mimeType": img.get("mime", "image/png"),
                            "data": img.get("base64", ""),
                        }
                    }
                )
            contents.append({"role": role, "parts": parts})

        body: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"maxOutputTokens": req.max_tokens, "temperature": req.temperature},
        }
        if system_parts:
            body["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}

        model_id = req.model.removeprefix("models/")
        url = f"{self.base}/models/{model_id}:streamGenerateContent?alt=sse"
        timeout = httpx.Timeout(connect=10.0, read=timeout_s, write=15.0, pool=10.0)
        try:
            with self.guard.stream("POST", url, headers=self._headers(), json=body, timeout=timeout) as resp:
                _raise_for_bad_status(resp)
                for chunk in _iter_sse_json(resp, cancel_event):
                    if cancel_event.is_set():
                        return
                    for cand in chunk.get("candidates") or []:
                        parts_out = (cand.get("content") or {}).get("parts") or []
                        for p in parts_out:
                            if isinstance(p, dict) and p.get("text"):
                                yield StreamChunk(type="text", text=str(p["text"]))
                    meta = chunk.get("usageMetadata")
                    if isinstance(meta, dict):
                        in_tok = int(meta.get("promptTokenCount") or 0)
                        out_tok = int(meta.get("candidatesTokenCount") or 0)
                        if in_tok or out_tok:
                            yield StreamChunk(type="usage", input_tokens=in_tok, output_tokens=out_tok)
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(to_app_error(exc)) from exc


def create_adapter(cfg: ProviderConfig, api_key: str | None, guard: NetGuard) -> ProviderAdapter:
    """Instantiate the protocol-specific adapter for a configured provider."""
    if cfg.protocol == "anthropic":
        return AnthropicAdapter(cfg, api_key, guard)
    if cfg.protocol == "gemini":
        return GeminiAdapter(cfg, api_key, guard)
    return OpenAICompatibleAdapter(cfg, api_key, guard)
