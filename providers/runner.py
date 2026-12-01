"""Streaming execution runner with ThinkFilter, bounded pre-first-token retry, and cancel."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from typing import Callable

from providers.adapters import ChatRequest, ProviderAdapter
from providers.errors import AppError, ProviderError, app_error, is_retryable, to_app_error


@dataclass
class RunResult:
    text: str
    first_token_ms: int | None
    latency_ms: int
    input_tokens: int
    output_tokens: int
    exact_usage: bool


def _tail_prefix(text: str, tag: str) -> str:
    limit = min(len(tag) - 1, len(text))
    for n in range(limit, 0, -1):
        if tag.startswith(text[-n:]):
            return text[-n:]
    return ""


class ThinkFilter:
    """Strips inline `<think>...</think>` reasoning blocks across streaming chunks."""

    def __init__(self) -> None:
        self._in_think = False
        self._pending = ""

    def push(self, chunk: str) -> str:
        s = self._pending + chunk
        self._pending = ""
        out: list[str] = []
        while s:
            if self._in_think:
                end = s.find("</think>")
                if end < 0:
                    self._pending = _tail_prefix(s, "</think>")
                    break
                s = s[end + 8 :].lstrip()
                self._in_think = False
            else:
                start = s.find("<think>")
                if start < 0:
                    keep = _tail_prefix(s, "<think>")
                    out.append(s[: len(s) - len(keep)])
                    self._pending = keep
                    break
                out.append(s[:start])
                s = s[start + 7 :]
                self._in_think = True
        return "".join(out)

    def flush(self) -> str:
        if self._in_think:
            self._pending = ""
            return ""
        rem = self._pending
        self._pending = ""
        return rem


def estimate_tokens(req: ChatRequest) -> int:
    total_chars = sum(len(str(m.get("content", ""))) for m in req.messages)
    return max(1, (total_chars + 3) // 4)


def run_stream(
    adapter: ProviderAdapter,
    req: ChatRequest,
    cancel_event: threading.Event,
    on_text: Callable[[str], None] | None = None,
    on_first_token: Callable[[int], None] | None = None,
    *,
    timeout_ms: int = 15000,
    idle_ms: int = 25000,
    retries: int = 2,
    base_delay_s: float = 0.6,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> RunResult:
    """Stream one chat request, retrying retryable failures ONLY before the first visible token."""
    started = time.monotonic()
    last_err: AppError | None = None
    timeout_s = max(timeout_ms, idle_ms) / 1000.0

    for attempt in range(retries + 1):
        if cancel_event.is_set():
            raise ProviderError(app_error("cancelled"))

        text_parts: list[str] = []
        first_token_ms: int | None = None
        exact_usage = False
        in_tok = 0
        out_tok = 0
        filt = ThinkFilter()
        deadline = time.monotonic() + (timeout_ms / 1000.0)

        try:
            for chunk in adapter.stream(req, cancel_event, timeout_s=timeout_s):
                if cancel_event.is_set():
                    raise ProviderError(app_error("cancelled"))
                now = time.monotonic()
                if now > deadline:
                    raise ProviderError(
                        app_error(
                            "timeout",
                            detail=f"Немає відповіді за {timeout_ms} мс" if first_token_ms is None else f"Стрім завис на {idle_ms} мс",
                        )
                    )
                if chunk.type == "usage":
                    in_tok = chunk.input_tokens
                    out_tok = chunk.output_tokens
                    exact_usage = True
                    continue

                visible = filt.push(chunk.text)
                if not visible:
                    continue

                if first_token_ms is None:
                    first_token_ms = int((now - started) * 1000)
                    if on_first_token:
                        on_first_token(first_token_ms)
                deadline = now + (idle_ms / 1000.0)
                text_parts.append(visible)
                if on_text:
                    on_text(visible)

            tail = filt.flush()
            if tail:
                if first_token_ms is None:
                    first_token_ms = int((time.monotonic() - started) * 1000)
                    if on_first_token:
                        on_first_token(first_token_ms)
                text_parts.append(tail)
                if on_text:
                    on_text(tail)

            if cancel_event.is_set():
                raise ProviderError(app_error("cancelled"))

            full_text = "".join(text_parts)
            return RunResult(
                text=full_text,
                first_token_ms=first_token_ms,
                latency_ms=int((time.monotonic() - started) * 1000),
                input_tokens=in_tok if exact_usage else estimate_tokens(req),
                output_tokens=out_tok if exact_usage else max(1, (len(full_text) + 3) // 4),
                exact_usage=exact_usage,
            )
        except Exception as exc:
            if cancel_event.is_set():
                raise ProviderError(app_error("cancelled")) from exc
            err = to_app_error(exc)
            if first_token_ms is not None:
                raise ProviderError(
                    AppError(
                        code=err.code,
                        message=err.message,
                        detail=f"Обірвано після початку відповіді: {err.detail or ''}".strip(),
                        status=err.status,
                    )
                ) from exc
            last_err = err
            if not is_retryable(err) or attempt >= retries:
                raise ProviderError(err) from exc
            delay_s = min(5.0, (err.retry_after_ms / 1000.0) if err.retry_after_ms else base_delay_s * (2**attempt))
            sleep_fn(delay_s)

    raise ProviderError(last_err or app_error("unknown"))
