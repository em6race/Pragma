"""Thread-safe secret registry and log/diagnostic redaction."""

import re
import threading

_LOCK = threading.Lock()
_SECRETS: dict[str, int] = {}

_PATTERNS = (
    re.compile(r"sk-[A-Za-z0-9_-]{12,}"),
    re.compile(r"AIza[A-Za-z0-9_-]{20,}"),
    re.compile(r"(Bearer\s+)[A-Za-z0-9._-]{12,}", re.IGNORECASE),
    re.compile(r"\b\d{8,12}:[A-Za-z0-9_-]{30,}\b"),
)


def register_secret(value: str) -> None:
    """Register a secret value so future redaction strips it from logs."""
    v = (value or "").strip()
    if len(v) < 6:
        return
    with _LOCK:
        _SECRETS[v] = _SECRETS.get(v, 0) + 1


def unregister_secret(value: str) -> None:
    """Decrement reference count for a secret value and remove when zero."""
    v = (value or "").strip()
    if not v:
        return
    with _LOCK:
        count = _SECRETS.get(v, 0)
        if count <= 1:
            _SECRETS.pop(v, None)
        else:
            _SECRETS[v] = count - 1


def redact(text: str) -> str:
    """Scrub all registered secrets and common API/Telegram token patterns."""
    if not text:
        return text
    with _LOCK:
        known = sorted(_SECRETS.keys(), key=len, reverse=True)
    out = text
    for secret in known:
        if secret in out:
            out = out.replace(secret, "[REDACTED]")
    out = _PATTERNS[0].sub("[REDACTED]", out)
    out = _PATTERNS[1].sub("[REDACTED]", out)
    out = _PATTERNS[2].sub(r"\1[REDACTED]", out)
    out = _PATTERNS[3].sub("[REDACTED]", out)
    return out
