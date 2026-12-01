"""SQLite WAL storage for defense profiles, knowledge chunks, sessions, and usage."""

import json
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator


SCHEMA_VERSION = 1

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    project_dir TEXT NOT NULL DEFAULT '',
    answer_lang TEXT NOT NULL DEFAULT 'sk',
    bilingual_ua INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    vocabulary_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_documents (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    path TEXT NOT NULL,
    kind TEXT NOT NULL,
    mtime REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    ord INTEGER NOT NULL,
    section TEXT NOT NULL DEFAULT '',
    file_path TEXT NOT NULL DEFAULT '',
    line_start INTEGER NOT NULL DEFAULT 0,
    line_end INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    FOREIGN KEY (document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS transcript_segments (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    source TEXT NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    text TEXT NOT NULL,
    lang TEXT,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    session_id TEXT NOT NULL,
    source TEXT NOT NULL,
    text TEXT NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    trigger TEXT NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    supersedes TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (id, revision),
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS answers (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    kind TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    preset TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    status TEXT NOT NULL,
    first_token_ms INTEGER,
    latency_ms INTEGER,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS usage_events (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    at INTEGER NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL
);

CREATE INDEX IF NOT EXISTS idx_docs_profile ON knowledge_documents(profile_id);
CREATE INDEX IF NOT EXISTS idx_chunks_profile ON knowledge_chunks(profile_id);
CREATE INDEX IF NOT EXISTS idx_chunks_lines ON knowledge_chunks(profile_id, kind, line_start, line_end);
CREATE INDEX IF NOT EXISTS idx_seg_session ON transcript_segments(session_id, start_ms);
CREATE INDEX IF NOT EXISTS idx_q_session ON questions(session_id);
CREATE INDEX IF NOT EXISTS idx_a_session ON answers(session_id);
CREATE INDEX IF NOT EXISTS idx_usage_at ON usage_events(at);
"""


def _now_ms() -> int:
    return int(time.time() * 1000)


class PragmaDB:
    """Thread-safe SQLite WAL repository for Pragma state and history."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA foreign_keys=ON;")
            self._conn.executescript(_SCHEMA_SQL)
            cur = self._conn.execute("SELECT version FROM schema_version LIMIT 1").fetchone()
            if cur is None:
                self._conn.execute("INSERT INTO schema_version(version) VALUES (?)", (SCHEMA_VERSION,))
            self._conn.commit()

    @contextmanager
    def _tx(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            try:
                yield self._conn
                self._conn.commit()
            except Exception:
                self._conn.rollback()
                raise

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # ------------------------------------------------------------------
    # Defense Profiles
    # ------------------------------------------------------------------
    def create_profile(
        self,
        name: str,
        project_dir: str = "",
        answer_lang: str = "sk",
        bilingual_ua: bool = True,
        notes: str = "",
        profile_id: str | None = None,
    ) -> dict[str, Any]:
        pid = profile_id or str(uuid.uuid4())
        now = _now_ms()
        with self._tx() as c:
            c.execute(
                """
                INSERT INTO profiles(id, name, project_dir, answer_lang, bilingual_ua, notes, vocabulary_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?)
                """,
                (pid, name.strip(), project_dir.strip(), answer_lang, int(bilingual_ua), notes, now, now),
            )
        return self.get_profile(pid)  # type: ignore[return-value]

    def update_profile(self, profile_id: str, **fields: Any) -> dict[str, Any] | None:
        allowed = {"name", "project_dir", "answer_lang", "bilingual_ua", "notes", "vocabulary_json"}
        updates: dict[str, Any] = {}
        for k, v in fields.items():
            if k == "vocabulary":
                updates["vocabulary_json"] = json.dumps(list(v), ensure_ascii=False)
            elif k in allowed:
                updates[k] = int(v) if k == "bilingual_ua" else v
        if not updates:
            return self.get_profile(profile_id)
        updates["updated_at"] = _now_ms()
        assignments = ", ".join(f"{k} = ?" for k in updates)
        values = list(updates.values()) + [profile_id]
        with self._tx() as c:
            c.execute(f"UPDATE profiles SET {assignments} WHERE id = ?", values)
        return self.get_profile(profile_id)

    def get_profile(self, profile_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM profiles WHERE id = ?", (profile_id,)).fetchone()
        return self._profile_row(row) if row else None

    def list_profiles(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM profiles ORDER BY updated_at DESC").fetchall()
        return [self._profile_row(r) for r in rows]

    def delete_profile(self, profile_id: str) -> None:
        with self._tx() as c:
            c.execute("DELETE FROM profiles WHERE id = ?", (profile_id,))

    @staticmethod
    def _profile_row(row: sqlite3.Row) -> dict[str, Any]:
        d = dict(row)
        d["bilingual_ua"] = bool(d["bilingual_ua"])
        try:
            d["vocabulary"] = json.loads(d.pop("vocabulary_json", "[]") or "[]")
        except Exception:
            d["vocabulary"] = []
        return d

    # ------------------------------------------------------------------
    # Knowledge Documents & Chunks
    # ------------------------------------------------------------------
    def replace_profile_knowledge(
        self,
        profile_id: str,
        documents: list[dict[str, Any]],
        chunks: list[dict[str, Any]],
        kinds: tuple[str, ...] | None = None,
    ) -> None:
        """Replace indexed documents and chunks for a profile (optionally filtered by kind)."""
        now = _now_ms()
        with self._tx() as c:
            if kinds:
                placeholders = ",".join("?" for _ in kinds)
                c.execute(
                    f"DELETE FROM knowledge_chunks WHERE profile_id = ? AND kind IN ({placeholders})",
                    (profile_id, *kinds),
                )
                c.execute(
                    f"DELETE FROM knowledge_documents WHERE profile_id = ? AND kind IN ({placeholders})",
                    (profile_id, *kinds),
                )
            else:
                c.execute("DELETE FROM knowledge_chunks WHERE profile_id = ?", (profile_id,))
                c.execute("DELETE FROM knowledge_documents WHERE profile_id = ?", (profile_id,))

            for doc in documents:
                c.execute(
                    """
                    INSERT INTO knowledge_documents(id, profile_id, name, path, kind, mtime, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        doc["id"],
                        profile_id,
                        doc["name"],
                        doc["path"],
                        doc["kind"],
                        float(doc.get("mtime", 0)),
                        int(doc.get("created_at", now)),
                    ),
                )

            for ch in chunks:
                c.execute(
                    """
                    INSERT INTO knowledge_chunks(id, document_id, profile_id, ord, section, file_path, line_start, line_end, kind, text)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ch["id"],
                        ch["document_id"],
                        profile_id,
                        int(ch.get("ord", 0)),
                        ch.get("section", ""),
                        ch.get("file_path", ""),
                        int(ch.get("line_start", 0)),
                        int(ch.get("line_end", 0)),
                        ch["kind"],
                        ch["text"],
                    ),
                )

    def add_document_with_chunks(
        self,
        profile_id: str,
        document: dict[str, Any],
        chunks: list[dict[str, Any]],
    ) -> None:
        """Add or replace a single document (e.g. a lecture PDF/HTML) and its chunks."""
        now = _now_ms()
        with self._tx() as c:
            c.execute("DELETE FROM knowledge_documents WHERE profile_id = ? AND path = ?", (profile_id, document["path"]))
            c.execute(
                """
                INSERT INTO knowledge_documents(id, profile_id, name, path, kind, mtime, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    document["id"],
                    profile_id,
                    document["name"],
                    document["path"],
                    document["kind"],
                    float(document.get("mtime", 0)),
                    int(document.get("created_at", now)),
                ),
            )
            for ch in chunks:
                c.execute(
                    """
                    INSERT INTO knowledge_chunks(id, document_id, profile_id, ord, section, file_path, line_start, line_end, kind, text)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ch["id"],
                        document["id"],
                        profile_id,
                        int(ch.get("ord", 0)),
                        ch.get("section", ""),
                        ch.get("file_path", ""),
                        int(ch.get("line_start", 0)),
                        int(ch.get("line_end", 0)),
                        ch["kind"],
                        ch["text"],
                    ),
                )

    def remove_document(self, doc_id: str) -> None:
        with self._tx() as c:
            c.execute("DELETE FROM knowledge_documents WHERE id = ?", (doc_id,))

    def list_profile_documents(self, profile_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM knowledge_documents WHERE profile_id = ? ORDER BY kind, name",
                (profile_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def list_profile_chunks(self, profile_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT kc.*, kd.name AS doc_name
                FROM knowledge_chunks kc
                JOIN knowledge_documents kd ON kd.id = kc.document_id
                WHERE kc.profile_id = ?
                ORDER BY kc.kind, kc.file_path, kc.ord
                """,
                (profile_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def find_code_lines(
        self,
        profile_id: str,
        line_no: int,
        file_hint: str | None = None,
        window: int = 15,
    ) -> list[dict[str, Any]]:
        """Find code chunks spanning line_no (or nearby window) for direct line queries."""
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT kc.*, kd.name AS doc_name
                FROM knowledge_chunks kc
                JOIN knowledge_documents kd ON kd.id = kc.document_id
                WHERE kc.profile_id = ? AND kc.kind = 'code'
                  AND kc.line_start <= ? AND kc.line_end >= ?
                ORDER BY kc.line_start ASC
                """,
                (profile_id, line_no + window, max(1, line_no - window)),
            ).fetchall()
        results = [dict(r) for r in rows]
        if file_hint:
            hint_low = file_hint.lower()
            exact = [r for r in results if hint_low in r["file_path"].lower() or hint_low in r["doc_name"].lower()]
            if exact:
                return exact
        # Prefer chunks directly enclosing line_no first.
        results.sort(key=lambda r: (0 if r["line_start"] <= line_no <= r["line_end"] else 1, r["line_end"] - r["line_start"]))
        return results

    # ------------------------------------------------------------------
    # Sessions, Transcripts, Questions, Answers & Usage
    # ------------------------------------------------------------------
    def create_session(self, profile_id: str | None, title: str = "", session_id: str | None = None) -> str:
        sid = session_id or str(uuid.uuid4())
        now = _now_ms()
        with self._tx() as c:
            c.execute(
                "INSERT INTO sessions(id, profile_id, title, started_at, status) VALUES (?, ?, ?, ?, 'active')",
                (sid, profile_id, title or f"Захист {time.strftime('%Y-%m-%d %H:%M')}", now),
            )
        return sid

    def end_session(self, session_id: str, status: str = "ended") -> None:
        with self._tx() as c:
            c.execute("UPDATE sessions SET ended_at = ?, status = ? WHERE id = ?", (_now_ms(), status, session_id))

    def insert_transcript_segment(
        self,
        session_id: str,
        segment_id: str,
        source: str,
        start_ms: int,
        end_ms: int,
        text: str,
        lang: str | None = None,
    ) -> None:
        with self._tx() as c:
            c.execute(
                """
                INSERT OR REPLACE INTO transcript_segments(id, session_id, source, start_ms, end_ms, text, lang)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (segment_id, session_id, source, start_ms, end_ms, text, lang),
            )

    def upsert_question(self, q: dict[str, Any]) -> None:
        with self._tx() as c:
            c.execute(
                """
                INSERT OR REPLACE INTO questions(
                    id, revision, session_id, source, text, kind, status, trigger, start_ms, end_ms, supersedes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    q["question_id"],
                    int(q["revision"]),
                    q["session_id"],
                    q.get("source", "remote"),
                    q["text"],
                    q.get("kind", "question"),
                    q.get("status", "confirmed"),
                    q.get("trigger", "auto"),
                    int(q.get("start_ms", 0)),
                    int(q.get("end_ms", 0)),
                    q.get("supersedes"),
                    int(q.get("created_at", _now_ms())),
                ),
            )

    def upsert_answer(self, a: dict[str, Any]) -> None:
        with self._tx() as c:
            c.execute(
                """
                INSERT OR REPLACE INTO answers(
                    id, session_id, question_id, revision, kind, provider, model, preset,
                    text, status, first_token_ms, latency_ms, input_tokens, output_tokens, cost_usd, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    a["answer_id"],
                    a["session_id"],
                    a["question_id"],
                    int(a["revision"]),
                    a["kind"],
                    a["provider"],
                    a["model"],
                    a.get("preset", ""),
                    a.get("text", ""),
                    a["status"],
                    a.get("first_token_ms"),
                    a.get("latency_ms"),
                    int(a.get("input_tokens", 0)),
                    int(a.get("output_tokens", 0)),
                    a.get("cost_usd"),
                    int(a.get("created_at", _now_ms())),
                ),
            )

    def record_usage(
        self,
        session_id: str,
        provider: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
        cost_usd: float | None,
    ) -> None:
        with self._tx() as c:
            c.execute(
                """
                INSERT INTO usage_events(id, session_id, provider, model, at, input_tokens, output_tokens, cost_usd)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (str(uuid.uuid4()), session_id, provider, model, _now_ms(), int(input_tokens), int(output_tokens), cost_usd),
            )

    def today_usage_usd(self) -> float:
        lt = time.localtime()
        day_start_ms = int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, lt.tm_wday, lt.tm_yday, lt.tm_isdst)) * 1000)
        with self._lock:
            row = self._conn.execute(
                "SELECT COALESCE(SUM(cost_usd), 0.0) AS total FROM usage_events WHERE at >= ? AND cost_usd IS NOT NULL",
                (day_start_ms,),
            ).fetchone()
        return float(row["total"]) if row else 0.0

    def list_sessions(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT s.*, p.name AS profile_name,
                       (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id AND a.status = 'done') AS answer_count
                FROM sessions s
                LEFT JOIN profiles p ON p.id = s.profile_id
                ORDER BY s.started_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_session_detail(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            sess = self._conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not sess:
                return None
            segs = self._conn.execute(
                "SELECT * FROM transcript_segments WHERE session_id = ? ORDER BY start_ms ASC",
                (session_id,),
            ).fetchall()
            qs = self._conn.execute(
                "SELECT * FROM questions WHERE session_id = ? ORDER BY created_at ASC, revision ASC",
                (session_id,),
            ).fetchall()
            ans = self._conn.execute(
                "SELECT * FROM answers WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            ).fetchall()
        return {
            "session": dict(sess),
            "segments": [dict(r) for r in segs],
            "questions": [dict(r) for r in qs],
            "answers": [dict(r) for r in ans],
        }

    def export_session_markdown(self, session_id: str) -> str:
        detail = self.get_session_detail(session_id)
        if not detail:
            return ""
        s = detail["session"]
        lines = [f"# {s['title']}", ""]
        by_q: dict[tuple[str, int], list[dict[str, Any]]] = {}
        for a in detail["answers"]:
            by_q.setdefault((a["question_id"], int(a["revision"])), []).append(a)

        lines.append("## Питання та відповіді")
        for q in detail["questions"]:
            lines.append(f"\n### [{q['kind']}] {q['text']}")
            for a in by_q.get((q["id"], int(q["revision"])), []):
                lines.append(f"\n**{a['kind'].upper()}** (`{a['model']}`):\n\n{a['text']}\n")

        if detail["segments"]:
            lines.append("\n## Транскрипт")
            for seg in detail["segments"]:
                lines.append(f"- [{seg['source']}] {seg['text']}")
        return "\n".join(lines).strip() + "\n"

    def export_session_json(self, session_id: str) -> str:
        detail = self.get_session_detail(session_id)
        return json.dumps(detail or {}, indent=2, ensure_ascii=False)

    def delete_session(self, session_id: str) -> None:
        with self._tx() as c:
            c.execute("DELETE FROM sessions WHERE id = ?", (session_id,))

    def clear_all_history(self) -> None:
        with self._tx() as c:
            c.execute("DELETE FROM usage_events")
            c.execute("DELETE FROM answers")
            c.execute("DELETE FROM questions")
            c.execute("DELETE FROM transcript_segments")
            c.execute("DELETE FROM sessions")
        with self._lock:
            self._conn.execute("VACUUM")
