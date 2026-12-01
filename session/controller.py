"""Central defense session controller connecting audio, ASR, KB retrieval, LLM streaming, UI, and Telegram."""

from __future__ import annotations

import base64
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Literal

import capture
from asr.assets import AsrAssets
from asr.manager import AsrManager, TranscriptEvent
from audio.loopback import WasapiLoopbackCapture
from budget.budget import BudgetManager
from config import ModelRole, Settings, SettingsStore
from context.importers import extract_vocabulary, import_doc_file, import_project_dir
from context.prompt import AnswerKind, PromptInput, ScreenTask, build_prompt
from context.retrieval import Bm25Index, retrieve_context
from net.guard import NetGuard
from providers.adapters import ChatRequest
from providers.errors import ProviderError, to_app_error
from providers.registry import ProviderRegistry, ResolvedTarget
from providers.runner import run_stream
from screen.ocr import extract_text_local, ocr_available
from session.coordinator import Candidate, QuestionCoordinator, QuestionEvent, Utterance
from storage.db import PragmaDB
from storage.redact import redact


@dataclass
class AnswerState:
    session_id: str
    question_id: str
    revision: int
    answer_id: str
    kind: AnswerKind
    provider: str
    model: str
    text: str
    status: Literal["streaming", "done", "cancelled", "error", "stale", "blocked"]
    first_token_ms: int | None = None
    latency_ms: int | None = None
    cost_usd: float | None = None
    error_message: str | None = None


@dataclass
class AppSnapshot:
    active: bool = False
    paused: bool = False
    listening: bool = False
    session_id: str | None = None
    profile_id: str | None = None
    profile_name: str = ""
    conv_state: str = "idle"
    audio_level: float = 0.0
    audio_status: str = "вимк."
    asr_status: str = "не запущено"
    protection_ok: bool = False
    protection_label: str = ""
    notice: str | None = None
    budget_blocked: str | None = None
    session_cost_usd: float = 0.0
    partial_text: str = ""
    transcript: list[dict[str, Any]] = field(default_factory=list)
    active_question: QuestionEvent | None = None
    candidates: list[Candidate] = field(default_factory=list)
    waiting: Candidate | None = None
    recent_questions: list[QuestionEvent] = field(default_factory=list)
    answers: dict[str, AnswerState] = field(default_factory=dict)


