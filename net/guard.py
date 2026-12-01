"""Single outbound HTTP choke point enforcing offline mode and redirect hop validation."""

from __future__ import annotations

import ipaddress
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any, Callable, Iterator
from urllib.parse import urljoin, urlparse

import httpx

_ALLOWED_SCHEMES = {"http", "https"}


def is_loopback_url(raw: str) -> bool:
    """Return True if URL targets localhost, 127.0.0.0/8, or ::1."""
    try:
        parsed = urlparse(raw)
        host = (parsed.hostname or "").strip("[]").lower()
        if not host:
            return False
        if host == "localhost":
            return True
        ip = ipaddress.ip_address(host)
        return ip.is_loopback
    except Exception:
        return False


@dataclass
class UrlCheck:
    ok: bool
    warning: str | None = None
    error: str | None = None


def check_endpoint(raw: str) -> UrlCheck:
    """Validate protocol, absence of embedded credentials, and warn on remote plaintext HTTP."""
    try:
        u = urlparse(raw)
        if not u.scheme or not u.netloc:
            return UrlCheck(ok=False, error="Некоректна URL-адреса")
    except Exception:
        return UrlCheck(ok=False, error="Некоректна URL-адреса")

    if u.scheme.lower() not in _ALLOWED_SCHEMES:
        return UrlCheck(ok=False, error=f"Схема {u.scheme} заборонена")
    if u.username or u.password:
        return UrlCheck(ok=False, error="Логін і пароль в URL заборонені — використовуйте поле ключа")
    if u.scheme.lower() == "http" and not is_loopback_url(raw):
        return UrlCheck(ok=True, warning="Незахищений HTTP поза localhost: ключ і дані передаються відкритим текстом")
    return UrlCheck(ok=True)


class NetGuard:
    """Validates and proxies outbound HTTP calls with strict offline loopback enforcement."""

    def __init__(self, transport: httpx.BaseTransport | None = None) -> None:
        self._offline = False
        self._lock = threading.Lock()
        self._listeners: list[Callable[[str, str], None]] = []
        self._transport = transport

    def set_offline(self, enabled: bool) -> None:
        with self._lock:
            self._offline = bool(enabled)

    def is_offline(self) -> bool:
        with self._lock:
            return self._offline

    def on_blocked(self, listener: Callable[[str, str], None]) -> None:
        with self._lock:
            self._listeners.append(listener)

    def assert_allowed(self, url: str) -> None:
        chk = check_endpoint(url)
        if not chk.ok:
            self._block(url, chk.error or "bad_url", "bad_request")
        if self.is_offline() and not is_loopback_url(url):
            self._block(url, "offline", "offline_blocked")

    def _new_client(self, timeout: float | httpx.Timeout | None = 30.0) -> httpx.Client:
        return httpx.Client(
            timeout=timeout,
            follow_redirects=False,
            trust_env=True,
            transport=self._transport,
        )

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json: Any = None,
        data: Any = None,
        files: Any = None,
        params: dict[str, Any] | None = None,
        timeout: float | httpx.Timeout = 30.0,
        max_hops: int = 5,
    ) -> httpx.Response:
        """Perform a synchronous request validating every redirect hop against NetGuard."""
        current = url
        cur_method = method.upper()
        cur_json, cur_data, cur_files = json, data, files

        with self._new_client(timeout=timeout) as client:
            for hop in range(max_hops):
                self.assert_allowed(current)
                resp = client.request(
                    cur_method,
                    current,
                    headers=headers,
                    json=cur_json,
                    data=cur_data,
                    files=cur_files,
                    params=params if hop == 0 else None,
                )
                loc = resp.headers.get("location") if 300 <= resp.status_code < 400 else None
                if not loc:
                    return resp
                current = urljoin(current, loc)
                self.assert_allowed(current)
                if resp.status_code == 303 or (resp.status_code in (301, 302) and cur_method == "POST"):
                    cur_method = "GET"
                    cur_json = cur_data = cur_files = None
        self._block(current, "too_many_redirects", "network")

    @contextmanager
    def stream(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json: Any = None,
        timeout: float | httpx.Timeout = 30.0,
        max_hops: int = 5,
    ) -> Iterator[httpx.Response]:
        """Context-managed streaming request validating every redirect hop before yielding body."""
        current = url
        cur_method = method.upper()
        cur_json = json

        with self._new_client(timeout=timeout) as client:
            for _ in range(max_hops):
                self.assert_allowed(current)
                ctx = client.stream(cur_method, current, headers=headers, json=cur_json)
                resp = ctx.__enter__()
                loc = resp.headers.get("location") if 300 <= resp.status_code < 400 else None
                if loc:
                    ctx.__exit__(None, None, None)
                    current = urljoin(current, loc)
                    self.assert_allowed(current)
                    if resp.status_code == 303 or (resp.status_code in (301, 302) and cur_method == "POST"):
                        cur_method = "GET"
                        cur_json = None
                    continue
                try:
                    yield resp
                finally:
                    ctx.__exit__(None, None, None)
                return
        self._block(current, "too_many_redirects", "network")

    def _block(self, url: str, reason: str, code: str) -> None:
        from providers.errors import AppError, ProviderError

        safe_url = url.split("?")[0]
        with self._lock:
            listeners = list(self._listeners)
        for listener in listeners:
            try:
                listener(safe_url, reason)
            except Exception:
                pass
        msg = "Заблоковано офлайн-режимом" if code == "offline_blocked" else "Адреса заборонена політикою програми"
        raise ProviderError(AppError(code=code, message=msg, detail=safe_url))  # type: ignore[arg-type]
