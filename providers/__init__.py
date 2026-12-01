"""Streaming LLM adapters, provider presets, ThinkFilter runner, and registry."""

from .adapters import ChatRequest, ModelInfo, ProviderAdapter, StreamChunk, create_adapter
from .errors import AppError, ErrorCode, ProviderError, app_error, from_http_status, is_retryable, to_app_error
from .presets import PRESETS, PresetInfo
from .registry import ProviderRegistry, ProviderTestReport, ResolvedTarget, is_local_target
from .runner import RunResult, ThinkFilter, run_stream

__all__ = [
    "AppError",
    "ChatRequest",
    "ErrorCode",
    "ModelInfo",
    "PRESETS",
    "PresetInfo",
    "ProviderAdapter",
    "ProviderError",
    "ProviderRegistry",
    "ProviderTestReport",
    "ResolvedTarget",
    "RunResult",
    "StreamChunk",
    "ThinkFilter",
    "app_error",
    "create_adapter",
    "from_http_status",
    "is_local_target",
    "is_retryable",
    "run_stream",
    "to_app_error",
]
