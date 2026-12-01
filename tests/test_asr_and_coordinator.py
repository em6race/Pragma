"""Tests for ASR filters, Silero VAD gate, SK/UK/RU/EN QuestionDetector, and QuestionCoordinator."""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np

from asr.vad import SileroGate
from asr.whisper_sidecar import apply_vocabulary, diagnose_whisper_failure, encode_wav, is_hallucination, strip_tags
from session.coordinator import QuestionCoordinator, Utterance
from session.detector import classify


def test_whisper_filters_vocab_and_wav() -> None:
    assert strip_tags("[музика] Toto je (smiech) test ♪") == "Toto je test"
    assert is_hallucination("[BLANK_AUDIO]")
    assert is_hallucination("Ďakujem za pozornosť")
    assert not is_hallucination("Prečo ste použili awk na riadku 120?")

    corrected = apply_vocabulary("Použili sme python a sha256smm v normalizuj funkcii", ["Python", "sha256sum", "normalizuj"])
    assert "Python" in corrected
    assert "sha256sum" in corrected

    wav = encode_wav(np.zeros(160, dtype=np.int16))
    assert wav[:4] == b"RIFF"
    assert wav[8:12] == b"WAVE"
    assert "Visual C++" in (diagnose_whisper_failure(0xC0000135, []) or "")


def test_silero_vad_gate_on_silence() -> None:
    vad_path = Path(__file__).resolve().parent.parent / "resources" / "silero_vad.onnx"
    gate = SileroGate(vad_path)
    silence = np.zeros(16000, dtype=np.int16)
    sec = gate.speech_seconds(silence, threshold=0.5)
    assert 0.0 <= sec < 0.1

    missing_gate = SileroGate(Path("/nonexistent/silero_vad.onnx"))
    assert missing_gate.speech_seconds(silence) == -1.0


def test_detector_multilingual_and_screen_ref() -> None:
    assert classify("Dobrý deň, počujete ma?").kind == "small_talk"
    assert classify("Dobrý deň, vysvetlite mi riadok 123 v skripte").kind == "screen_reference"
    assert classify("Čo je na tomto riadku?").kind == "screen_reference"
    assert classify("Поясни мені функцію по рядках").kind == "coding_task"
    assert classify("Vysvetlite túto funkciu riadok po riadku").kind == "coding_task"
    assert classify("Prečo ste použili SSH namiesto Telnetu?").kind == "question"
    assert classify("A prečo?").kind == "follow_up"


def test_question_coordinator_hold_queue_and_manual() -> None:
    coord = QuestionCoordinator("s1")
    d1 = coord.on_utterance(Utterance("remote", "Prečo ste použili SHA-256?", 1000, 3000), hold=False)
    assert d1.type == "new"
    assert coord.active is not None

    # Hold while reading current answer
    d2 = coord.on_utterance(Utterance("remote", "Čo je na riadku 123?", 4000, 6000), hold=True)
    assert d2.type == "candidate"
    assert coord.waiting is not None
    assert coord.active.question_id == d1.question.question_id  # Not overwritten!

    # Manual trigger promotes held candidate
    d3 = coord.manual("hotkey")
    assert d3.type == "new"
    assert d3.question is not None
    assert d3.question.text == "Čo je na riadku 123?"
    assert coord.waiting is None
