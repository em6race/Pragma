"""Telegram bot transport, safe <=3200-char code-aware chunking, streaming edits, and phone remote."""

from __future__ import annotations

import io
import threading
import time
from typing import Any, Callable

import httpx
from PIL import Image

import capture
import config
from config import SettingsStore
from providers.presets import PRESETS
from session.controller import AnswerState, AppSnapshot, SessionController
from session.coordinator import QuestionEvent
from storage.db import PragmaDB

_RETRY_DELAYS = (0.0, 1.0, 2.0)


def chunk_telegram_message(text: str, max_len: int = 3200) -> list[str]:
    """Split text into <= max_len blocks preserving balanced markdown code fences."""
    cleaned = (text or "").strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_len:
        return [cleaned]

    lines = cleaned.splitlines(keepends=True)
    chunks: list[str] = []
    buf: list[str] = []
    cur_len = 0
    open_fence: str | None = None

    def flush() -> None:
        nonlocal buf, cur_len
        if not buf:
            return
        body = "".join(buf).rstrip()
        if open_fence is not None:
            body += "\n```"
        chunks.append(body)
        buf = [f"```{open_fence}\n"] if open_fence is not None else []
        cur_len = len(buf[0]) if buf else 0

    for line in lines:
        # Handle single overly long line cleanly
        while len(line) > max_len - 16:
            take = max_len - 16 - cur_len
            if take <= 0:
                flush()
                take = max_len - 16 - cur_len
            part = line[:take]
            buf.append(part)
            cur_len += len(part)
            line = line[take:]
            flush()

        reserve = 4 if open_fence is not None else 0
        if cur_len + len(line) + reserve > max_len and buf:
            flush()

        buf.append(line)
        cur_len += len(line)

        stripped = line.strip()
        if stripped.startswith("```"):
            if open_fence is None:
                open_fence = stripped[3:].strip()
            else:
                open_fence = None

    if buf:
        body = "".join(buf).rstrip()
        if open_fence is not None:
            body += "\n```"
        if body:
            chunks.append(body)
    return chunks


