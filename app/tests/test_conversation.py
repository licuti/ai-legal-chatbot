import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from app.admin import create_key, create_tenant
from app.api.chat import get_llm
from app.chat import CLARIFY_MESSAGE, _has_basis
from app.config import Settings
from app.conversation import (
    MAX_ANSWER_CHARS,
    MAX_TURNS,
    Turn,
    build_rewrite_prompt,
    hide_clarifying,
    rephrase_for_search,
    resolve_question,
    split_clarifying,
)
from app.llm import AnthropicProvider, LLMError, OpenAIProvider
from app.main import create_app

FULL = "Điều kiện thành lập câu lạc bộ là gì?"
HISTORY = [{"question": FULL, "answer": "Phải có đủ thành viên [1].", "clarifying_questions": []}]


class FakeLLM:
    """Trả lời cố định; ghi lại những gì được hỏi."""

    def __init__(self, answer="Có quy định [1].", rewrite=FULL):
        self.answer, self.rewrite, self.requests, self.rewrites = answer, rewrite, [], []

    def generate(self, req):
        self.requests.append(req)
        return self.answer

    def stream(self, req):
        self.requests.append(req)
        for i in range(0, len(self.answer), 3):
            yield self.answer[i:i + 3]

    def complete(self, system, user):
        self.rewrites.append(user)
        if isinstance(self.rewrite, Exception):
            raise self.rewrite
        return self.rewrite


# ---------------------------------------------------------------- viết lại câu hỏi nối tiếp

def test_no_history_means_no_extra_call():
    llm = FakeLLM()
    assert resolve_question(llm, "Câu hỏi", []) == "Câu hỏi" and llm.rewrites == []


@pytest.mark.parametrize("raw, expected", [
    ("Câu đầy đủ là gì?", "Câu đầy đủ là gì?"),
    ('\n CÂU MỚI: "Câu đầy đủ là gì?"\n', "Câu đầy đủ là gì?"),
    ("Gốc?", "gốc"),  # chỉ khác chữ hoa, dấu câu
    ("Dòng một\nDòng hai", "gốc"),  # sai định dạng
    ("x" * 2000, "gốc"),
    ("  ", "gốc"),
    (LLMError("lỗi"), "gốc"),
])
def test_rewrite_is_used_only_when_well_formed(raw, expected):
    assert resolve_question(FakeLLM(rewrite=raw), "gốc", [Turn("trước", "đáp")]) == expected


def test_provider_without_complete_keeps_question():
    class Plain:
        def generate(self, req):
            return ""

    assert resolve_question(Plain(), "gốc", [Turn("trước")]) == "gốc"


def test_rewrite_prompt_is_bounded_and_keeps_clarifying_questions():
    turns = [Turn(f"câu {i}", "a" * 5000, ["Hợp đồng loại nào?"]) for i in range(6)]
    prompt = build_rewrite_prompt("mới", turns)
    assert "câu 2\n" not in prompt and "câu 5" in prompt and "Hợp đồng loại nào?" in prompt
    assert len(prompt) < MAX_TURNS * (MAX_ANSWER_CHARS + 200) + 100


@pytest.mark.parametrize("cls, reply", [
    (AnthropicProvider, {"content": [{"type": "text", "text": "ok"}]}),
    (OpenAIProvider, {"choices": [{"message": {"content": "ok"}}]}),
])
def test_providers_complete(cls, reply):
    seen = {}

    def handler(req):
        seen.update(json.loads(req.content))
        return httpx.Response(200, json=reply)

    assert cls("k", "m", transport=httpx.MockTransport(handler)).complete("HỆ THỐNG", "NGƯỜI DÙNG") == "ok"
    assert "HỆ THỐNG" in json.dumps(seen, ensure_ascii=False) and seen["messages"][-1]["content"] == "NGƯỜI DÙNG"


# ---------------------------------------------------------------- tách phần hỏi lại

def test_split_clarifying():
    body, asked = split_clarifying(
        "Quy định chung [1].\n\n**HỎI LẠI:**\n- Hợp đồng loại nào? [1]\n2. Làm bao lâu rồi?\n- không phải câu hỏi")
    assert body == "Quy định chung [1]." and asked == ["Hợp đồng loại nào?", "Làm bao lâu rồi?"]
    assert split_clarifying("HỎI LẠI: Việc gì?") == ("", ["Việc gì?"])
    assert split_clarifying("Không cần hỏi lại: xong [1].") == ("Không cần hỏi lại: xong [1].", [])


