import pytest
from fastapi.testclient import TestClient

from app.admin import create_key, create_tenant
from app.api.chat import get_llm
from app.main import create_app
from app.small_talk import small_talk, small_talk_reply


@pytest.mark.parametrize("text, kind", [
    ("xin chào bạn", "greeting"), ("Chào luật sư ạ!", "greeting"), ("xin chao ban", "greeting"),
    ("Hi", "greeting"),
    ("chào bạn, cho mình hỏi", "greeting"), ("bạn khoẻ không?", "greeting"), ("alo alo", "greeting"),
    ("Cảm ơn bạn nhiều nhé", "thanks"), ("ok cám ơn", "thanks"), ("tạm biệt", "goodbye"),
    ("chào bạn, bạn là ai?", "about"), ("Bạn giúp được gì?", "about"), ("ok", "ack"),
])
def test_small_talk(text, kind):
    assert small_talk(text) == kind


@pytest.mark.parametrize("text", [
    "", "???", "không", "vâng", "chào bạn, nghỉ phép năm mấy ngày?", "chào bán dịch vụ là gì?",
    "người lao động là ai?", "cảm ơn, thế còn ngày lễ?", "tạm đình chỉ công việc",
    "hợp đồng không xác định thời hạn",
    "tôi bị sa thải", "xin nghỉ không lương", "bạn tôi bị sa thải",
])
def test_not_small_talk(text):
    assert small_talk(text) is None


def test_reply_names_scope_and_example():
    text = small_talk_reply("greeting", ["lao_dong", "bao_hiem_xa_hoi"],
                            {"lao_dong": "Lao động", "bao_hiem_xa_hoi": "Bảo hiểm xã hội"})
    assert "lao động và bảo hiểm xã hội" in text and "Người lao động được nghỉ" in text
    assert "Bạn muốn hỏi" in small_talk_reply("greeting", ["la"], {})


class NoCalls:
    def __getattr__(self, name):
        raise AssertionError("không được gọi LLM")


class Echo:
    def complete(self, system, user):
        return "Điều kiện thành lập câu lạc bộ là gì?"

    def generate(self, req):
        return "Có [1]."


@pytest.fixture
def ask(settings_env, conn, sample_doc):
    key = create_key(conn, create_tenant(conn, "T", ["lao_dong"], [], "api"), "sk")
    app = create_app()

    def call(llm, path="/v1/chat", **body):
        app.dependency_overrides[get_llm] = lambda: llm
        return TestClient(app).post(path, json=body, headers={"Authorization": f"Bearer {key}"})

    return call


def test_greeting_is_answered_without_llm(ask):
    history = [{"question": "q", "answer": "a"}]
    body = ask(NoCalls(), question="xin chào bạn", history=history).json()
    assert body["status"] == "small_talk" and body["citations"] == [] and "Chào bạn" in body["answer"]
    text = ask(NoCalls(), "/v1/chat/stream", question="cảm ơn bạn").text
    assert text.count("event:") == 1 and '"small_talk"' in text


def test_ok_after_clarifying_question_is_an_answer(ask):
    history = [{"question": "q", "answer": "a", "clarifying_questions": ["Bạn có muốn tra tiếp không?"]}]
    assert ask(Echo(), question="ok", history=history).json()["status"] == "answered"
    assert ask(NoCalls(), question="ok").json()["status"] == "small_talk"