def _tg_post(
    method: str,
    *,
    token: str | None = None,
    retries: int = 3,
    timeout_s: float = 20.0,
    json_body: dict[str, Any] | None = None,
    data: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    tok = (token or config.BOT_TOKEN or "").strip()
    if not tok:
        return None
    url = f"https://api.telegram.org/bot{tok}/{method}"
    for attempt in range(retries):
        delay = _RETRY_DELAYS[attempt] if attempt < len(_RETRY_DELAYS) else 2.0
        if delay:
            time.sleep(delay)
        try:
            with httpx.Client(timeout=timeout_s) as client:
                resp = client.post(url, json=json_body, data=data)
                return resp.json()
        except Exception:
            continue
    return None


def delete_message(message_id: int, *, token: str | None = None, chat_id: str | None = None) -> None:
    cid = (chat_id or config.CHAT_ID or "").strip()
    if cid:
        _tg_post("deleteMessage", token=token, data={"chat_id": cid, "message_id": message_id})


def edit_message(
    message_id: int,
    text: str,
    *,
    token: str | None = None,
    chat_id: str | None = None,
    reply_markup: dict[str, Any] | None = None,
) -> bool:
    cid = (chat_id or config.CHAT_ID or "").strip()
    if not cid:
        return False
    payload: dict[str, Any] = {"chat_id": cid, "message_id": message_id, "text": text[:4090]}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup
    resp = _tg_post("editMessageText", token=token, json_body=payload)
    return bool(resp and resp.get("ok"))


def send_message(
    text: str,
    *,
    token: str | None = None,
    chat_id: str | None = None,
    reply_markup: dict[str, Any] | None = None,
    reply_to_message_id: int | None = None,
) -> int | None:
    cid = (chat_id or config.CHAT_ID or "").strip()
    if not cid:
        return None
    parts = chunk_telegram_message(text, max_len=3200) or [text[:3200]]
    last_id: int | None = None
    for idx, part in enumerate(parts):
        payload: dict[str, Any] = {"chat_id": cid, "text": part}
        if reply_to_message_id is not None and idx == 0:
            payload["reply_to_message_id"] = reply_to_message_id
        if reply_markup is not None and idx == len(parts) - 1:
            payload["reply_markup"] = reply_markup
        resp = _tg_post("sendMessage", token=token, json_body=payload)
        if resp and not resp.get("ok") and "reply_to_message_id" in payload:
            payload.pop("reply_to_message_id", None)
            resp = _tg_post("sendMessage", token=token, json_body=payload)
        if resp and resp.get("ok"):
            last_id = int(resp["result"]["message_id"])
    return last_id


def send_with_cancel_button(
    text: str,
    *,
    token: str | None = None,
    chat_id: str | None = None,
    reply_to_message_id: int | None = None,
) -> int | None:
    return send_message(
        text,
        token=token,
        chat_id=chat_id,
        reply_markup={"inline_keyboard": [[{"text": "⏹ Скасувати", "callback_data": "cancel_task"}]]},
        reply_to_message_id=reply_to_message_id,
    )


def download_file_bytes(token: str, file_id: str, timeout_s: float = 20.0) -> bytes | None:
    """Download a file attachment (photo/image document) from Telegram Bot API."""
    tok = (token or config.BOT_TOKEN or "").strip()
    if not tok or not file_id:
        return None
    try:
        with httpx.Client(timeout=timeout_s) as client:
            meta = client.get(f"https://api.telegram.org/bot{tok}/getFile", params={"file_id": file_id})
            if meta.status_code != 200:
                return None
            data = meta.json()
            file_path = str((data.get("result") or {}).get("file_path") or "").strip()
            if not file_path:
                return None
            dl = client.get(f"https://api.telegram.org/file/bot{tok}/{file_path}")
            if dl.status_code == 200:
                return dl.content
    except Exception:
        pass
    return None


def answer_callback(callback_query_id: str, text: str = "", *, token: str | None = None) -> None:
    _tg_post(
        "answerCallbackQuery",
        token=token,
        json_body={"callback_query_id": callback_query_id, "text": text},
    )


def send_reply_keyboard(text: str, *, token: str | None = None, chat_id: str | None = None) -> int | None:
    kb = {
        "keyboard": [
            [{"text": "⚡ Відповісти зараз"}, {"text": "👁 Голос+Екран"}],
            [{"text": "📸 Скрін"}, {"text": "📂 Профіль"}],
            [{"text": "🔄 Модель"}, {"text": "⏸ Пауза"}],
            [{"text": "ℹ️ Статус"}, {"text": "❌ Зупинити"}],
        ],
        "resize_keyboard": True,
    }
    return send_message(text, token=token, chat_id=chat_id, reply_markup=kb)


def get_updates(offset: int = 0, timeout: int = 20, *, token: str | None = None) -> dict[str, Any] | None:
    tok = (token or config.BOT_TOKEN or "").strip()
    if not tok:
        return None
    try:
        with httpx.Client(timeout=timeout + 5) as client:
            resp = client.get(
                f"https://api.telegram.org/bot{tok}/getUpdates",
                params={"offset": offset, "timeout": timeout},
            )
            if resp.status_code == 200:
                return resp.json()
    except Exception:
        pass
    return None


def autodetect_chat_id(token: str, timeout_s: int = 30) -> str | None:
    """Wait up to timeout_s for an incoming message (/start) to discover user's Chat ID."""
    init = get_updates(offset=-1, timeout=1, token=token)
    offset = 0
    if init and init.get("result"):
        offset = int(init["result"][-1]["update_id"]) + 1

    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        rem = max(1, min(10, int(deadline - time.monotonic())))
        data = get_updates(offset=offset, timeout=rem, token=token)
        if data and data.get("result"):
            for upd in data["result"]:
                offset = int(upd["update_id"]) + 1
                msg = upd.get("message") or upd.get("edited_message")
                if msg and msg.get("chat") and msg["chat"].get("id") is not None:
                    return str(msg["chat"]["id"])
        time.sleep(0.3)
    return None


class TelegramBridge:
    """Bridges SessionController live answers and remote phone commands with Telegram."""

    EDIT_INTERVAL_S = 0.9

    def __init__(
        self,
        *,
        store: SettingsStore,
        db: PragmaDB,
        controller: SessionController,
        on_snap_fast: Callable[[], None],
        on_stop_app: Callable[[], None],
    ) -> None:
        self.store = store
        self.db = db
        self.ctrl = controller
        self.on_snap_fast = on_snap_fast
        self.on_stop_app = on_stop_app

        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self._send_lock = threading.Lock()
        # Track active telegram message per (question_id, revision)
        self._msg_map: dict[tuple[str, int], int] = {}
        self._last_edit: dict[tuple[str, int], float] = {}
        self._last_sent_text: dict[tuple[str, int], str] = {}
        self._pending_deep: set[tuple[str, int]] = set()
        self._tg_origin_reply: dict[tuple[str, int], int | None] = {}
        self._finalized_msgs: set[tuple[str, int]] = set()

    def _creds(self, *, force_telegram: bool = False) -> tuple[str | None, str]:
        st = self.store.get()
        if not st.telegram.enabled:
            return None, ""
        tok = self.store.get_telegram_token()
        cid = (st.telegram.chat_id or "").strip()
        if st.output_mode == "overlay" and not force_telegram:
            return None, ""
        return tok, cid

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self.ctrl.set_telegram_callback(self.on_answer_update)
        self._thread = threading.Thread(target=self._poll_loop, name="TelegramBridge", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self.ctrl.set_telegram_callback(None)

    def _compose_compact_text(self, snap: AppSnapshot, q: QuestionEvent | None, ans: AnswerState) -> str:
        header = f"❓ {q.text}\n" if q else ""

        say_ans = snap.answers.get("say") or snap.answers.get("screen") or snap.answers.get("line_breakdown")
        pts_ans = snap.answers.get("points")
        blocks: list[str] = []
        if say_ans and say_ans.text:
            blocks.append(say_ans.text.strip())
        if pts_ans and pts_ans.text:
            blocks.append(pts_ans.text.strip())
        if not blocks and ans.text:
            blocks.append(ans.text.strip())

        if ans.error_message:
            if blocks:
                blocks.append(f"❗ {ans.error_message}")
            else:
                return f"{header}\n❗ {ans.error_message}"

        if not blocks and ans.status == "cancelled":
            return f"{header}\n⏹ Скасовано."

        body = "\n\n".join(blocks).strip() or "Думаю…"
        done_model = next(
            (a.model for a in (say_ans, pts_ans, ans) if a and a.status == "done" and a.model),
            "",
        )
        meta = f"\n\n[{done_model}]" if done_model else ""
        return f"{header}\n{body}{meta}".strip()

    def on_answer_update(self, ans: AnswerState, q: QuestionEvent | None) -> None:
        key = (ans.question_id, ans.revision)
        with self._lock:
            is_tg_origin = key in self._tg_origin_reply
            pending_deep = key in self._pending_deep
        tok, cid = self._creds(force_telegram=is_tg_origin or (ans.kind == "deep" and pending_deep))
        if not tok or not cid:
            return
        snap = self.ctrl.snapshot()

        if ans.kind == "deep":
            if ans.status == "done" and ans.text:
                with self._lock:
                    wanted = key in self._pending_deep
                    self._pending_deep.discard(key)
                    reply_mid = self._msg_map.get(key) or self._tg_origin_reply.get(key)
                if wanted:
                    send_message(
                        f"📖 Докладно:\n\n{ans.text}",
                        token=tok,
                        chat_id=cid,
                        reply_to_message_id=reply_mid,
                    )
            return

        text = self._compose_compact_text(snap, q, ans)
        now = time.monotonic()
        any_streaming = any(
            a.status == "streaming"
            for k, a in snap.answers.items()
            if k != "deep" and a.question_id == ans.question_id and a.revision == ans.revision
        )

        with self._send_lock:
            with self._lock:
                mid = self._msg_map.get(key)
                reply_to_id = self._tg_origin_reply.get(key)
                last_t = self._last_edit.get(key, 0.0)
                last_txt = self._last_sent_text.get(key, "")
                already_final = key in self._finalized_msgs

            if ans.status == "streaming" or any_streaming:
                if mid is None:
                    mid = send_with_cancel_button(
                        text[:3200],
                        token=tok,
                        chat_id=cid,
                        reply_to_message_id=reply_to_id,
                    )
                    if mid:
                        with self._lock:
                            self._msg_map[key] = mid
                            self._last_edit[key] = now
                            self._last_sent_text[key] = text
                    return
                if now - last_t >= self.EDIT_INTERVAL_S and text != last_txt:
                    edit_message(
                        mid,
                        text[:3200],
                        token=tok,
                        chat_id=cid,
                        reply_markup={"inline_keyboard": [[{"text": "⏹ Скасувати", "callback_data": "cancel_task"}]]},
                    )
                    with self._lock:
                        self._last_edit[key] = now
                        self._last_sent_text[key] = text
                return

            if ans.status in ("done", "error", "cancelled", "blocked"):
                if already_final and text == last_txt:
                    return
                has_done = any(
                    a.status == "done" and bool(a.text)
                    for k, a in snap.answers.items()
                    if k != "deep" and a.question_id == ans.question_id and a.revision == ans.revision
                )
                expand_kb = (
                    {
                        "inline_keyboard": [
                            [{"text": "📖 Докладно / Розбір рядків", "callback_data": f"expand:{ans.question_id}:{ans.revision}"}]
                        ]
                    }
                    if has_done
                    else None
                )
                parts = chunk_telegram_message(text, max_len=3200) or [text]
                if mid is not None and len(parts) == 1:
                    edit_message(mid, parts[0], token=tok, chat_id=cid, reply_markup=expand_kb)
                elif mid is not None:
                    edit_message(mid, parts[0], token=tok, chat_id=cid)
                    for extra in parts[1:-1]:
                        send_message(extra, token=tok, chat_id=cid)
                    send_message(parts[-1], token=tok, chat_id=cid, reply_markup=expand_kb)
                else:
                    send_message(
                        text,
                        token=tok,
                        chat_id=cid,
                        reply_markup=expand_kb,
                        reply_to_message_id=reply_to_id,
                    )
                with self._lock:
                    self._last_sent_text[key] = text
                    self._last_edit[key] = now
                    self._finalized_msgs.add(key)

    def _poll_loop(self) -> None:
        offset = 0
        greeted = False
        while not self._stop.is_set():
            st = self.store.get()
            tok = self.store.get_telegram_token()
            cid = (st.telegram.chat_id or "").strip()
            if not st.telegram.enabled or not tok or not cid:
                time.sleep(2.0)
                continue

            if not greeted:
                init = get_updates(offset=-1, timeout=2, token=tok)
                if init and init.get("result"):
                    offset = int(init["result"][-1]["update_id"]) + 1
                send_reply_keyboard(self._status_summary(), token=tok, chat_id=cid)
                greeted = True

            data = get_updates(offset=offset, timeout=15, token=tok)
            if not data or not data.get("result"):
                time.sleep(0.3)
                continue

            for upd in data["result"]:
                offset = int(upd["update_id"]) + 1
                cb = upd.get("callback_query")
                if cb:
                    cb_chat = str(((cb.get("message") or {}).get("chat") or {}).get("id", "") or "")
                    if not cb_chat or cb_chat == cid:
                        self._handle_callback(cb, tok, cid)
                    continue
                msg = upd.get("message")
                if msg and str(msg.get("chat", {}).get("id", "")) == cid:
                    self._handle_message(msg, tok, cid)

    def _handle_callback(self, cb: dict[str, Any], tok: str, cid: str) -> None:
        data = str(cb.get("data") or "")
        cb_id = str(cb.get("id") or "")
        cb_msg_id = (cb.get("message") or {}).get("message_id")
        if data == "cancel_task":
            self.ctrl.cancel_active()
            answer_callback(cb_id, "⏹ Скасовано", token=tok)
        elif data.startswith("expand:"):
            parts = data.split(":")
            if len(parts) >= 3:
                key = (parts[1], int(parts[2]))
                snap = self.ctrl.snapshot()
                deep = snap.answers.get("deep")
                if deep and deep.status == "done" and deep.text:
                    send_message(
                        f"📖 Докладно:\n\n{deep.text}",
                        token=tok,
                        chat_id=cid,
                        reply_to_message_id=cb_msg_id,
                    )
                else:
                    with self._lock:
                        self._pending_deep.add(key)
                    self.ctrl.expand_deep()
            answer_callback(cb_id, "Генерую докладніше...", token=tok)
        elif data.startswith("prof:"):
            pid = data[5:]
            self.store.patch(active_profile_id=pid)
            self.ctrl.apply_settings(self.store.get())
            prof = self.db.get_profile(pid)
            answer_callback(cb_id, f"Профіль: {prof['name'] if prof else pid}", token=tok)
            send_reply_keyboard(f"📂 Активний профіль: {prof['name'] if prof else pid}", token=tok, chat_id=cid)
        elif data.startswith("prov:"):
            pid = data[5:]
            cfg = self.store.get_provider(pid)
            if cfg:
                dm = (PRESETS[cfg.preset].default_models or ("",))[0]
                if dm:
                    self.store.patch(
                        roles={
                            "quick_answer": {"provider_id": pid, "model": dm},
                            "deep_answer": {"provider_id": pid, "model": dm},
                        }
                    )
                    self.ctrl.apply_settings(self.store.get())
            answer_callback(cb_id, "Модель змінено", token=tok)
            send_reply_keyboard(self._status_summary(), token=tok, chat_id=cid)

    def _compose_quoted_question(self, text: str, msg_dict: dict[str, Any]) -> str:
        reply = msg_dict.get("reply_to_message") or {}
        quote = str(reply.get("text") or reply.get("caption") or "").strip()
        if not quote:
            return text
        q_short = quote[:240] + ("…" if len(quote) > 240 else "")
        return f"{text}\n[Контекст попереднього повідомлення: {q_short}]"

    def _handle_photo_message(self, msg_dict: dict[str, Any], file_id: str, tok: str, cid: str) -> None:
        raw_msg_id = msg_dict.get("message_id")
        msg_id = int(raw_msg_id) if raw_msg_id is not None else None
        caption = str(msg_dict.get("caption") or "").strip()
        placeholder = "⏳ Завантажую й аналізую фото..."
        mid = send_with_cancel_button(placeholder, token=tok, chat_id=cid, reply_to_message_id=msg_id)

        raw_bytes = download_file_bytes(tok, file_id)
        if not raw_bytes:
            err_txt = "❗ Не вдалося завантажити фото з Telegram."
            if mid is not None:
                edit_message(mid, err_txt, token=tok, chat_id=cid)
            else:
                send_message(err_txt, token=tok, chat_id=cid, reply_to_message_id=msg_id)
            return

        try:
            with Image.open(io.BytesIO(raw_bytes)) as im:
                png_bytes = capture.prepare_image_for_llm(im.convert("RGB"))
        except Exception as exc:
            err_txt = f"❗ Не вдалося обробити зображення: {exc}"
            if mid is not None:
                edit_message(mid, err_txt, token=tok, chat_id=cid)
            else:
                send_message(err_txt, token=tok, chat_id=cid, reply_to_message_id=msg_id)
            return

        question_override = self._compose_quoted_question(caption, msg_dict) if caption else ""
        low = caption.lower()
        task = "line_breakdown" if any(k in low for k in ("рядок", "рядк", "строк", "порядково", "line")) else "explain"

        def _on_created(q: QuestionEvent) -> None:
            key = (q.question_id, q.revision)
            with self._lock:
                self._tg_origin_reply[key] = msg_id
                if mid is not None:
                    self._msg_map[key] = mid
                    self._last_sent_text[key] = placeholder

        self.ctrl.submit_screen_capture(
            png_bytes,
            task=task,
            question_override=question_override,
            on_created=_on_created,
        )

    def _handle_message(self, msg: dict[str, Any] | str, tok: str, cid: str) -> None:
        msg_dict = {"text": msg} if isinstance(msg, str) else msg
        photos = msg_dict.get("photo")
        doc = msg_dict.get("document") or {}
        if photos:
            fid = str(photos[-1].get("file_id") or "")
            if fid:
                self._handle_photo_message(msg_dict, fid, tok, cid)
                return
        elif str(doc.get("mime_type") or "").startswith("image/") and doc.get("file_id"):
            self._handle_photo_message(msg_dict, str(doc["file_id"]), tok, cid)
            return

        t = str(msg_dict.get("text") or "").strip()
        if not t:
            return
        raw_msg_id = msg_dict.get("message_id")
        msg_id = int(raw_msg_id) if raw_msg_id is not None else None

        if t == "⚡ Відповісти зараз":
            self.ctrl.answer_now(with_screen=False)
        elif t == "👁 Голос+Екран":
            self.ctrl.answer_now(with_screen=True)
        elif t in ("📸 Скрін", "📸 Зробити скрін"):
            self.on_snap_fast()
        elif t == "📂 Профіль":
            profs = self.db.list_profiles()
            if not profs:
                send_message("Немає створених профілів захисту.", token=tok, chat_id=cid, reply_to_message_id=msg_id)
            else:
                kb = {"inline_keyboard": [[{"text": p["name"], "callback_data": f"prof:{p['id']}"}] for p in profs]}
                send_message("Виберіть профіль захисту:", token=tok, chat_id=cid, reply_markup=kb, reply_to_message_id=msg_id)
        elif t in ("🔄 Модель", "🔄 Змінити модель"):
            provs = self.store.providers()
            if not provs:
                send_message("Провайдери не налаштовані.", token=tok, chat_id=cid, reply_to_message_id=msg_id)
            else:
                kb = {"inline_keyboard": [[{"text": p.label, "callback_data": f"prov:{p.id}"}] for p in provs]}
                send_message("Переключити провайдера:", token=tok, chat_id=cid, reply_markup=kb, reply_to_message_id=msg_id)
        elif t == "⏸ Пауза":
            self.ctrl.toggle_pause()
            st_snap = self.ctrl.snapshot()
            send_reply_keyboard("⏸ Пауза" if st_snap.paused else "🎙 Слухаю ментора", token=tok, chat_id=cid)
        elif t in ("ℹ️ Статус", "/start", "/menu", "/help"):
            send_reply_keyboard(self._status_summary(), token=tok, chat_id=cid)
        elif t in ("❌ Зупинити", "❌ Зупинити бот"):
            send_message("🛑 Pragma зупиняється...", token=tok, chat_id=cid)
            self.on_stop_app()
        else:
            question_text = self._compose_quoted_question(t, msg_dict)
            placeholder = f"❓ {t}\n\n⏳ Думаю…"
            mid = send_with_cancel_button(
                placeholder,
                token=tok,
                chat_id=cid,
                reply_to_message_id=msg_id,
            )

            def _on_created(q: QuestionEvent) -> None:
                key = (q.question_id, q.revision)
                with self._lock:
                    self._tg_origin_reply[key] = msg_id
                    if mid is not None:
                        self._msg_map[key] = mid
                        self._last_sent_text[key] = placeholder

            self.ctrl.ask_typed(question_text, on_created=_on_created)

    def _status_summary(self) -> str:
        st = self.store.get()
        snap = self.ctrl.snapshot()
        qa = st.roles.get("quick_answer")
        model_lbl = f"{qa.model}" if qa else "не налаштовано"
        return (
            f"🤖 Pragma v2 — онлайн-захист\n"
            f"📂 Профіль: {snap.profile_name or 'не вибрано'}\n"
            f"🧠 Модель: {model_lbl}\n"
            f"🎙 Звук: {snap.audio_status}\n"
            f"📤 Вивід: {st.output_mode.upper()}\n"
            f"💬 Напишіть будь-яке питання або надішліть фото сюди — відповім прямо в чат."
        )
