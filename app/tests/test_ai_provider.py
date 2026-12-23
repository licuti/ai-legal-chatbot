"""Đổi nhà cung cấp AI trong /admin: khóa được mã hóa, phải đạt kiểm tra mới dùng được, dự phòng và giới hạn chi phí."""

import json

import httpx
import psycopg
import pytest

from app import admin, ai, ai_check
from app.api import ai as api_ai
from app.config import get_settings
from app.llm import AnswerRequest, AnthropicProvider, LLMError, OpenAIProvider, Source
from app.tests.test_owner_admin import _client, app_env, owner  # noqa: F401

API = "/v1/admin/ai"
KEY = "sk-khoa-thu-nghiem-9999"
DRAFT = {"provider": "other", "base_url": "https://ai.example/v1/", "api_key": KEY, "model": "mo-hinh-a",
         "price_in": 1, "price_out": 2}
REQ = AnswerRequest("hỏi?", [Source(1, "Luật A - Điều 1", "Điều 1. X")], "rõ", "2026-12-01")


@pytest.fixture(autouse=True)
def clean():
    ai.reset()
    yield
    ai.reset()


@pytest.fixture
def strong_secret(monkeypatch):
    monkeypatch.setenv("APP_SECRET_KEY", "bi-mat-du-dai-de-thu-nghiem")
    get_settings.cache_clear()


@pytest.fixture
def web(app_env, strong_secret, monkeypatch):  # noqa: F811
    monkeypatch.setattr(ai_check, "launch", lambda config_id: None)
    return _client(app_env, "chu")


def _save(web, conn, status="passed", **over):
    r = web.post(f"{API}/configs", json={**DRAFT, **over})
    assert r.status_code == 201, r.text
    conn.execute("UPDATE ai_configs SET check_status = %s WHERE id = %s", (status, r.json()["id"]))
    return r.json()["id"]


def _sse(*events):
    return "".join(f"data: {json.dumps(e)}\n\n" for e in events)


def _openai(handler, **kw):
    return OpenAIProvider(KEY, "m", "https://ai.example/v1", transport=httpx.MockTransport(handler), **kw)


class Fake:
    """Nhà cung cấp giả: phát `parts`, rồi ném lỗi nếu có `fail`."""

    def __init__(self, *parts, fail=False):
        self.parts, self.fail, self.calls = parts, fail, 0

    def stream(self, req):
        self.calls += 1
        yield from self.parts
        if self.fail:
            raise LLMError("hỏng", status=500)

    def generate(self, req):
        return "".join(self.stream(req))

    def complete(self, system, user):
        return "".join(self.stream(None))


# ---------------------------------------------------------------- Khóa và địa chỉ

def test_key_is_encrypted_and_never_returned(web, conn):
    _save(web, conn)
    row = conn.execute("SELECT key_cipher, key_hint FROM ai_configs").fetchone()
    assert KEY not in row["key_cipher"] and ai.decrypt_key(row["key_cipher"]) == KEY and row["key_hint"] == "9999"
    body = web.get(API).text
    assert KEY not in body and row["key_cipher"] not in body and "9999" in body
    assert KEY not in str(conn.execute("SELECT * FROM admin_log").fetchall())


def test_changed_secret_cannot_read_key(strong_secret, monkeypatch):
    cipher = ai.encrypt_key(KEY)
    monkeypatch.setenv("APP_SECRET_KEY", "mot-bi-mat-khac-cung-du-dai")
    get_settings.cache_clear()
    with pytest.raises(LLMError):
        ai.decrypt_key(cipher)


def test_weak_secret_refuses_to_store_key(app_env, conn):  # noqa: F811
    r = _client(app_env, "chu").post(f"{API}/configs", json=DRAFT)
    assert r.status_code == 409 and conn.execute("SELECT count(*) AS n FROM ai_configs").fetchone()["n"] == 0


@pytest.mark.parametrize("url", ["http://ai.example/v1", "ai.example", "https://u:p@ai.example", "ftp://ai.example",
                                 "https://ai.example/v1?x=1", "https://", "http://localhost.evil.test", "http://[x"])
def test_base_url_must_be_safe(url):
    with pytest.raises(ValueError):
        ai.clean_base_url(url)


def test_base_url_is_normalised():
    assert ai.clean_base_url(" https://a.b/v1/chat/completions ") == "https://a.b/v1"
    assert ai.clean_base_url("http://127.0.0.1:11434/v1/") == "http://127.0.0.1:11434/v1"


def test_saved_key_is_only_reused_for_the_same_address(web, conn):
    old = _save(web, conn)
    reuse = {**DRAFT, "api_key": "", "key_from": old, "model": "mo-hinh-b"}
    assert web.post(f"{API}/configs", json=reuse).status_code == 201
    for other in ({"base_url": "https://ke-xau.example/v1"}, {"provider": "openai"}, {"key_from": ""}):
        assert web.post(f"{API}/configs", json={**reuse, **other}).status_code == 409


