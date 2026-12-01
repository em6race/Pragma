"""End-to-end SessionController integration test with mocked SSE LLM and project+lecture KB."""

from __future__ import annotations

import threading
import time
from pathlib import Path

import httpx

from asr.assets import AsrAssets
from asr.manager import TranscriptEvent
from budget.budget import BudgetManager
from config import ProviderConfig, SettingsStore
from net.guard import NetGuard
from providers.registry import ProviderRegistry
from session.controller import AppSnapshot, SessionController
from storage.db import PragmaDB
from storage.secrets import SecretStore


def test_end_to_end_defense_flow(tmp_path: Path) -> None:
    # 1. Create a mini project & Moodle HTML lecture
    proj_dir = tmp_path / "my_project"
    proj_dir.mkdir()
    lines = ["# header\n"] * 119 + ["def verify_hash(data: bytes) -> str:\n", "    import hashlib\n", "    return hashlib.sha256(data).hexdigest()\n"]
    (proj_dir / "security.py").write_text("".join(lines), encoding="utf-8")

    lecture = tmp_path / "cv3.html"
    lecture.write_text(
        "<html><body><main><h1>Integrita SHA-256</h1>"
        "<p>Hash funkcia SHA-256 vytvorí 256-bitový odtlačok na overenie integrity súboru.</p></main></body></html>",
        encoding="utf-8",
    )

    # 2. Mock OpenAI-compatible SSE endpoint inspecting outgoing payload
    captured_bodies: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/chat/completions"):
            captured_bodies.append(request.content.decode("utf-8"))
            sse = (
                'data: {"choices":[{"delta":{"content":"Na riadku 120 počítame SHA-256 odtlačok dát."}}]}\n\n'
                "data: [DONE]\n\n"
            ).encode("utf-8")
            return httpx.Response(200, content=sse, headers={"Content-Type": "text/event-stream"})
        return httpx.Response(404)

    data_dir = tmp_path / "appdata"
    secrets = SecretStore(data_dir / "secrets.bin")
    store = SettingsStore(data_dir, secrets)
    db = PragmaDB(data_dir / "pragma.db")
    guard = NetGuard(transport=httpx.MockTransport(handler))
    reg = ProviderRegistry(store, secrets, guard)

    store.upsert_provider(
        ProviderConfig(
            id="mock-oa",
            label="Mock OpenAI",
            preset="openai",
            protocol="openai",
            base_url="https://api.openai.com/v1",
        ),
        api_key="sk-test-1234567890",
    )
    store.patch(
        auto_answer=True,
        screen_aware_defense=False,
        roles={
            "quick_answer": {"provider_id": "mock-oa", "model": "gpt-4o-mini"},
            "deep_answer": {"provider_id": "mock-oa", "model": "gpt-4o-mini"},
            "vision": None,
        },
    )

    prof = db.create_profile("SB Zadanie", project_dir=str(proj_dir), answer_lang="sk")
    store.patch(active_profile_id=prof["id"])

    ctrl = SessionController(
        settings_store=store,
        db=db,
        registry=reg,
        guard=guard,
        budget=BudgetManager(db),
        asr_assets=AsrAssets(data_dir / "asr", guard),
        vad_model_path=Path("resources/silero_vad.onnx"),
    )
    n_docs, n_chunks = ctrl.reindex_profile(prof["id"])
    assert n_docs == 1 and n_chunks >= 1
    assert ctrl.add_lecture_files(prof["id"], [lecture]) == 1

    done_ev = threading.Event()
    last_snap: list[AppSnapshot] = []

    def on_snap(s: AppSnapshot) -> None:
        last_snap.append(s)
        say = s.answers.get("say")
        if say and say.status == "done":
            done_ev.set()

    ctrl.subscribe(on_snap)
    ctrl.start_session(with_audio=False)

    # Small talk must be ignored
    ctrl._on_transcript(TranscriptEvent("remote", "Dobrý deň, počujete ma?", 0, 1200, True, "sk"))
    assert ctrl.snapshot().active_question is None

    # Real question referencing line 120 + theory
    ctrl._on_transcript(
        TranscriptEvent("remote", "Vysvetlite mi prosím riadok 120 a prečo sa používa SHA-256?", 1500, 4200, True, "sk")
    )
    assert done_ev.wait(timeout=5.0)
    snap = last_snap[-1]
    assert snap.answers["say"].text == "Na riadku 120 počítame SHA-256 odtlačok dát."
    assert captured_bodies
    # Verify BOTH exact project code line 120 AND Moodle HTML lecture reached the LLM prompt!
    assert "verify_hash" in captured_bodies[0]
    assert "SHA-256" in captured_bodies[0]
    assert "256-bitový odtlačok" in captured_bodies[0]

    ctrl.stop_session()
    db.close()
