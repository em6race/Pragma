"""Tests for Windows DPAPI SecretStore, secret redaction, SQLite WAL PragmaDB, and SettingsStore."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from config import ProviderConfig, SettingsStore
from storage.db import PragmaDB
from storage.redact import redact, register_secret, unregister_secret
from storage.secrets import SecretStore, WindowsDpapiCipher


class _UnavailableCipher:
    def available(self) -> bool:
        return False

    def encrypt(self, plain: str) -> bytes:
        raise RuntimeError("unavailable")

    def decrypt(self, data: bytes) -> str:
        raise RuntimeError("unavailable")


def test_redact_registered_and_patterns() -> None:
    register_secret("my-super-secret-value-999")
    try:
        sample = (
            "Error with key my-super-secret-value-999, openai sk-abcdef1234567890, "
            "google AIzaSyD1234567890abcdefghij, Bearer tok_abcdef123456, "
            "tg 123456789:AAHbcdefghij1234567890abcdefghij123"
        )
        scrubbed = redact(sample)
        assert "my-super-secret-value-999" not in scrubbed
        assert "sk-abcdef1234567890" not in scrubbed
        assert "AIzaSyD1234567890abcdefghij" not in scrubbed
        assert "tok_abcdef123456" not in scrubbed
        assert "AAHbcdefghij" not in scrubbed
        assert "[REDACTED]" in scrubbed
    finally:
        unregister_secret("my-super-secret-value-999")


@pytest.mark.skipif(sys.platform != "win32", reason="Windows DPAPI test")
def test_dpapi_secret_store_roundtrip(tmp_path: Path) -> None:
    store = SecretStore(tmp_path / "secrets.bin", WindowsDpapiCipher())
    assert store.available()
    store.set("provider:p1", "sk-secret-roundtrip-12345")
    assert store.has("provider:p1")
    assert store.get("provider:p1") == "sk-secret-roundtrip-12345"
    assert "sk-secret-roundtrip-12345" not in (tmp_path / "secrets.bin").read_text(encoding="utf-8")

    # Reload from disk
    store2 = SecretStore(tmp_path / "secrets.bin", WindowsDpapiCipher())
    assert store2.get("provider:p1") == "sk-secret-roundtrip-12345"
    assert "sk-secret-roundtrip-12345" not in redact("leaked sk-secret-roundtrip-12345")

    store2.delete("provider:p1")
    assert not store2.has("provider:p1")
    assert store2.get("provider:p1") is None


def test_secret_store_unavailable_cipher_raises(tmp_path: Path) -> None:
    store = SecretStore(tmp_path / "secrets.bin", _UnavailableCipher())
    with pytest.raises(RuntimeError):
        store.set("k", "value")


def test_db_profiles_lines_sessions_and_export(tmp_path: Path) -> None:
    db = PragmaDB(tmp_path / "pragma.db")
    try:
        prof = db.create_profile("OS Zadanie 2", project_dir="/tmp/proj", answer_lang="sk")
        assert prof["name"] == "OS Zadanie 2"

        db.replace_profile_knowledge(
            prof["id"],
            [{"id": "d1", "name": "strazca.sh", "path": "strazca.sh", "kind": "code", "mtime": 1.0}],
            [
                {
                    "id": "c1",
                    "document_id": "d1",
                    "ord": 0,
                    "section": "normalizuj",
                    "file_path": "strazca.sh",
                    "line_start": 115,
                    "line_end": 140,
                    "kind": "code",
                    "text": "123: awk '$9 >= 400 {print $1}' access.log",
                }
            ],
        )
        hits = db.find_code_lines(prof["id"], 123)
        assert len(hits) == 1
        assert hits[0]["section"] == "normalizuj"

        sid = db.create_session(prof["id"], title="Test Defense")
        db.insert_transcript_segment(sid, "s1", "remote", 0, 1500, "Čo je na riadku 123?", "sk")
        db.upsert_question(
            {
                "question_id": "q1",
                "revision": 1,
                "session_id": sid,
                "source": "remote",
                "text": "Čo je na riadku 123?",
                "kind": "screen_reference",
                "status": "confirmed",
                "trigger": "auto",
                "start_ms": 0,
                "end_ms": 1500,
            }
        )
        db.upsert_answer(
            {
                "answer_id": "a1",
                "session_id": sid,
                "question_id": "q1",
                "revision": 1,
                "kind": "say",
                "provider": "p1",
                "model": "gpt-4o-mini",
                "text": "Na riadku 123 filtrujeme chybové požiadavky.",
                "status": "done",
            }
        )
        db.record_usage(sid, "p1", "gpt-4o-mini", 100, 50, 0.0125)
        assert db.today_usage_usd() >= 0.0125

        md = db.export_session_markdown(sid)
        assert "Test Defense" in md
        assert "Na riadku 123" in md
        assert "Čo je na riadku 123?" in db.export_session_json(sid)

        db.clear_all_history()
        assert db.list_sessions() == []
    finally:
        db.close()


def test_settings_store_and_dotenv_migration(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "BOT_TOKEN=111222333:AAHtesttoken1234567890abcdefghijkl\n"
        "CHAT_ID=987654321\n"
        "MISTRAL_API_KEY=mistral-real-key-999999\n"
        "SOLVER_MODEL=mistral-large-latest\n",
        encoding="utf-8",
    )
    secrets = SecretStore(tmp_path / "secrets.bin")
    store = SettingsStore(tmp_path, secrets)
    assert store.import_from_dotenv(env_file) is True
    assert store.get().telegram.chat_id == "987654321"
    assert store.get_telegram_token() == "111222333:AAHtesttoken1234567890abcdefghijkl"
    provs = store.providers()
    assert len(provs) == 1
    assert provs[0].preset == "mistral"

    store.upsert_provider(
        ProviderConfig(id="oll", label="Ollama", preset="ollama", protocol="openai", base_url="http://127.0.0.1:11434/v1")
    )
    store.patch(offline_mode=True, audio={"asr_model": "small"})
    reloaded = SettingsStore(tmp_path, secrets)
    assert reloaded.get().offline_mode is True
    assert reloaded.get().audio.asr_model == "small"