def test_public_role_cannot_read_ai_tables(conn):
    grants = open("scripts/db/grants.sql", encoding="utf-8").read()
    assert "REVOKE ALL ON ai_configs, ai_settings, ai_usage FROM legal_app" in grants


# ---------------------------------------------------------------- Áp dụng, quay lại, dự phòng, quyền

def test_only_passed_configs_can_be_applied_then_undone(web, conn):
    a, b = _save(web, conn, "failed"), _save(web, conn, model="mo-hinh-b")
    assert web.post(f"{API}/apply", json={"id": a}).status_code == 409
    assert web.put(f"{API}/backup", json={"id": a}).status_code == 409
    assert web.put(f"{API}/backup", json={"id": b}).status_code == 200
    assert web.post(f"{API}/apply", json={"id": b}).status_code == 200
    d = web.get(API).json()
    assert (d["active"], d["previous"], d["backup"]) == (b, "env", None)
    conn.execute("UPDATE ai_configs SET check_status = 'passed' WHERE id = %s", (a,))
    web.post(f"{API}/apply", json={"id": a})
    assert web.delete(f"{API}/configs/{a}").status_code == 409  # đang dùng
    assert web.post(f"{API}/undo").status_code == 200 and web.get(API).json()["active"] == b
    assert web.delete(f"{API}/configs/{a}").status_code == 200 and web.get(API).json()["previous"] is None
    assert web.post(f"{API}/undo").status_code == 409
    actions = [r["action"] for r in conn.execute("SELECT action FROM admin_log ORDER BY id")]
    assert actions[-2:] == ["undo_ai", "delete_ai"] and "apply_ai" in actions


def test_viewer_can_only_look(web, app_env, conn):  # noqa: F811
    cid, viewer = _save(web, conn), _client(app_env, "xem")
    assert viewer.get(API).status_code == 200
    for method, path, body in (("POST", "/configs", DRAFT), ("POST", "/probe", DRAFT), ("POST", "/models", DRAFT),
                               ("POST", "/apply", {"id": cid}), ("POST", "/undo", None),
                               ("PUT", "/backup", {"id": None}), ("POST", f"/configs/{cid}/check", None),
                               ("PUT", "/limit", {"monthly_limit_usd": 1, "warn_percent": 80}),
                               ("DELETE", f"/configs/{cid}", None)):
        assert viewer.request(method, API + path, json=body).status_code == 403, path
    assert _client(app_env).get(API).status_code == 401


def test_applied_config_answers_next_question(web, conn, monkeypatch):
    seen = []

    def fake_build(cfg, key):
        seen.append((cfg["model"], key))
        return Fake("xin chào")
    monkeypatch.setattr(ai, "build", fake_build)
    before = ai.current_provider(get_settings())
    assert not isinstance(before, ai.Managed)  # .env đang là extractive
    web.post(f"{API}/apply", json={"id": _save(web, conn)})
    p = ai.current_provider(get_settings())
    assert p.generate(REQ) == "xin chào" and seen == [("mo-hinh-a", KEY)]
    assert ai.current_provider(get_settings()) is p


# ---------------------------------------------------------------- Dự phòng

def _managed(monkeypatch, main, backup):
    errors = []
    monkeypatch.setattr(ai, "record_error", lambda *a: errors.append(a))
    return ai.Managed(ai.Slot("a", "A", main), backup and ai.Slot("b", "B", backup)), errors


def test_backup_takes_over_before_any_text(monkeypatch):
    p, errors = _managed(monkeypatch, Fake(fail=True), Fake("ổn"))
    assert "".join(p.stream(REQ)) == p.generate(REQ) == p.complete("", "") == "ổn"
    assert len(errors) == 3 and p.main.skip_until > 0
    p.generate(REQ)
    assert p.main.provider.calls == 3  # lỗi 3 lần liền thì tạm bỏ qua bên chính
    p.main.skip_until = 1.0
    p.main.provider.fail, p.main.provider.parts = False, ("chính",)
    assert p.generate(REQ) == "chính" and p.main.fails == 0


def test_no_switch_after_text_was_shown(monkeypatch):
    p, _ = _managed(monkeypatch, Fake("nửa câu", fail=True), Fake("khác"))
    got = []
    with pytest.raises(LLMError):
        for piece in p.stream(REQ):
            got.append(piece)
    assert got == ["nửa câu"] and p.backup.provider.calls == 0


def test_both_failing_raises(monkeypatch):
    p, errors = _managed(monkeypatch, Fake(fail=True), Fake(fail=True))
    with pytest.raises(LLMError):
        p.generate(REQ)
    assert len(errors) == 2