class SessionController:
    """Coordinates live defense sessions across desktop overlay and Telegram bot."""

    READING_HOLD_MS = 18000

    def __init__(
        self,
        *,
        settings_store: SettingsStore,
        db: PragmaDB,
        registry: ProviderRegistry,
        guard: NetGuard,
        budget: BudgetManager,
        asr_assets: AsrAssets,
        vad_model_path: Path,
        protection_check: Callable[[], bool] | None = None,
    ) -> None:
        self.store = settings_store
        self.db = db
        self.registry = registry
        self.guard = guard
        self.budget = budget
        self.asr_assets = asr_assets
        self._protection_check = protection_check or (lambda: False)

        self._lock = threading.RLock()
        self._listeners: list[Callable[[AppSnapshot], None]] = []
        self._tg_stream_cb: Callable[[AnswerState, QuestionEvent | None], None] | None = None

        self._snap = AppSnapshot()
        self._coord: QuestionCoordinator | None = None
        self._bm25: Bm25Index | None = None
        self._chunks: list[dict[str, Any]] = []
        self._vocab: list[str] = []
        self._recent_tx: list[dict[str, Any]] = []
        self._inflight: dict[str, tuple[threading.Event, str, int]] = {}
        self._answered_at_ms = 0

        self.loopback = WasapiLoopbackCapture(
            device_id=self.store.get().audio.device_id,
            on_frame=self._on_audio_frame,
            on_level=self._on_audio_level,
            on_status=self._on_audio_status,
        )
        self.asr = AsrManager(
            assets=asr_assets,
            vad_model_path=vad_model_path,
            guard=guard,
            on_transcript=self._on_transcript,
            on_status=self._on_asr_status,
        )
        self.apply_settings(self.store.get())

    def subscribe(self, cb: Callable[[AppSnapshot], None]) -> None:
        with self._lock:
            self._listeners.append(cb)

    def set_telegram_callback(self, cb: Callable[[AnswerState, QuestionEvent | None], None] | None) -> None:
        with self._lock:
            self._tg_stream_cb = cb

    def snapshot(self) -> AppSnapshot:
        with self._lock:
            return AppSnapshot(
                active=self._snap.active,
                paused=self._snap.paused,
                listening=self._snap.listening,
                session_id=self._snap.session_id,
                profile_id=self._snap.profile_id,
                profile_name=self._snap.profile_name,
                conv_state=self._snap.conv_state,
                audio_level=self._snap.audio_level,
                audio_status=self._snap.audio_status,
                asr_status=self._snap.asr_status,
                protection_ok=self._snap.protection_ok,
                protection_label=self._snap.protection_label,
                notice=self._snap.notice,
                budget_blocked=self._snap.budget_blocked,
                session_cost_usd=self._snap.session_cost_usd,
                partial_text=self._snap.partial_text,
                transcript=list(self._recent_tx[-40:]),
                active_question=self._snap.active_question,
                candidates=list(self._snap.candidates),
                waiting=self._snap.waiting,
                recent_questions=list(self._snap.recent_questions),
                answers=dict(self._snap.answers),
            )

    def _emit(self) -> None:
        snap = self.snapshot()
        with self._lock:
            listeners = list(self._listeners)
        for cb in listeners:
            try:
                cb(snap)
            except Exception:
                pass

    def apply_settings(self, st: Settings) -> None:
        self.guard.set_offline(st.offline_mode)
        self.loopback.set_device(st.audio.device_id)
        self.asr.configure(
            backend=st.audio.asr_backend,
            model=st.audio.asr_model,
            language=st.audio.asr_lang,
            vad_threshold=st.audio.vad_threshold,
            end_pause_ms=st.audio.end_pause_ms,
            vocabulary=self._vocab,
        )
        prot_supported = self._protection_check()
        with self._lock:
            self._snap.protection_ok = bool(st.overlay.protect_capture and prot_supported)
            if not st.overlay.protect_capture:
                self._snap.protection_label = "Захист екрана вимкнено в налаштуваннях"
            elif prot_supported:
                self._snap.protection_label = "WDA_EXCLUDEFROMCAPTURE активний (не всі програми поважають прапорець)"
            else:
                self._snap.protection_label = "Не підтримується цією версією ОС (потрібен Win10 2004+)"
        self._load_active_profile(st.active_profile_id)
        self._emit()

    def _load_active_profile(self, profile_id: str | None) -> None:
        prof = self.db.get_profile(profile_id) if profile_id else None
        if not prof:
            profiles = self.db.list_profiles()
            prof = profiles[0] if profiles else None
        if not prof:
            with self._lock:
                self._snap.profile_id = None
                self._snap.profile_name = ""
                self._chunks = []
                self._bm25 = None
                self._vocab = []
            return
        chunks = self.db.list_profile_chunks(prof["id"])
        with self._lock:
            self._snap.profile_id = prof["id"]
            self._snap.profile_name = prof["name"]
            self._chunks = chunks
            self._bm25 = Bm25Index(chunks) if chunks else None
            self._vocab = list(prof.get("vocabulary") or [])
        self.asr.set_vocabulary(self._vocab)

    def reindex_profile(self, profile_id: str) -> tuple[int, int]:
        """Re-scan project_dir + keep/re-import lecture documents for a profile."""
        prof = self.db.get_profile(profile_id)
        if not prof:
            return 0, 0
        docs_meta: list[dict[str, Any]] = []
        chunk_rows: list[dict[str, Any]] = []
        imported_docs = []

        if prof.get("project_dir"):
            pdir = Path(prof["project_dir"])
            if pdir.is_dir():
                imported_docs.extend(import_project_dir(pdir))

        for doc in imported_docs:
            docs_meta.append(
                {
                    "id": doc.id,
                    "name": doc.name,
                    "path": doc.path,
                    "kind": doc.kind,
                    "mtime": doc.mtime,
                }
            )
            for ch in doc.chunks:
                chunk_rows.append(
                    {
                        "id": ch.id,
                        "document_id": doc.id,
                        "ord": ch.ord,
                        "section": ch.section,
                        "file_path": ch.file_path,
                        "line_start": ch.line_start,
                        "line_end": ch.line_end,
                        "kind": ch.kind,
                        "text": ch.text,
                    }
                )

        self.db.replace_profile_knowledge(profile_id, docs_meta, chunk_rows, kinds=("code",))
        all_chunks = self.db.list_profile_chunks(profile_id)
        vocab = extract_vocabulary(imported_docs, limit=140)
        self.db.update_profile(profile_id, vocabulary=vocab)
        if self._snap.profile_id == profile_id:
            self._load_active_profile(profile_id)
        return len(docs_meta), len(all_chunks)

    def add_lecture_files(self, profile_id: str, paths: list[Path]) -> int:
        added = 0
        for p in paths:
            try:
                doc = import_doc_file(p, kind="lecture")
                self.db.add_document_with_chunks(
                    profile_id,
                    {"id": doc.id, "name": doc.name, "path": doc.path, "kind": doc.kind, "mtime": doc.mtime},
                    [
                        {
                            "id": ch.id,
                            "document_id": doc.id,
                            "ord": ch.ord,
                            "section": ch.section,
                            "file_path": ch.file_path,
                            "line_start": ch.line_start,
                            "line_end": ch.line_end,
                            "kind": ch.kind,
                            "text": ch.text,
                        }
                        for ch in doc.chunks
                    ],
                )
                added += 1
            except Exception as exc:
                self.set_notice(f"Помилка імпорту {p.name}: {exc}")
        if self._snap.profile_id == profile_id:
            self._load_active_profile(profile_id)
        return added

    def start_session(self, *, with_audio: bool = True) -> None:
        st = self.store.get()
        self.apply_settings(st)
        self.budget.reset_session()
        sid = self.db.create_session(self._snap.profile_id)
        with self._lock:
            self._coord = QuestionCoordinator(sid)
            self._recent_tx.clear()
            self._snap.active = True
            self._snap.paused = False
            self._snap.session_id = sid
            self._snap.conv_state = "listening" if with_audio else "idle"
            self._snap.notice = None
            self._snap.budget_blocked = None
            self._snap.partial_text = ""
            self._snap.answers.clear()
            self._snap.active_question = None
            self._snap.candidates = []
            self._snap.waiting = None
            self._snap.recent_questions = []

        self.registry.warmup_local("quick_answer")
        if with_audio:
            self.asr.start()
            self.loopback.start()
            with self._lock:
                self._snap.listening = True
        self._emit()

    def stop_session(self) -> None:
        self._cancel_all_inflight()
        self.loopback.stop()
        self.asr.stop()
        with self._lock:
            sid = self._snap.session_id
            self._snap.active = False
            self._snap.paused = False
            self._snap.listening = False
            self._snap.conv_state = "stopped"
            self._snap.audio_level = 0.0
            self._snap.partial_text = ""
        if sid:
            self.db.end_session(sid, "ended")
        self._emit()

    def toggle_pause(self) -> None:
        with self._lock:
            if not self._snap.active:
                self.start_session(with_audio=True)
                return
            paused = not self._snap.paused
            self._snap.paused = paused
            self._snap.listening = not paused
            self._snap.conv_state = "paused" if paused else "listening"
        if paused:
            self.loopback.pause()
        else:
            self.loopback.resume()
        self._emit()

    def panic(self) -> None:
        """Immediately halt audio capture, abort inflight LLM calls, and clear overlay."""
        self._cancel_all_inflight()
        self.loopback.stop()
        self.asr.stop()
        with self._lock:
            if self._coord:
                self._coord.clear()
            sid = self._snap.session_id
            self._snap.active = False
            self._snap.paused = False
            self._snap.listening = False
            self._snap.conv_state = "stopped"
            self._snap.partial_text = ""
            self._snap.active_question = None
            self._snap.answers.clear()
            self._snap.candidates = []
            self._snap.waiting = None
            self._snap.notice = None
        if sid:
            self.db.end_session(sid, "interrupted")
        self._emit()

    def set_notice(self, text: str | None) -> None:
        with self._lock:
            self._snap.notice = text
        self._emit()

    def _on_audio_frame(self, frame: Any) -> None:
        self.asr.push_frame(frame)

    def _on_audio_level(self, rms: float) -> None:
        with self._lock:
            self._snap.audio_level = rms
        self._emit()

    def _on_audio_status(self, state: str, label: str) -> None:
        with self._lock:
            self._snap.audio_status = label if state == "ok" else f"⚠ {label}"
        self._emit()

    def _on_asr_status(self, state: str, label: str) -> None:
        with self._lock:
            self._snap.asr_status = label if state == "ok" else f"⚠ {label}"
        self._emit()

    def _is_reading_now(self) -> bool:
        now_ms = int(time.monotonic() * 1000)
        with self._lock:
            if any(a.status == "streaming" for a in self._snap.answers.values()):
                return True
            return self._answered_at_ms > 0 and (now_ms - self._answered_at_ms) < self.READING_HOLD_MS

    def _on_transcript(self, ev: TranscriptEvent) -> None:
        with self._lock:
            if not self._snap.active or not self._coord:
                return
            if not ev.is_final:
                self._snap.partial_text = ev.text
                if self._snap.conv_state == "listening":
                    self._snap.conv_state = "partial_transcript"
                self._emit()
                return

            self._snap.partial_text = ""
            seg = {
                "id": str(uuid.uuid4()),
                "source": ev.source,
                "start_ms": ev.start_ms,
                "end_ms": ev.end_ms,
                "text": ev.text,
                "lang": ev.lang,
            }
            self._recent_tx.append(seg)
            if len(self._recent_tx) > 80:
                self._recent_tx.pop(0)
            if self._snap.session_id and self.store.get().history_enabled:
                self.db.insert_transcript_segment(
                    self._snap.session_id,
                    seg["id"],
                    ev.source,
                    ev.start_ms,
                    ev.end_ms,
                    ev.text,
                    ev.lang,
                )

            hold = self._is_reading_now()
            dec = self._coord.on_utterance(Utterance(ev.source, ev.text, ev.start_ms, ev.end_ms), hold=hold)
            self._handle_decision(dec, via="auto")

    def _handle_decision(
        self,
        dec: Any,
        via: Literal["auto", "manual"],
        force_screen: bool = False,
        on_created: Callable[[QuestionEvent], None] | None = None,
    ) -> QuestionEvent | None:
        st = self.store.get()
        handled_q: QuestionEvent | None = None
        with self._lock:
            if not self._coord:
                return None
            if dec.type in ("new", "revise") and dec.question:
                q = dec.question
                handled_q = q
                self._apply_active_question(q)
                if on_created is not None:
                    on_created(q)
                if via != "auto" or st.auto_answer:
                    kinds: list[AnswerKind] = ["line_breakdown"] if q.kind == "coding_task" else ["say", "points"]
                    attach_scr = (
                        force_screen
                        or q.kind == "screen_reference"
                        or (st.screen_aware_defense and via != "auto" and q.trigger != "typed")
                    )
                    self._launch_generation(q, kinds, attach_screen=attach_scr)
                else:
                    self._snap.conv_state = "question_confirmed"
            elif dec.type == "reanswer" and dec.question:
                q = dec.question
                handled_q = q
                if on_created is not None:
                    on_created(q)
                kinds = ["line_breakdown"] if q.kind == "coding_task" else ["say", "points"]
                attach_scr = force_screen or q.kind == "screen_reference" or (st.screen_aware_defense and q.trigger != "typed")
                self._launch_generation(q, kinds, attach_screen=attach_scr)
            elif dec.type == "expand" and dec.question:
                handled_q = dec.question
                if on_created is not None:
                    on_created(dec.question)
                self._launch_generation(dec.question, ["deep"], attach_screen=force_screen)
            elif dec.type == "candidate" and dec.candidate:
                if not dec.candidate.held:
                    self._snap.conv_state = "question_candidate"
            elif dec.type == "ignore" and via != "auto":
                if dec.reason == "nothing_to_answer":
                    self._snap.notice = "Поки не почуто питання — спробуйте Голос+Екран або введіть текстом"

            self._sync_coord_snapshot()
        self._emit()
        return handled_q

    def _apply_active_question(self, q: QuestionEvent) -> None:
        self._cancel_other_questions(q.question_id, q.revision)
        self._snap.answers.clear()
        self._snap.active_question = q
        self._snap.conv_state = "generating"
        if self.store.get().history_enabled:
            self.db.upsert_question(
                {
                    "question_id": q.question_id,
                    "revision": q.revision,
                    "session_id": q.session_id,
                    "source": q.source,
                    "text": q.text,
                    "kind": q.kind,
                    "status": q.status,
                    "trigger": q.trigger,
                    "start_ms": q.start_ms,
                    "end_ms": q.end_ms,
                    "supersedes": q.supersedes,
                }
            )

    def _sync_coord_snapshot(self) -> None:
        if not self._coord:
            return
        self._snap.active_question = self._coord.active
        self._snap.candidates = self._coord.candidates
        self._snap.waiting = self._coord.waiting
        aq_id = self._coord.active.question_id if self._coord.active else None
        self._snap.recent_questions = [q for q in self._coord.questions if q.question_id != aq_id][-6:][::-1]

    def answer_now(self, *, with_screen: bool = False) -> None:
        self.asr.flush_active()
        with self._lock:
            if not self._snap.active or not self._coord:
                self.start_session(with_audio=False)
            assert self._coord is not None
            dec = self._coord.manual(trigger="voice_screen" if with_screen else "hotkey")
            self._handle_decision(dec, via="manual", force_screen=with_screen)

    def ask_typed(
        self,
        text: str,
        *,
        with_screen: bool = False,
        on_created: Callable[[QuestionEvent], None] | None = None,
    ) -> QuestionEvent | None:
        if not text.strip():
            return None
        with self._lock:
            if not self._snap.active or not self._coord:
                self.start_session(with_audio=False)
            assert self._coord is not None
            dec = self._coord.manual(trigger="typed", typed=text.strip())
            return self._handle_decision(dec, via="manual", force_screen=with_screen, on_created=on_created)

    def confirm_candidate(self, question_id: str) -> None:
        with self._lock:
            if not self._coord:
                return
            dec = self._coord.confirm_candidate(question_id, "manual")
            self._handle_decision(dec, via="manual")

    def dismiss_candidate(self, question_id: str) -> None:
        with self._lock:
            if not self._coord:
                return
            self._coord.dismiss_candidate(question_id)
            self._sync_coord_snapshot()
        self._emit()

    def expand_deep(self) -> None:
        with self._lock:
            q = self._snap.active_question
            if not q:
                return
            if "deep" in self._snap.answers and self._snap.answers["deep"].status == "done":
                return
            self._launch_generation(q, ["deep"], attach_screen=False)
        self._emit()

    def submit_screen_capture(
        self,
        png_bytes: bytes,
        task: ScreenTask = "explain",
        question_override: str = "",
        on_created: Callable[[QuestionEvent], None] | None = None,
    ) -> QuestionEvent | None:
        """Process a region or full-monitor screenshot via Vision (or local OCR fallback)."""
        with self._lock:
            if not self._snap.active or not self._coord:
                self.start_session(with_audio=False)
            assert self._coord is not None
            labels = {
                "explain": "[Екран] Поясни простими словами",
                "line_breakdown": "[Екран] Розбір рядок за рядком",
                "theory": "[Екран] Теорія з лекцій",
                "review": "[Екран] Розбір та покращення коду",
            }
            q_text = question_override.strip() or labels.get(task, "[Екран]")
            dec = self._coord.manual(trigger="manual", typed=q_text)
            if dec.type != "new" or not dec.question:
                return None
            q = dec.question
            self._apply_active_question(q)
            if on_created is not None:
                on_created(q)
            self._sync_coord_snapshot()
        self._emit()

        self._launch_generation(
            q,
            ["screen"],
            pre_captured_png=png_bytes,
            screen_task=task,
        )
        return q

    def approve_budget_override(self) -> None:
        self.budget.approve_override(extra_usd=2.0)
        with self._lock:
            self._snap.budget_blocked = None
        self._emit()

    def cancel_active(self) -> None:
        self._cancel_all_inflight()
        with self._lock:
            for k, ans in list(self._snap.answers.items()):
                if ans.status == "streaming":
                    ans.status = "cancelled"
            self._snap.conv_state = "answer_ready" if self._snap.active_question else "listening"
        self._emit()

    def _cancel_all_inflight(self) -> None:
        with self._lock:
            for ev, _, _ in self._inflight.values():
                ev.set()
            self._inflight.clear()

    def _cancel_other_questions(self, qid: str, rev: int) -> None:
        with self._lock:
            for aid, (ev, iq, ir) in list(self._inflight.items()):
                if iq != qid or ir != rev:
                    ev.set()
                    self._inflight.pop(aid, None)

    def _prepare_screen_payload(self, st: Settings, png_bytes: bytes | None) -> tuple[dict[str, str] | None, str | None]:
        raw_png = png_bytes
        if raw_png is None:
            try:
                img, _ = capture.capture_monitor_image(st.demo_monitor_index)
                raw_png = capture.prepare_image_for_llm(img)
            except Exception as exc:
                self.set_notice(f"Не вдалося захопити екран: {exc}")
                return None, None

        vision_target = self.registry.resolve("vision", st) or self.registry.resolve("quick_answer", st)
        vision_known_bad = False
        if vision_target:
            vision_known_bad = self.registry.vision_ok.get(f"{vision_target.cfg.id}/{vision_target.model}") is False

        if not st.ocr_only and vision_target and not vision_known_bad:
            b64 = base64.b64encode(raw_png).decode("ascii")
            return {"mime": "image/png", "base64": b64}, None

        if ocr_available():
            ocr_txt = extract_text_local(raw_png)
            if ocr_txt:
                self.set_notice("Використано локальний OCR (модель без Vision або OCR-режим)")
                return None, ocr_txt
        b64 = base64.b64encode(raw_png).decode("ascii")
        return {"mime": "image/png", "base64": b64}, None

    def _launch_generation(
        self,
        q: QuestionEvent,
        kinds: list[AnswerKind],
        *,
        attach_screen: bool = False,
        pre_captured_png: bytes | None = None,
        screen_task: ScreenTask = "explain",
    ) -> None:
        st = self.store.get()
        prof = self.db.get_profile(self._snap.profile_id) if self._snap.profile_id else None
        answer_lang = (prof.get("answer_lang") if prof else None) or st.answer_lang
        bilingual = bool(prof.get("bilingual_ua", st.bilingual_ua_hint)) if prof else st.bilingual_ua_hint
        prof_name = prof.get("name", "") if prof else ""
        prof_notes = prof.get("notes", "") if prof else ""

        screen_image: dict[str, str] | None = None
        screen_ocr: str | None = None
        if attach_screen or pre_captured_png is not None:
            screen_image, screen_ocr = self._prepare_screen_payload(st, pre_captured_png)

        with self._lock:
            bm25 = self._bm25
            all_chunks = list(self._chunks)
            tx_snapshot = list(self._recent_tx[-12:])
            earlier = [hq.text for hq in (self._coord.questions if self._coord else []) if hq.question_id != q.question_id][-4:]

        code_hits, doc_hits = retrieve_context(bm25, all_chunks, q.text) if bm25 else ([], [])

        for kind in kinds:
            role: ModelRole = (
                "vision"
                if (screen_image is not None and self.registry.resolve("vision", st))
                else ("deep_answer" if kind in ("deep", "line_breakdown") and self.registry.resolve("deep_answer", st) else "quick_answer")
            )
            target = self.registry.resolve(role, st) or self.registry.resolve("quick_answer", st)
            if not target:
                err_ans = AnswerState(
                    session_id=q.session_id,
                    question_id=q.question_id,
                    revision=q.revision,
                    answer_id=str(uuid.uuid4()),
                    kind=kind,
                    provider="",
                    model="",
                    text="",
                    status="error",
                    error_message="Не налаштовано жодного AI-провайдера (Налаштування → Провайдери й токени)",
                )
                with self._lock:
                    self._snap.answers[kind] = err_ans
                    self._snap.conv_state = "error"
                self._emit()
                self._notify_telegram(kind, err_ans.answer_id, q)
                continue

            bchk = self.budget.check_before_request(st.budget, is_local=target.is_local)
            if not bchk.allowed:
                blocked_ans = AnswerState(
                    session_id=q.session_id,
                    question_id=q.question_id,
                    revision=q.revision,
                    answer_id=str(uuid.uuid4()),
                    kind=kind,
                    provider=target.cfg.id,
                    model=target.model,
                    text="",
                    status="blocked",
                    error_message=bchk.reason,
                )
                with self._lock:
                    self._snap.budget_blocked = bchk.reason
                    self._snap.answers[kind] = blocked_ans
                    self._snap.conv_state = "error"
                self._emit()
                self._notify_telegram(kind, blocked_ans.answer_id, q)
                continue

            prompt = build_prompt(
                PromptInput(
                    question=q.text,
                    kind=kind,
                    answer_lang=answer_lang,  # type: ignore[arg-type]
                    bilingual_ua_hint=bilingual,
                    profile_name=prof_name,
                    profile_notes=prof_notes,
                    code_chunks=code_hits,
                    doc_chunks=doc_hits,
                    transcript=tx_snapshot,
                    earlier_questions=earlier,
                    screen_ocr=screen_ocr,
                    screen_image=screen_image,
                    screen_task=screen_task,
                )
            )
            answer_id = str(uuid.uuid4())
            cancel_ev = threading.Event()
            with self._lock:
                self._inflight[answer_id] = (cancel_ev, q.question_id, q.revision)
                self._snap.answers[kind] = AnswerState(
                    session_id=q.session_id,
                    question_id=q.question_id,
                    revision=q.revision,
                    answer_id=answer_id,
                    kind=kind,
                    provider=target.cfg.id,
                    model=target.model,
                    text="",
                    status="streaming",
                )
            self._emit()

            threading.Thread(
                target=self._run_answer_worker,
                args=(q, kind, answer_id, target, prompt, cancel_ev, st),
                name=f"LLM-{kind}",
                daemon=True,
            ).start()

    def _run_answer_worker(
        self,
        q: QuestionEvent,
        kind: AnswerKind,
        answer_id: str,
        target: ResolvedTarget,
        prompt: Any,
        cancel_ev: threading.Event,
        st: Settings,
    ) -> None:
        current_target = target
        fell_back = False
        last_emit = 0.0

        while True:
            req = ChatRequest(
                model=current_target.model,
                messages=prompt.messages,
                max_tokens=prompt.max_tokens,
                temperature=prompt.temperature,
            )
            acc: list[str] = []

            def on_first(ms: int) -> None:
                with self._lock:
                    ans = self._snap.answers.get(kind)
                    if ans and ans.answer_id == answer_id:
                        ans.first_token_ms = ms
                self._emit()

            def on_text(delta: str) -> None:
                nonlocal last_emit
                acc.append(delta)
                now = time.monotonic()
                with self._lock:
                    ans = self._snap.answers.get(kind)
                    if ans and ans.answer_id == answer_id:
                        ans.text = "".join(acc)
                if now - last_emit >= 0.08:
                    last_emit = now
                    self._emit()
                    self._notify_telegram(kind, answer_id, q)

            try:
                timeout_ms = 90000 if current_target.is_local else max(current_target.cfg.timeout_ms, 20000)
                res = run_stream(
                    current_target.adapter,
                    req,
                    cancel_ev,
                    on_text=on_text,
                    on_first_token=on_first,
                    timeout_ms=timeout_ms,
                    idle_ms=max(timeout_ms, 25000),
                )
                cost = self.budget.record_cost(
                    q.session_id,
                    current_target.cfg.id,
                    current_target.model,
                    res.input_tokens,
                    res.output_tokens,
                    current_target.is_local,
                    st.budget,
                )
                with self._lock:
                    self._inflight.pop(answer_id, None)
                    is_active = bool(self._coord and self._coord.is_current(q.question_id, q.revision))
                    ans = self._snap.answers.get(kind)
                    if ans and ans.answer_id == answer_id:
                        ans.text = res.text
                        ans.provider = current_target.cfg.id
                        ans.model = current_target.model
                        ans.first_token_ms = res.first_token_ms
                        ans.latency_ms = res.latency_ms
                        ans.cost_usd = cost
                        ans.status = "done" if is_active else "stale"
                    if is_active and kind in ("say", "screen", "line_breakdown"):
                        self._answered_at_ms = int(time.monotonic() * 1000)
                        if self._coord:
                            self._coord.mark_answered(q.question_id, q.revision)
                    self._snap.session_cost_usd = self.budget.session_usd
                    if not any(a.status == "streaming" for a in self._snap.answers.values()):
                        self._snap.conv_state = "answer_ready"

                if st.history_enabled:
                    self.db.upsert_answer(
                        {
                            "answer_id": answer_id,
                            "session_id": q.session_id,
                            "question_id": q.question_id,
                            "revision": q.revision,
                            "kind": kind,
                            "provider": current_target.cfg.id,
                            "model": current_target.model,
                            "preset": prompt.preset,
                            "text": res.text,
                            "status": "done",
                            "first_token_ms": res.first_token_ms,
                            "latency_ms": res.latency_ms,
                            "input_tokens": res.input_tokens,
                            "output_tokens": res.output_tokens,
                            "cost_usd": cost,
                        }
                    )
                self._emit()
                self._notify_telegram(kind, answer_id, q)
                return
            except Exception as exc:
                err = to_app_error(exc)
                if err.code == "cancelled" or cancel_ev.is_set():
                    with self._lock:
                        self._inflight.pop(answer_id, None)
                        ans = self._snap.answers.get(kind)
                        if ans and ans.answer_id == answer_id:
                            ans.status = "cancelled"
                    self._emit()
                    self._notify_telegram(kind, answer_id, q)
                    return

                if not fell_back and not acc and err.code in ("timeout", "server", "rate_limit", "network", "quota"):
                    fb = self.registry.fallback(
                        "deep_answer" if kind == "deep" else "quick_answer",
                        current_target.cfg.id,
                        st,
                    )
                    if fb:
                        fell_back = True
                        self.set_notice(f"⚠ {current_target.cfg.label} помилка — переключено на {fb.cfg.label}")
                        current_target = fb
                        with self._lock:
                            ans = self._snap.answers.get(kind)
                            if ans and ans.answer_id == answer_id:
                                ans.provider = fb.cfg.id
                                ans.model = fb.model
                        continue

                with self._lock:
                    self._inflight.pop(answer_id, None)
                    ans = self._snap.answers.get(kind)
                    if ans and ans.answer_id == answer_id:
                        ans.status = "error"
                        ans.error_message = redact(f"{err.message}: {err.detail}" if err.detail else err.message)
                    if not any(a.status == "streaming" for a in self._snap.answers.values()):
                        self._snap.conv_state = "error"
                self._emit()
                self._notify_telegram(kind, answer_id, q)
                return

    def _notify_telegram(self, kind: AnswerKind, answer_id: str, q: QuestionEvent) -> None:
        with self._lock:
            cb = self._tg_stream_cb
            ans = self._snap.answers.get(kind)
        if cb and ans and ans.answer_id == answer_id:
            try:
                cb(ans, q)
            except Exception:
                pass
