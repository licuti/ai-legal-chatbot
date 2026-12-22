import json

import httpx
import pytest

from app.llm import AnswerRequest, AnthropicProvider, LLMError, Source, build_user_prompt
from app.text import query_terms


def test_query_terms_strip_accents_and_stopwords():
    assert query_terms("Điều kiện của việc thành lập là gì?") == ["kien", "viec", "thanh", "lap"]


def _req():
    return AnswerRequest("Câu hỏi?", [Source(1, "Luật A - Điều 1", "Nội dung")], "thân thiện", "2026-12-21")


def test_prompt_contains_numbered_sources():
    p = build_user_prompt(_req())
    assert "[1] Luật A - Điều 1" in p and "CÂU HỎI: Câu hỏi?" in p


def test_anthropic_provider_sends_expected_request():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["headers"], seen["json"] = request.headers, json.loads(request.content)
        return httpx.Response(200, json={"content": [{"type": "text", "text": "Trả lời [1]"}]})

    p = AnthropicProvider("khoa-test", "model-x", transport=httpx.MockTransport(handler))
    assert p.generate(_req()) == "Trả lời [1]"
    assert seen["headers"]["x-api-key"] == "khoa-test"
    assert seen["json"]["model"] == "model-x" and "thân thiện" in seen["json"]["system"]


def test_anthropic_provider_wraps_http_errors():
    p = AnthropicProvider("k", "m", transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    with pytest.raises(LLMError):
        p.generate(_req())


def test_anthropic_provider_requires_key():
    with pytest.raises(LLMError):
        AnthropicProvider("", "m")