# ---------------------------------------------------------------- Chi phí

def test_usage_cost_and_monthly_limit(web, conn, monkeypatch):
    cid = _save(web, conn)

    def handler(request):
        sent = json.loads(request.content)
        assert sent["stream_options"] == {"include_usage": True}
        return httpx.Response(200, text=_sse({"choices": [{"delta": {"content": "chào"}}], "usage": None},
                                             {"choices": [], "usage": {"prompt_tokens": 1_000_000,
                                                                       "completion_tokens": 500_000}}))
    monkeypatch.setattr(ai, "build", lambda cfg, key: _openai(handler, include_usage=True))
    web.post(f"{API}/apply", json={"id": cid})
    assert web.put(f"{API}/limit", json={"monthly_limit_usd": 3, "warn_percent": 50}).status_code == 200
    assert "".join(ai.current_provider(get_settings()).stream(REQ)) == "chào"
    d = web.get(API).json()
    assert d["spent_usd"] == 2.0 and d["usage"][0]["calls"] == 1 and d["usage"][0]["estimated"] == 0
    assert "".join(ai.current_provider(get_settings()).stream(REQ)) == "chào"
    ai.refresh()
    blocked = ai.current_provider(get_settings())
    assert blocked.over_limit
    with pytest.raises(LLMError):
        blocked.generate(REQ)
    web.put(f"{API}/limit", json={"monthly_limit_usd": None, "warn_percent": 80})
    assert not hasattr(ai.current_provider(get_settings()), "over_limit")


def test_anthropic_stream_usage_and_missing_usage_is_estimated():
    counted = []
    p = AnthropicProvider(KEY, "m", transport=httpx.MockTransport(lambda r: httpx.Response(200, text=_sse(
        {"type": "message_start", "message": {"usage": {"input_tokens": 70, "output_tokens": 1}}},
        {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "chào"}},
        {"type": "message_delta", "delta": {}, "usage": {"output_tokens": 9}}))))
    p.on_usage = lambda *a: counted.append(a)
    assert "".join(p.stream(REQ)) == "chào" and counted == [(70, 9, False)]
    q = _openai(lambda r: httpx.Response(200, json={"choices": [{"message": {"content": "abcdef"}}]}))
    q.on_usage = lambda *a: counted.append(a)
    q.generate(REQ)
    assert counted[1][1:] == (2, True) and counted[1][0] > 100


def test_token_limit_field_per_provider():
    cfg = {"base_url": "https://ai.example/v1", "model": "m", "timeout_seconds": 60, "max_tokens": 900,
           "reasoning_effort": "low"}
    body = {p: ai.build({**cfg, "provider": p}, KEY)._payload(REQ) for p in ai.NAMES}
    assert body["openai"]["max_completion_tokens"] == 900 and "max_tokens" not in body["openai"]
    assert all(body[p]["max_tokens"] == 900 for p in ("anthropic", "google", "other"))
    assert "reasoning_effort" not in body["anthropic"] and body["other"]["reasoning_effort"] == "low"


def test_error_explains_without_leaking_key():
    p = _openai(lambda r: httpx.Response(401, json={"error": {"message": f"Incorrect API key {KEY}"}}))
    with pytest.raises(LLMError) as e:
        p.generate(REQ)
    text = ai.explain(e.value)
    assert "Khóa API không đúng" in text and "Incorrect API key ***" in text and KEY not in text


# ---------------------------------------------------------------- Thử kết nối và bộ câu hỏi mẫu

def test_probe_and_model_list(web, monkeypatch):
    monkeypatch.setattr(ai, "build", lambda cfg, key: Fake("8 giờ [1]"))
    assert web.post(f"{API}/probe", json=DRAFT).json()["reply"] == "8 giờ [1]"
    monkeypatch.setattr(ai, "build", lambda cfg, key: Fake(fail=True))
    r = web.post(f"{API}/probe", json=DRAFT)
    assert r.status_code == 409 and "HTTP 500" in r.json()["error"]["message"]

    def fake_get(url, headers, **_):
        assert url == "https://ai.example/v1/models" and headers["Authorization"] == f"Bearer {KEY}"
        return httpx.Response(200, json={"data": [{"id": "models/b"}, {"id": "a"}, {}]})
    monkeypatch.setattr(api_ai.httpx, "get", fake_get)
    assert web.post(f"{API}/models", json=DRAFT).json() == {"models": ["a", "b"]}


def _results(good=11, refused=2, **extra):
    return ([{"kind": "answer", "status": "passed" if i < good else "failed", "ms": 1, "note": ""} for i in range(11)]
            + [{"kind": "refuse", "status": "passed" if i < refused else "failed", "ms": 1, "note": ""} for i in range(2)])


