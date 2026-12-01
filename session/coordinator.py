"""Question versioning, continuation merging, deduplication, and WaitingCard hold queue."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, replace
from typing import Callable, Literal

from .detector import UtteranceKind, classify, is_expand_request, similarity, starts_question

Source = Literal["user", "remote"]
Trigger = Literal["auto", "manual", "hotkey", "typed", "voice_screen"]


@dataclass
class Utterance:
    source: Source
    text: str
    start_ms: int
    end_ms: int


@dataclass
class QuestionEvent:
    session_id: str
    question_id: str
    revision: int
    source: Source
    text: str
    start_ms: int
    end_ms: int
    kind: UtteranceKind
    status: Literal["candidate", "confirmed", "superseded", "answered", "dismissed"]
    supersedes: str | None
    trigger: Trigger


@dataclass
class Candidate:
    question_id: str
    text: str
    kind: UtteranceKind
    reason: str
    held: bool = False


@dataclass
class Decision:
    type: Literal["ignore", "candidate", "new", "revise", "duplicate", "reanswer", "expand"]
    reason: str = ""
    candidate: Candidate | None = None
    question: QuestionEvent | None = None
    superseded: QuestionEvent | None = None
    duplicate_of: str | None = None
    tail: bool = False


class QuestionCoordinator:
    """Manages active question revisions and prevents overwriting answers while reading."""

    MAX_PENDING = 3

    def __init__(
        self,
        session_id: str,
        *,
        dup_window_ms: int = 20000,
        dup_threshold: float = 0.85,
        continuation_gap_ms: int = 3500,
        follow_up_window_ms: int = 30000,
        max_chars: int = 1000,
        max_span_ms: int = 60000,
        new_id: Callable[[], str] | None = None,
    ) -> None:
        self.session_id = session_id
        self.dup_window_ms = dup_window_ms
        self.dup_threshold = dup_threshold
        self.continuation_gap_ms = continuation_gap_ms
        self.follow_up_window_ms = follow_up_window_ms
        self.max_chars = max_chars
        self.max_span_ms = max_span_ms
        self._new_id = new_id or (lambda: str(uuid.uuid4()))

        self._active: QuestionEvent | None = None
        self._history: list[QuestionEvent] = []
        self._pending: list[tuple[Candidate, Utterance]] = []
        self._recent: list[tuple[Utterance, bool]] = []  # (utterance, consumed)

    @property
    def active(self) -> QuestionEvent | None:
        return self._active

    @property
    def candidates(self) -> list[Candidate]:
        return [c for c, _ in self._pending]

    @property
    def questions(self) -> list[QuestionEvent]:
        return list(self._history)

    @property
    def waiting(self) -> Candidate | None:
        q = self._queue()
        return q[0][0] if q else None

    def is_current(self, question_id: str, revision: int) -> bool:
        return self._active is not None and self._active.question_id == question_id and self._active.revision == revision

    def _queue(self) -> list[tuple[Candidate, Utterance]]:
        floor = self._active.end_ms if self._active else -1
        return [(c, u) for c, u in self._pending if c.held and u.end_ms > floor]

    def _fits(self, text: str, start_ms: int, end_ms: int) -> bool:
        return len(text) <= self.max_chars and (end_ms - start_ms) <= self.max_span_ms

    def _follows(self, gap_ms: int) -> bool:
        return -300 <= gap_ms <= self.continuation_gap_ms

    def on_utterance(self, u: Utterance, hold: bool = False) -> Decision:
        text = (u.text or "").strip()
        if not text:
            return Decision(type="ignore", reason="empty")

        self._recent = [(ru, cons) for ru, cons in self._recent if u.end_ms - ru.end_ms < 60000]
        if u.source == "user":
            if self._active and is_expand_request(text):
                return Decision(type="expand", question=self._active)
            self._recent.append((replace(u, text=text), True))
            return Decision(type="ignore", reason="own_speech")

        tracked = replace(u, text=text)
        self._recent.append((tracked, False))

        cls = classify(text)
        if cls.kind == "small_talk":
            self._mark_consumed(tracked)
            return Decision(type="ignore", reason="small_talk")

        dup_of = next(
            (q for q in self._history if u.end_ms - q.end_ms < self.dup_window_ms and similarity(q.text, text) >= self.dup_threshold),
            None,
        )

        # Check continuation of waiting candidate
        waiting = next((item for item in reversed(self._pending) if item[0].held and item[1].source == u.source), None)
        if waiting:
            wc, wu = waiting
            gap = u.start_ms - wu.end_ms
            if similarity(wc.text, text) >= self.dup_threshold and u.end_ms - wu.end_ms < self.dup_window_ms:
                self._mark_consumed(tracked)
                return Decision(type="duplicate", duplicate_of=wc.question_id)
            more = self._follows(gap) and cls.kind != "unknown"
            full = f"{wc.text} {'' if more else '→ '}{text}"
            if (more or (cls.kind == "follow_up" and cls.confidence == "high" and gap <= self.follow_up_window_ms)) and self._fits(
                full, wu.start_ms, u.end_ms
            ):
                self._mark_consumed(tracked)
                return self._propose(full, replace(tracked, text=full, start_ms=wu.start_ms), _merge_kind(wc.kind, cls.kind), True, wc)

        a = self._active
        if a and a.source == u.source:
            if similarity(a.text, text) >= self.dup_threshold and u.end_ms - a.end_ms < self.dup_window_ms:
                self._mark_consumed(tracked)
                return Decision(type="duplicate", duplicate_of=a.question_id)
            gap = u.start_ms - a.end_ms
            open_q = (not hold) and (a.status != "answered")
            is_distinct_new = a.text.rstrip().endswith("?") and starts_question(text)
            full = f"{a.text} {text}"
            if open_q and not is_distinct_new and self._follows(gap) and cls.kind != "unknown" and self._fits(full, a.start_ms, u.end_ms):
                self._mark_consumed(tracked)
                return self._revise(a, full, u.end_ms, _merge_kind(a.kind, cls.kind))
            if cls.kind == "follow_up" and cls.confidence == "high" and gap <= self.follow_up_window_ms:
                follow_full = f"{a.text} → {text}"
                if not open_q:
                    return self._ask(follow_full, replace(tracked, text=follow_full), a.kind, tracked, hold)
                self._mark_consumed(tracked)
                return self._revise(a, follow_full, u.end_ms, a.kind)

        if dup_of:
            self._mark_consumed(tracked)
            return Decision(type="duplicate", duplicate_of=dup_of.question_id)

        askable = cls.kind in ("question", "coding_task", "screen_reference", "follow_up")
        if askable and cls.confidence == "high":
            return self._ask(text, tracked, cls.kind, tracked, hold)
        if askable:
            return self._propose(text, tracked, cls.kind, False)
        return Decision(type="ignore", reason=cls.kind)

    def manual(self, trigger: Trigger = "manual", typed: str | None = None) -> Decision:
        """Force answer on typed text, held candidate, recent unconsumed speech, or reanswer active."""
        if typed and typed.strip():
            t = typed.strip()
            now_ms = max(self._active.end_ms if self._active else 0, self._recent[-1][0].end_ms if self._recent else 0)
            return self._open(t, Utterance("user", t, now_ms, now_ms), classify(t).kind, "typed")

        floor = self._active.end_ms if self._active else -1
        fresh = [ru for ru, cons in self._recent if not cons and ru.end_ms > floor]
        held_pair = self._queue()[-1] if self._queue() else None
        last_pair = held_pair or (self._pending[-1] if self._pending else None)

        if last_pair and last_pair[1].end_ms > floor and last_pair[1].end_ms >= (fresh[-1].end_ms if fresh else 0):
            return self.confirm_candidate(last_pair[0].question_id, trigger)

        if fresh:
            last_end = fresh[-1].end_ms
            span = [r for r in fresh if last_end - r.start_ms <= 15000][-2:]
            for r in span:
                self._mark_consumed(r)
            text = " ".join(r.text for r in span)
            kind = classify(text).kind
            if kind == "statement":
                kind = "question"
            return self._open(text, Utterance(span[-1].source, text, span[0].start_ms, last_end), kind, trigger)

        if self._active:
            return Decision(type="reanswer", question=self._active)
        return Decision(type="ignore", reason="nothing_to_answer")

    def confirm_candidate(self, question_id: str, trigger: Trigger = "manual") -> Decision:
        idx = next((i for i, (c, _) in enumerate(self._pending) if c.question_id == question_id), None)
        if idx is None:
            return Decision(type="ignore", reason="no_candidate")
        cand, utt = self._pending.pop(idx)
        self._mark_consumed(utt)
        return self._open(cand.text, utt, cand.kind, trigger, question_id=cand.question_id)

    def dismiss_candidate(self, question_id: str) -> None:
        for i, (cand, utt) in enumerate(self._pending):
            if cand.question_id == question_id:
                if cand.held:
                    self._mark_consumed(utt)
                self._pending.pop(i)
                return

    def mark_answered(self, question_id: str, revision: int) -> None:
        if self.is_current(question_id, revision) and self._active:
            self._active = replace(self._active, status="answered")

    def clear(self) -> None:
        self._active = None
        self._pending.clear()

    def _mark_consumed(self, u: Utterance) -> None:
        for i, (ru, _) in enumerate(self._recent):
            if ru.start_ms == u.start_ms and ru.source == u.source:
                self._recent[i] = (ru, True)
                break

    def _ask(self, text: str, u: Utterance, kind: UtteranceKind, tracked: Utterance, hold: bool) -> Decision:
        if hold:
            return self._propose(text, u, kind, True)
        self._mark_consumed(tracked)
        return self._open(text, u, kind, "auto")

    def _propose(
        self,
        text: str,
        u: Utterance,
        kind: UtteranceKind,
        held: bool,
        prev: Candidate | None = None,
    ) -> Decision:
        reason = "читаєте поточну відповідь" if held else "можливе питання"
        cand = Candidate(
            question_id=prev.question_id if prev else self._new_id(),
            text=text,
            kind=kind,
            reason=reason,
            held=held,
        )
        others = [(c, utt) for c, utt in self._pending if c is not prev]
        while len(others) >= self.MAX_PENDING:
            drop_idx = next((i for i, (c, _) in enumerate(others) if not c.held), 0)
            others.pop(drop_idx)
        self._pending = [*others, (cand, u)]
        return Decision(type="candidate", candidate=cand)

    def _open(
        self,
        text: str,
        u: Utterance,
        kind: UtteranceKind,
        trigger: Trigger,
        question_id: str | None = None,
    ) -> Decision:
        prev = self._active
        q = QuestionEvent(
            session_id=self.session_id,
            question_id=question_id or self._new_id(),
            revision=1,
            source=u.source,
            text=text,
            start_ms=u.start_ms,
            end_ms=u.end_ms,
            kind=kind,
            status="confirmed",
            supersedes=prev.question_id if prev else None,
            trigger=trigger,
        )
        if prev:
            self._history = [
                replace(h, status="superseded") if h.question_id == prev.question_id else h
                for h in self._history
            ]
        self._history.append(q)
        if len(self._history) > 200:
            self._history.pop(0)
        self._active = q
        self._pending = [(c, utt) for c, utt in self._pending if utt.end_ms > u.end_ms and similarity(c.text, text) < self.dup_threshold]
        return Decision(type="new", question=q, superseded=prev)

    def _revise(self, a: QuestionEvent, text: str, end_ms: int, kind: UtteranceKind) -> Decision:
        q = replace(a, text=text, end_ms=end_ms, kind=kind, revision=a.revision + 1, status="confirmed")
        self._history = [q if h.question_id == a.question_id else h for h in self._history]
        self._active = q
        return Decision(type="revise", question=q)


def _merge_kind(a: UtteranceKind, b: UtteranceKind) -> UtteranceKind:
    if "coding_task" in (a, b):
        return "coding_task"
    if "screen_reference" in (a, b):
        return "screen_reference"
    return a
