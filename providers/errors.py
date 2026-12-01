"""Typed provider errors and HTTP-status classification."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import httpx

ErrorCode = Literal[
    "auth",
    "quota",
    "rate_limit",
    "server",
    "timeout",
    "network",
    "offline_blocked",
    "budget_blocked",
    "bad_request",
    "not_found",
    "cancelled",
    "unsupported",
    "unknown",
]


@dataclass
class AppError:
    code: ErrorCode
    message: str
    detail: str | None = None
    status: int | None = None
    retry_after_ms: int | None = None


class ProviderError(Exception):
    """Structured exception raised by providers and NetGuard."""

    def __init__(self, app_error: AppError) -> None:
        super().__init__(app_error.message)
        self.app_error = app_error


def app_error(
    code: ErrorCode,
    detail: str | None = None,
    status: int | None = None,
    retry_after_ms: int | None = None,
) -> AppError:
    messages: dict[ErrorCode, str] = {
        "auth": "Перевірте API-ключ",
        "quota": "Закінчився баланс або ліміт квоти",
        "rate_limit": "Забагато запитів (rate limit)",
        "server": "Помилка сервера провайдера",
        "timeout": "Модель не відповіла вчасно",
        "network": "Мережа або сервер недоступні",
        "offline_blocked": "Заблоковано офлайн-режимом",
        "budget_blocked": "Досягнуто ліміту витрат",
        "bad_request": "Некоректний запит до моделі",
        "not_found": "Модель або провайдер не знайдені",
        "cancelled": "Скасовано",
        "unsupported": "Непідтримувана операція",
        "unknown": "Невідома помилка провайдера",
    }
    return AppError(code=code, message=messages.get(code, "Помилка"), detail=detail, status=status, retry_after_ms=retry_after_ms)


def parse_retry_after_ms(header_val: str | None) -> int | None:
    if not header_val:
        return None
    try:
        secs = float(header_val.strip())
        if secs > 0:
            return min(5000, int(secs * 1000))
    except ValueError:
        pass
    return None


def from_http_status(status: int, body_text: str = "", retry_after_header: str | None = None) -> AppError:
    low = body_text.lower()
    snippet = body_text.strip()[:240] or None
    retry_ms = parse_retry_after_ms(retry_after_header)
    if status in (401, 403):
        return app_error("auth", detail=snippet, status=status)
    if status == 402 or "insufficient_quota" in low or "credit" in low or "balance" in low:
        return app_error("quota", detail=snippet, status=status)
    if status == 429:
        return app_error("rate_limit", detail=snippet, status=status, retry_after_ms=retry_ms)
    if status == 404:
        return app_error("not_found", detail=snippet, status=status)
    if status == 400:
        return app_error("bad_request", detail=snippet, status=status)
    if status >= 500:
        return app_error("server", detail=snippet, status=status, retry_after_ms=retry_ms)
    return app_error("unknown", detail=snippet, status=status)


def to_app_error(exc: Exception) -> AppError:
    if isinstance(exc, ProviderError):
        return exc.app_error
    if isinstance(exc, httpx.TimeoutException):
        return app_error("timeout", detail=str(exc)[:200])
    if isinstance(exc, httpx.RequestError):
        return app_error("network", detail=str(exc)[:200])
    return app_error("unknown", detail=str(exc)[:200])


def is_retryable(err: AppError) -> bool:
    return err.code in ("rate_limit", "server", "timeout", "network")