def test_verdict_rules():
    assert ai_check.verdict(_results())[0] and ai_check.verdict(_results(good=9))[0]
    assert not ai_check.verdict(_results(good=8))[0]
    assert not ai_check.verdict(_results(refused=1))[0]
    few = [{**r, "status": "skipped"} if i < 6 else r for i, r in enumerate(_results())]
    assert not ai_check.verdict(few)[0]
    broken = _results()
    broken[0] = {**broken[0], "status": "error"}
    assert not ai_check.verdict(broken)[0]


def test_refusal_wording():
    for text in ("Các nguồn **chưa đủ** căn cứ.", "Nguồn không đề cập mức phạt.", "Không có quy định nào trong nguồn."):
        assert ai_check.REFUSAL.search(ai_check._plain(text)), text
    assert not ai_check.REFUSAL.search(ai_check._plain("Mức phạt từ 4 đến 6 triệu đồng [1]."))


CASE = {"q": "Câu lạc bộ đọc sách là gì?", "article": "1", "say": r"cau lac bo"}


def test_case_scoring_uses_the_real_answer_flow(app_env, sample_doc):  # noqa: F811
    skipped = ai_check.run_case(Fake("x"), {**CASE, "article": "999"})
    assert skipped["status"] == "skipped"
    hits = ai_check._prepare(CASE["q"]).hits
    assert hits, "luật mẫu phải có đoạn khớp"
    n, article = 1, hits[0].citation.split()[1]
    case = {**CASE, "article": article}
    assert ai_check.run_case(Fake(f"Câu lạc bộ là nhóm [{n}]."), case)["status"] == "passed"
    assert ai_check.run_case(Fake("Câu lạc bộ là nhóm."), case)["status"] == "failed"
    assert "con số" in ai_check.run_case(Fake(f"Khác [{n}]."), case)["note"]
    assert ai_check.run_case(Fake(fail=True), case)["status"] == "error"
    swap = {"q": "Vượt đèn đỏ phạt bao nhiêu?", "sources": CASE["q"]}
    assert ai_check.run_case(Fake("Nguồn không đề cập."), swap)["status"] == "passed"
    assert ai_check.run_case(Fake("Phạt 5 triệu [1]."), swap)["status"] == "failed"


def test_check_runs_and_stores_result(web, conn, monkeypatch):
    cid = _save(web, conn, "none")
    monkeypatch.setattr(ai, "build", lambda cfg, key: Fake("Chưa đủ căn cứ."))
    ai_check.run(cid)
    c = web.get(API).json()["configs"][0]
    assert c["check_status"] == "failed" and "Kho luật" in c["check_note"]  # DB test không có luật thật
    assert c["check_done"] == len(ai_check.CASES) == len(c["check_results"])
    assert web.post(f"{API}/configs/{cid}/check").status_code == 202
    assert web.post(f"{API}/configs/{cid}/check").status_code == 409  # đang chạy
    conn.execute("UPDATE ai_configs SET check_beat = now() - interval '1 hour'")
    assert web.get(API).json()["configs"][0]["check_status"] == "failed"
    assert web.post(f"{API}/configs/{cid}/check").status_code == 202


# ---------------------------------------------------------------- Khi DB hoặc cấu hình có vấn đề

def test_unreadable_key_uses_backup_or_stops(web, conn, monkeypatch):
    a, b = _save(web, conn), _save(web, conn, model="mo-hinh-b")
    web.post(f"{API}/apply", json={"id": a})
    conn.execute("UPDATE ai_configs SET key_cipher = 'hong' WHERE id = %s", (a,))
    ai.refresh()
    with pytest.raises(LLMError):
        ai.current_provider(get_settings())
    web.put(f"{API}/backup", json={"id": b})
    assert ai.current_provider(get_settings()).main.ref == b


def test_database_outage_keeps_last_provider(web, conn, monkeypatch):
    web.post(f"{API}/apply", json={"id": _save(web, conn)})
    p = ai.current_provider(get_settings())
    ai._cached = (0.0, p)

    def down():
        raise psycopg.OperationalError("mất kết nối")
    monkeypatch.setattr(ai, "connect_admin", down)
    assert ai.current_provider(get_settings()) is p


def test_customer_only_sees_a_generic_message(web, conn, sample_doc):
    conn.execute("UPDATE ai_settings SET active = gen_random_uuid()::text")
    ai.refresh()
    tid = admin.create_tenant(conn, "A", ["lao_dong"], ["https://a.vn"])
    key = admin.create_key(conn, tid, "sk", "")
    r = web.post("/v1/chat", json={"question": "x"}, headers={"Authorization": f"Bearer {key}"})
    assert r.status_code == 503 and "cấu hình" not in r.text.lower()
