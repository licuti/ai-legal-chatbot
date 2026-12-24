import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app.admin import create_key, create_tenant
from app.api.chat import get_llm
from app.config import Settings
from app.llm import (
    AnswerRequest,
    AnthropicProvider,
    ExtractiveProvider,
    LLMError,
    OpenAIProvider,
    iter_answer,
)
from app.main import create_app

ORIGIN = "https://www.congty.vn"
Q = "Điều kiện thành lập câu lạc bộ là gì?"


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        events.append((lines["event"], json.loads(lines["data"])))
    return events


REQ = AnswerRequest(question="q", sources=[], tone="t", as_of="2026-12-21")


# ---------------------------------------------------------------- nhà cung cấp (không cần DB)

def _anthropic(handler) -> AnthropicProvider:
    return AnthropicProvider("k", "m", transport=httpx.MockTransport(handler))


def _sse_body(*events: dict) -> str:
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)


def test_anthropic_stream_yields_text_deltas():
    seen = {}

    def handler(req):
        seen["body"] = json.loads(req.content)
        body = _sse_body(
            {"type": "message_start", "message": {}},
            {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Xin "}},
            {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "chào [1]"}},
            {"type": "message_stop"})
        return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})

    assert list(_anthropic(handler).stream(REQ)) == ["Xin ", "chào [1]"]
    assert seen["body"]["stream"] is True


def test_anthropic_stream_errors():
    with pytest.raises(LLMError):
        list(_anthropic(lambda r: httpx.Response(529, json={})).stream(REQ))
    err = _sse_body({"type": "content_block_delta", "delta": {"type": "text_delta", "text": "a"}},
                    {"type": "error", "error": {"type": "overloaded_error"}})
    with pytest.raises(LLMError):
        list(_anthropic(lambda r: httpx.Response(200, text=err)).stream(REQ))
    with pytest.raises(LLMError):  # không có chữ nào
        list(_anthropic(lambda r: httpx.Response(200, text=_sse_body({"type": "message_stop"}))).stream(REQ))


class _KeepAlive(httpx.SyncByteStream):
    """Phát `head` rồi chỉ gửi dòng trống, như nhà cung cấp quá tải giữ kết nối."""

    def __init__(self, head=b""):
        self._head = head

    def __iter__(self):
        yield self._head
        for _ in range(200):
            time.sleep(0.01)
            yield b"\n"


OPENAI_TEXT = b'data: {"choices": [{"delta": {"content": "a"}}]}\n\n'


@pytest.mark.parametrize("cls, call, head", [
    (AnthropicProvider, "generate", b""), (OpenAIProvider, "generate", b""),
    (AnthropicProvider, "stream", b""), (OpenAIProvider, "stream", b""),
    (OpenAIProvider, "stream", OPENAI_TEXT),  # treo giữa câu trả lời
])
def test_keep_alive_lines_do_not_hang(cls, call, head):
    provider = cls("k", "m", timeout=0.1, transport=httpx.MockTransport(
        lambda r: httpx.Response(200, stream=_KeepAlive(head))))
    started = time.monotonic()
    with pytest.raises(LLMError, match="quá thời gian"):
        list(getattr(provider, call)(REQ))
    assert time.monotonic() - started < 1


def test_iter_answer_falls_back_to_generate():
    class Plain:
        def generate(self, req):
            return "cả câu"

    assert list(iter_answer(Plain(), REQ)) == ["cả câu"]


# ---------------------------------------------------------------- endpoint

@pytest.fixture
def client(settings_env):
    return TestClient(create_app())


@pytest.fixture
def tenant(conn, sample_doc):
    tid = create_tenant(conn, "Công ty SSE", ["lao_dong"], [ORIGIN], "api")
    return {"id": tid, "pk": create_key(conn, tid, "pk"), "sk": create_key(conn, tid, "sk")}


def _stream(client, key, question=Q):
    return client.post("/v1/chat/stream", json={"question": question},
                       headers={"Authorization": f"Bearer {key}"})


def test_stream_emits_deltas_then_final(client, tenant, conn):
    r = _stream(client, tenant["sk"])
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(r.text)
    kinds = [k for k, _ in events]
    assert kinds[-1] == "final" and kinds.count("final") == 1 and kinds[:-1] == ["delta"] * (len(kinds) - 1)
    final = events[-1][1]
    assert final["status"] == "answered" and final["citations"][0]["article"].endswith("Điều 4")
    assert "".join(d["text"] for k, d in events if k == "delta") == final["answer"]  # Extractive: giống nhau
    # kết quả cuối giống /v1/chat
    plain = client.post("/v1/chat", json={"question": Q}, headers={"Authorization": f"Bearer {tenant['sk']}"})
    assert final["answer"] == plain.json()["answer"]
    log = conn.execute("SELECT status FROM request_log ORDER BY created_at").fetchall()
    assert [row["status"] for row in log] == ["answered", "answered"]
    assert Q not in json.dumps(conn.execute("SELECT * FROM request_log", prepare=False).fetchall(), default=str)


def test_stream_without_basis_sends_only_final(client, tenant):
    events = parse_sse(_stream(client, tenant["sk"], "Thuế thu nhập cá nhân tính thế nào?").text)
    assert [k for k, _ in events] == ["final"]
    assert events[0][1]["status"] == "insufficient_basis" and events[0][1]["citations"] == []