@pytest.mark.parametrize("size", [1, 2, 5, 1000])
@pytest.mark.parametrize("text, shown", [
    ("Ý một [1].\nHỎI gì đó\n\nHỎI LẠI:\n- Loại nào?", "Ý một [1].\nHỎI gì đó\n\n"),
    ("Ý một [1].\n**HỎI LẠI:**\n- Loại nào?", "Ý một [1].\n"),
    ("Kết thúc ở H\nH", "Kết thúc ở H\nH"),
])
def test_stream_hides_clarifying_part(size, text, shown):
    pairs = list(hide_clarifying(text[i:i + size] for i in range(0, len(text), size)))
    assert "".join(p for p, _ in pairs) == text and "".join(s for _, s in pairs) == shown


# ---------------------------------------------------------------- qua API

@pytest.fixture
def ask(settings_env, conn, sample_doc):
    key = create_key(conn, create_tenant(conn, "T", ["lao_dong"], [], "api"), "sk")
    app = create_app()

    def call(llm, path="/v1/chat", **body):
        app.dependency_overrides[get_llm] = lambda: llm
        return TestClient(app).post(path, json=body, headers={"Authorization": f"Bearer {key}"})

    return call


def test_follow_up_uses_rewritten_question(ask):
    llm = FakeLLM()
    body = ask(llm, question="thế còn điều kiện?", history=HISTORY).json()
    assert body["status"] == "answered" and body["resolved_question"] == FULL
    assert llm.requests[0].question == FULL and "Phải có đủ thành viên" in llm.rewrites[0]


def test_standalone_question_reports_no_rewrite(ask):
    assert ask(FakeLLM(), question=FULL).json()["resolved_question"] is None


def test_answer_with_clarifying_questions(ask):
    body = ask(FakeLLM("Quy định [1].\nHỎI LẠI:\n- Bao nhiêu thành viên?"), question=FULL).json()
    assert body["status"] == "answered" and body["answer"] == "Quy định [1]."
    assert body["clarifying_questions"] == ["Bao nhiêu thành viên?"]


def test_only_clarifying_drops_uncited_text(ask):
    body = ask(FakeLLM("Bạn chắc chắn thắng.\nHỎI LẠI:\n- Bao nhiêu thành viên?"), question=FULL).json()
    assert body["status"] == "needs_clarification" and body["answer"] == CLARIFY_MESSAGE
    assert body["citations"] == []


def test_follow_up_has_lower_basis_threshold():
    hit = SimpleNamespace(coverage=0.5, similarity=None, rerank_score=None)
    settings = Settings(retrieval_min_coverage=0.6)
    assert _has_basis(hit, settings, follow_up=True) and not _has_basis(hit, settings)


def test_handoff_seen_in_rewritten_question(ask):
    llm = FakeLLM(rewrite=FULL + " Có phải ra tòa án không?")
    assert ask(llm, question="thế còn điều kiện?", history=HISTORY).json()["handoff"]["recommended"]


def test_stream_with_history(ask):
    llm = FakeLLM("Quy định [1].\nHỎI LẠI:\n- Bao nhiêu thành viên?")
    text = ask(llm, "/v1/chat/stream", question="thế còn điều kiện?", history=HISTORY).text
    events = [dict(line.split(": ", 1) for line in b.splitlines()) for b in text.strip().split("\n\n")]
    shown = "".join(json.loads(e["data"])["text"] for e in events if e["event"] == "delta")
    final = json.loads(events[-1]["data"])
    assert "HỎI" not in shown and final["clarifying_questions"] == ["Bao nhiêu thành viên?"]
    assert final["resolved_question"] == FULL


def test_history_is_limited(ask):
    assert ask(FakeLLM(), question=FULL, history=HISTORY * 21).status_code == 422


# ---------------------------------------------------------------- câu đời thường tìm không ra


@pytest.mark.parametrize("raw, expected", [
    (FULL, FULL), ("CÂU HỎI: " + FULL, FULL), ("một\nhai", "xxx"), ("", "xxx"), (LLMError("lỗi"), "xxx")])
def test_rephrase_is_used_only_when_well_formed(raw, expected):
    assert rephrase_for_search(FakeLLM(rewrite=raw), "xxx") == expected


def test_rephrase_searches_again_but_keeps_the_user_question(ask):
    llm = FakeLLM()
    body = ask(llm, question="qwerty zxcvb?").json()
    assert body["status"] == "answered" and body["citations"] and len(llm.rewrites) == 1
    assert llm.requests[0].question == "qwerty zxcvb?" and body["resolved_question"] is None


def test_clear_question_is_not_rephrased(ask):
    llm = FakeLLM()
    assert ask(llm, question=FULL).json()["status"] == "answered" and llm.rewrites == []


def test_sources_name_their_chapter(ask):
    llm = FakeLLM()
    ask(llm, question=FULL)
    assert all("Chương" in s.label for s in llm.requests[0].sources)
