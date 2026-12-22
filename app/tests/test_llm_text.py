import json

import httpx
import pytest

from app.config import Settings
from app.llm import AnswerRequest, AnthropicProvider, LLMError, Source, build_user_prompt, get_provider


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


@pytest.mark.parametrize("name", ["openai", "anthropic"])
def test_output_limit_comes_from_settings(name):
    settings = Settings(llm_provider=name, llm_api_key="khoa-test", llm_model_answer="m", llm_max_tokens=3210)
    assert get_provider(settings)._payload(_req())["max_tokens"] == 3210


@pytest.mark.parametrize("effort", ["", "low"])
def test_reasoning_effort_is_sent_only_when_set(effort):
    settings = Settings(llm_provider="openai", llm_api_key="khoa-test", llm_model_answer="m",
                        llm_reasoning_effort=effort)
    assert get_provider(settings)._payload(_req()).get("reasoning_effort", "") == effort
