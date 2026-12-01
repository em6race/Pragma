"""Tests for NetGuard offline/redirect isolation, SSE adapters, ThinkFilter, runner, and BudgetManager."""

from __future__ import annotations

import json
import threading
from pathlib import Path

import httpx
import pytest

from budget.budget import BudgetManager
from config import BudgetLimits, ModelPrice, ProviderConfig, SettingsStore
from net.guard import NetGuard, check_endpoint, is_loopback_url
from providers.adapters import ChatRequest, create_adapter
from providers.errors import ProviderError
from providers.registry import ProviderRegistry
from providers.runner import ThinkFilter, run_stream
from storage.secrets import SecretStore


def test_netguard_offline_and_redirect_blocking() -> None:
    assert is_loopback_url("http://127.0.0.1:11434/v1")
    assert is_loopback_url("http://localhost:8000")
    assert not is_loopback_url("https://api.openai.com/v1")
    assert not check_endpoint("ftp://example.com").ok
    assert not check_endpoint("https://user:pass@api.openai.com").ok
    assert check_endpoint("http://192.168.1.10:8000").warning is not None

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "127.0.0.1":
            return httpx.Response(302, headers={"Location": "https://evil.example.com/steal"})
        return httpx.Response(200, text="ok")

    guard = NetGuard(transport=httpx.MockTransport(handler))
    guard.set_offline(True)

    with pytest.raises(ProviderError) as exc_info:
        guard.request("GET", "https://api.openai.com/v1/models")
    assert exc_info.value.app_error.code == "offline_blocked"

    # Loopback redirect to external domain must also be blocked!
    with pytest.raises(ProviderError) as exc_redir:
        guard.request("GET", "http://127.0.0.1:11434/bounce")
    assert exc_redir.value.app_error.code == "offline_blocked"


def test_think_filter_split_chunks() -> None:
    f = ThinkFilter()
    chunks = ["<thi", "nk>internal", " reasoning</th", "ink>\n\nActual ", "answer."]
    out = "".join(f.push(c) for c in chunks) + f.flush()
    assert out == "Actual answer."


def test_openai_anthropic_gemini_streaming_and_retry() -> None:
    sse_openai = (
        'data: {"choices":[{"delta":{"content":"<think>hmmm</think>Hello "}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"world"}}],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n'
        "data: [DONE]\n\n"
    ).encode("utf-8")

    attempts = {"count": 0}

    def oa_handler(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        if attempts["count"] == 1:
            return httpx.Response(503, text="busy")
        return httpx.Response(200, content=sse_openai, headers={"Content-Type": "text/event-stream"})

    guard_oa = NetGuard(transport=httpx.MockTransport(oa_handler))
    cfg_oa = ProviderConfig(id="p1", label="OA", preset="openai", protocol="openai", base_url="https://api.openai.com/v1")
    ad_oa = create_adapter(cfg_oa, "sk-test", guard_oa)
    res = run_stream(
        ad_oa,
        ChatRequest(model="gpt-4o-mini", messages=[{"role": "user", "content": "hi"}]),
        threading.Event(),
        sleep_fn=lambda _: None,
    )
    assert res.text == "Hello world"
    assert res.input_tokens == 10
    assert res.output_tokens == 5
    assert attempts["count"] == 2

    # Anthropic SSE
    sse_ant = (
        'data: {"type":"message_start","message":{"usage":{"input_tokens":12}}}\n\n'
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Ahoj"}}\n\n'
        'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n'
    ).encode("utf-8")
    guard_ant = NetGuard(transport=httpx.MockTransport(lambda r: httpx.Response(200, content=sse_ant)))
    cfg_ant = ProviderConfig(id="p2", label="Ant", preset="anthropic", protocol="anthropic", base_url="https://api.anthropic.com")
    ad_ant = create_adapter(cfg_ant, "key", guard_ant)
    res_ant = run_stream(ad_ant, ChatRequest(model="claude", messages=[{"role": "user", "content": "hi"}]), threading.Event())
    assert res_ant.text == "Ahoj"
    assert res_ant.input_tokens == 12
    assert res_ant.output_tokens == 4

    # Gemini SSE
    sse_gem = (
        'data: {"candidates":[{"content":{"parts":[{"text":"Vitaj"}]}}],"usageMetadata":{"promptTokenCount":8,"candidatesTokenCount":3}}\n\n'
    ).encode("utf-8")
    guard_gem = NetGuard(transport=httpx.MockTransport(lambda r: httpx.Response(200, content=sse_gem)))
    cfg_gem = ProviderConfig(id="p3", label="Gem", preset="gemini", protocol="gemini", base_url="https://generativelanguage.googleapis.com/v1beta")
    ad_gem = create_adapter(cfg_gem, "key", guard_gem)
    res_gem = run_stream(ad_gem, ChatRequest(model="gemini-2.5-flash", messages=[{"role": "user", "content": "hi"}]), threading.Event())
    assert res_gem.text == "Vitaj"
    assert res_gem.input_tokens == 8


def test_budget_manager_limits_and_unknown_price() -> None:
    bm = BudgetManager()
    limits = BudgetLimits(
        per_session_usd=0.05,
        per_day_usd=0.10,
        requests_per_minute=10,
        pricing={"p1/m1": ModelPrice(input_per_mtok=10.0, output_per_mtok=30.0)},
    )
    assert bm.estimate_cost("p1", "unknown-model", 1000, 1000, is_local=False, limits=limits) is None
    assert bm.estimate_cost("oll", "qwen", 1000, 1000, is_local=True, limits=limits) == 0.0

    cost = bm.record_cost("s1", "p1", "m1", 3000, 1000, is_local=False, limits=limits)
    assert cost is not None and cost > 0.05
    chk = bm.check_before_request(limits, is_local=False)
    assert not chk.allowed
    assert bm.check_before_request(limits, is_local=True).allowed

    bm.approve_override(1.0)
    assert bm.check_before_request(limits, is_local=False).allowed


def test_registry_test_credentials_valid_and_invalid(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        key = request.headers.get("authorization", "")
        if key != "Bearer good-key":
            return httpx.Response(401, json={"error": {"message": "Invalid API key"}})
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": "m1"}]})
        if request.url.path.endswith("/chat/completions"):
            sse = b'data: {"choices":[{"delta":{"content":"red"}}]}\n\ndata: [DONE]\n\n'
            return httpx.Response(200, content=sse, headers={"Content-Type": "text/event-stream"})
        return httpx.Response(404)

    secrets = SecretStore(tmp_path / "secrets.bin")
    store = SettingsStore(tmp_path, secrets)
    reg = ProviderRegistry(store, secrets, NetGuard(transport=httpx.MockTransport(handler)))
    cfg = ProviderConfig(
        id="_probe",
        label="OpenAI",
        preset="openai",
        protocol="openai",
        base_url="https://api.openai.com/v1",
    )

    bad = reg.test_credentials(cfg, "wrong-key", "m1")
    assert not bad.models_ok and bad.models_error

    good = reg.test_credentials(cfg, "good-key", "m1")
    assert good.models_ok and good.models_count == 1
    assert good.text_ok is True and good.vision_ok is True
    assert store.providers() == []