def test_stream_errors_before_streaming_are_plain_http_errors(client, tenant, conn):
    assert client.post("/v1/chat/stream", json={"question": Q}).status_code == 401
    assert _stream(client, tenant["pk"]).status_code == 403  # pk không gọi được API sk
    assert _stream(client, tenant["sk"], "x" * 5000).status_code == 422
    conn.execute("DELETE FROM tenant_fields WHERE tenant_id = %s", (tenant["id"],))
    assert _stream(client, tenant["sk"]).status_code == 409


def test_stream_is_rate_limited(client, tenant, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    from app.config import get_settings
    from app.ratelimit import get_rate_limiter
    get_settings.cache_clear()
    get_rate_limiter.cache_clear()
    codes = [_stream(client, tenant["sk"]).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


class FailingMidway:
    def stream(self, req):
        yield "Một phần "
        raise LLMError("đứt giữa chừng")


def test_stream_midway_llm_failure_emits_error_and_logs(client, tenant, conn):
    client.app.dependency_overrides[get_llm] = lambda: FailingMidway()
    events = parse_sse(_stream(client, tenant["sk"]).text)
    assert [k for k, _ in events] == ["delta", "error"]
    assert events[-1][1]["error"]["code"] == "llm_error"
    assert conn.execute("SELECT status FROM request_log").fetchone()["status"] == "llm_error"


class NoCitation:
    def stream(self, req):
        yield "Trả lời không dẫn nguồn nào."


def test_stream_final_rejects_answer_without_valid_citation(client, tenant):
    client.app.dependency_overrides[get_llm] = lambda: NoCitation()
    events = parse_sse(_stream(client, tenant["sk"]).text)
    final = events[-1][1]
    assert events[-1][0] == "final" and final["status"] == "insufficient_basis" and final["citations"] == []


def test_widget_stream_flow_and_origin_checks(client, tenant):
    s = client.post("/v1/widget/session", json={}, headers={
        "Authorization": f"Bearer {tenant['pk']}", "Origin": ORIGIN}).json()
    h = {"Authorization": f"Bearer {s['token']}", "Origin": ORIGIN}
    r = client.post("/v1/widget/chat/stream", json={"question": Q}, headers=h)
    assert r.status_code == 200 and parse_sse(r.text)[-1][0] == "final"
    assert r.headers["access-control-allow-origin"] == ORIGIN
    bad = client.post("/v1/widget/chat/stream", json={"question": Q},
                      headers={**h, "Origin": "https://ke-xau.example"})
    assert bad.status_code == 403
    assert client.post("/v1/widget/chat/stream", json={"question": Q}, headers={"Origin": ORIGIN}
                       ).status_code == 401


def test_extractive_stream_reassembles():
    class S:
        label, text, index = "L", "x" * 200, 1

    out = "".join(ExtractiveProvider().stream(AnswerRequest("q", [S()], "t", "d")))
    assert out == ExtractiveProvider().generate(AnswerRequest("q", [S()], "t", "d"))


def test_settings_defaults_unchanged():
    assert Settings().retrieval_min_similarity is None


# ---------------------------------------------------------------- dịch vụ tương thích OpenAI

def _openai(handler):
    from app.llm import OpenAIProvider

    return OpenAIProvider("k", "m1", "https://gw.example/v1/", transport=httpx.MockTransport(handler))


def test_openai_compat_generate_request_and_response():
    seen = {}

    def handler(req):
        seen["url"], seen["auth"], seen["body"] = str(req.url), req.headers["authorization"], json.loads(req.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": " Xin chào [1] "}}]})

    assert _openai(handler).generate(REQ) == "Xin chào [1]"
    assert seen["url"] == "https://gw.example/v1/chat/completions" and seen["auth"] == "Bearer k"
    assert seen["body"]["model"] == "m1" and "stream" not in seen["body"]
    assert [m["role"] for m in seen["body"]["messages"]] == ["system", "user"]


def test_openai_compat_stream_and_errors():
    def sse(*chunks):
        body = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"
        return httpx.Response(200, text=body)

    ok = sse({"choices": [{"delta": {"role": "assistant"}}]},
             {"choices": [{"delta": {"content": "Xin "}}]}, {"choices": [{"delta": {"content": "chào [1]"}}]})
    assert list(_openai(lambda r: ok).stream(REQ)) == ["Xin ", "chào [1]"]
    for bad in (httpx.Response(401, json={}), sse({"choices": [{"delta": {}}]}), sse({"error": {"message": "x"}}),
                httpx.Response(200, json={"choices": []})):
        with pytest.raises(LLMError):
            list(_openai(lambda r, b=bad: b).stream(REQ))
    with pytest.raises(LLMError):
        _openai(lambda r: httpx.Response(200, json={"choices": []})).generate(REQ)
    with pytest.raises(LLMError):
        _openai(lambda r: httpx.Response(200, text="không phải json")).generate(REQ)


def test_openai_provider_requires_config_and_defaults_base_url():
    from app.llm import OpenAIProvider, get_provider

    for args in (("", "m", "https://x/v1"), ("k", "", "https://x/v1")):
        with pytest.raises(LLMError):
            OpenAIProvider(*args)
    cfg = Settings(llm_provider="openai", llm_api_key="k", llm_model_answer="m", llm_base_url="https://x/v1")
    assert isinstance(get_provider(cfg), OpenAIProvider)
    assert OpenAIProvider("k", "m")._url == "https://api.openai.com/v1/chat/completions"  # trống = OpenAI
