"""Local ASR assets, preflight checks, Silero VAD, and whisper.cpp sidecar."""

from .assets import AsrAssets, BINARIES, MODELS, ModelAsset
from .manager import AsrManager, TranscriptEvent
from .preflight import EnvFacts, PreflightIssue, check_environment, check_server
from .vad import SileroGate
from .whisper_sidecar import (
    WhisperResult,
    WhisperSidecar,
    apply_vocabulary,
    diagnose_whisper_failure,
    encode_wav,
    is_hallucination,
    strip_tags,
)

__all__ = [
    "AsrAssets",
    "AsrManager",
    "BINARIES",
    "EnvFacts",
    "MODELS",
    "ModelAsset",
    "PreflightIssue",
    "SileroGate",
    "TranscriptEvent",
    "WhisperResult",
    "WhisperSidecar",
    "apply_vocabulary",
    "check_environment",
    "check_server",
    "diagnose_whisper_failure",
    "encode_wav",
    "is_hallucination",
    "strip_tags",
]
