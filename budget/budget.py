"""Budget tracking, RPM throttling, and unknown-pricing honesty."""

from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import dataclass

from config import BudgetLimits
from storage.db import PragmaDB


@dataclass
class BudgetCheck:
    allowed: bool
    reason: str = ""
    session_usd: float = 0.0
    day_usd: float = 0.0
    price_known: bool = True


class BudgetManager:
    """Tracks token cost and enforces per-session, per-day, and RPM limits."""

    def __init__(self, db: PragmaDB | None = None) -> None:
        self._db = db
        self._lock = threading.Lock()
        self._session_usd = 0.0
        self._override_until_usd: float | None = None
        self._request_times: deque[float] = deque()

    def reset_session(self) -> None:
        with self._lock:
            self._session_usd = 0.0
            self._override_until_usd = None

    def approve_override(self, extra_usd: float = 1.0) -> None:
        with self._lock:
            self._override_until_usd = self._session_usd + extra_usd

    def estimate_cost(
        self,
        provider_id: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
        is_local: bool,
        limits: BudgetLimits,
    ) -> float | None:
        if is_local:
            return 0.0
        key = f"{provider_id}/{model}"
        price = limits.pricing.get(key) or limits.pricing.get(model)
        if price is None:
            return None
        return round((input_tokens / 1_000_000.0) * price.input_per_mtok + (output_tokens / 1_000_000.0) * price.output_per_mtok, 6)

    def check_before_request(self, limits: BudgetLimits, is_local: bool = False) -> BudgetCheck:
        now = time.monotonic()
        with self._lock:
            while self._request_times and now - self._request_times[0] > 60.0:
                self._request_times.popleft()
            if limits.requests_per_minute > 0 and len(self._request_times) >= limits.requests_per_minute:
                return BudgetCheck(
                    allowed=False,
                    reason=f"Перевищено ліміт запитів ({limits.requests_per_minute}/хв)",
                    session_usd=self._session_usd,
                )
            day_usd = self._db.today_usage_usd() if self._db else self._session_usd
            if not is_local:
                if self._override_until_usd is None or self._session_usd >= self._override_until_usd:
                    if limits.per_session_usd is not None and self._session_usd >= limits.per_session_usd:
                        return BudgetCheck(
                            allowed=False,
                            reason=f"Досягнуто ліміту сесії (${limits.per_session_usd:.2f})",
                            session_usd=self._session_usd,
                            day_usd=day_usd,
                        )
                    if limits.per_day_usd is not None and day_usd >= limits.per_day_usd:
                        return BudgetCheck(
                            allowed=False,
                            reason=f"Досягнуто денного ліміту (${limits.per_day_usd:.2f})",
                            session_usd=self._session_usd,
                            day_usd=day_usd,
                        )
            self._request_times.append(now)
            return BudgetCheck(allowed=True, session_usd=self._session_usd, day_usd=day_usd)

    def record_cost(
        self,
        session_id: str,
        provider_id: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
        is_local: bool,
        limits: BudgetLimits,
    ) -> float | None:
        cost = self.estimate_cost(provider_id, model, input_tokens, output_tokens, is_local, limits)
        with self._lock:
            if cost is not None:
                self._session_usd += cost
        if self._db and session_id:
            self._db.record_usage(session_id, provider_id, model, input_tokens, output_tokens, cost)
        return cost

    @property
    def session_usd(self) -> float:
        with self._lock:
            return self._session_usd
