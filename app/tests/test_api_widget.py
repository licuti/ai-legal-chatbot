import json
import re

import pytest
from fastapi.testclient import TestClient

from app.admin import create_key, create_tenant
from app.config import get_settings
from app.main import create_app

ORIGIN = "https://www.congty.vn"


@pytest.fixture
def client(settings_env):
    return TestClient(create_app())


@pytest.fixture
def tenant(conn, sample_doc):
    tid = create_tenant(conn, "Công ty Widget", ["lao_dong"], [ORIGIN], "api")
    return {"id": tid, "pk": create_key(conn, tid, "pk"), "sk": create_key(conn, tid, "sk")}


def _session(client, key, origin=ORIGIN, **body):
    headers = {"Authorization": f"Bearer {key}"}
    if origin:
        headers["Origin"] = origin
    return client.post("/v1/widget/session", json=body, headers=headers)


def _chat(client, token, origin=ORIGIN, question="Điều kiện thành lập câu lạc bộ là gì?"):
    headers = {"Authorization": f"Bearer {token}"}
    if origin:
        headers["Origin"] = origin
    return client.post("/v1/widget/chat", json={"question": question}, headers=headers)


def test_full_widget_flow(client, tenant, conn):
    r = _session(client, tenant["pk"], session_id="abc")
    assert r.status_code == 200 and r.json()["session_id"] == "abc" and r.json()["expires_in"] > 0
    r2 = _chat(client, r.json()["token"])
    assert r2.status_code == 200 and r2.json()["status"] == "answered"
    assert r2.headers["access-control-allow-origin"] == ORIGIN
    log = conn.execute("SELECT session_id FROM request_log").fetchone()
    assert log["session_id"] == "abc"


def test_session_generates_id_when_missing(client, tenant):
    assert len(_session(client, tenant["pk"]).json()["session_id"]) >= 16


def test_origin_not_registered_is_rejected(client, tenant):
    r = _session(client, tenant["pk"], origin="https://ke-xau.example")
    assert r.status_code == 403 and r.json()["error"]["code"] == "origin_not_allowed"


def test_origin_header_required(client, tenant):
    r = _session(client, tenant["pk"], origin=None)
    assert r.status_code == 403 and r.json()["error"]["code"] == "origin_required"


def test_origin_match_ignores_default_port_and_case(client, tenant):
    assert _session(client, tenant["pk"], origin="HTTPS://WWW.CONGTY.VN:443").status_code == 200


def test_secret_key_cannot_open_widget_session(client, tenant):
    r = _session(client, tenant["sk"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "wrong_key_type"


def test_token_bound_to_origin(client, tenant):
    token = _session(client, tenant["pk"]).json()["token"]
    r = _chat(client, token, origin="https://khac.example")
    assert r.status_code == 403 and r.json()["error"]["code"] == "origin_mismatch"


def test_invalid_and_expired_token(client, tenant, monkeypatch):
    assert _chat(client, "khong-phai-token").json()["error"]["code"] == "invalid_session"
    monkeypatch.setenv("WIDGET_TOKEN_TTL_SECONDS", "-5")
    get_settings.cache_clear()
    token = _session(client, tenant["pk"]).json()["token"]
    assert _chat(client, token).status_code == 401


def test_api_key_is_not_accepted_as_session_token(client, tenant):
    assert _chat(client, tenant["sk"]).status_code == 401


def test_token_stops_working_when_tenant_suspended(client, tenant, conn):
    token = _session(client, tenant["pk"]).json()["token"]
    conn.execute("UPDATE tenants SET status = 'suspended'")
    assert _chat(client, token).status_code == 401


def test_revoked_public_key_cannot_open_session(client, tenant, conn):
    conn.execute("UPDATE api_keys SET revoked_at = now() WHERE kind = 'pk'")
    assert _session(client, tenant["pk"]).status_code == 401


def test_preflight_and_error_responses_carry_cors(client, tenant):
    pre = client.options("/v1/widget/chat", headers={"Origin": ORIGIN,
                         "Access-Control-Request-Method": "POST",
                         "Access-Control-Request-Headers": "authorization,content-type"})
    assert pre.status_code == 204 and pre.headers["access-control-allow-origin"] == ORIGIN
    assert "authorization" in pre.headers["access-control-allow-headers"]
    err = _session(client, "pk_live_sai")
    assert err.status_code == 401 and err.headers["access-control-allow-origin"] == ORIGIN


def test_widget_rate_limit_per_session(client, tenant, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    get_settings.cache_clear()
    from app.ratelimit import get_rate_limiter

    get_rate_limiter.cache_clear()
    token = _session(client, tenant["pk"]).json()["token"]
    codes = [_chat(client, token).status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    last = _chat(client, token)
    assert last.headers["retry-after"] and last.json()["error"]["code"] == "rate_limited"


def test_secret_key_chat_is_rate_limited(client, tenant, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    get_settings.cache_clear()
    from app.ratelimit import get_rate_limiter

    get_rate_limiter.cache_clear()
    h = {"Authorization": f"Bearer {tenant['sk']}"}
    body = {"question": "Điều kiện thành lập câu lạc bộ là gì?"}
    assert client.post("/v1/chat", json=body, headers=h).status_code == 200
    assert client.post("/v1/chat", json=body, headers=h).status_code == 429


def test_widget_js_is_served(client):
    r = client.get("/widget.js")
    assert r.status_code == 200 and "javascript" in r.headers["content-type"]
    assert "/v1/widget/session" in r.text


def test_session_returns_disclaimer_and_suggestions(client, tenant, conn):
    body = _session(client, tenant["pk"]).json()
    assert "tham khảo" in body["disclaimer"]
    assert body["fields"] == ["Lao động"]
    assert body["suggestions"] and not any("bảo hiểm" in q.lower() for q in body["suggestions"])  # chỉ bật lao động
    conn.execute("UPDATE tenant_configs SET disclaimer = 'Câu riêng của tenant.'")
    assert _session(client, tenant["pk"]).json()["disclaimer"] == "Câu riêng của tenant."


def test_suggestions_interleave_fields():
    from app.suggestions import MAX_SUGGESTIONS, suggestions_for

    both = suggestions_for(["lao_dong", "bao_hiem_xa_hoi"])
    assert len(both) == MAX_SUGGESTIONS == len(set(both))
    assert both[1] == suggestions_for(["bao_hiem_xa_hoi"])[0]
    assert suggestions_for([]) == [] == suggestions_for(["dat_dai"])


def _feedback(client, token, request_id, origin=ORIGIN, **body):
    return client.post("/v1/widget/feedback", json={"request_id": request_id, **body},
                       headers={"Authorization": f"Bearer {token}", "Origin": origin})


@pytest.mark.parametrize("stream", [False, True])
def test_feedback_is_saved_and_can_be_changed(client, tenant, conn, stream):
    token = _session(client, tenant["pk"]).json()["token"]
    if stream:
        r = client.post("/v1/widget/chat/stream", json={"question": "Điều kiện thành lập câu lạc bộ là gì?"},
                        headers={"Authorization": f"Bearer {token}", "Origin": ORIGIN})
        rid = json.loads(r.text.split("event: final\ndata: ")[1].split("\n")[0])["request_id"]
    else:
        rid = _chat(client, token).json()["request_id"]
    assert _feedback(client, token, rid, helpful=False, reason="incomplete").status_code == 200
    row = conn.execute("SELECT feedback, feedback_reason FROM request_log WHERE id = %s", (rid,)).fetchone()
    assert row == {"feedback": -1, "feedback_reason": "incomplete"}
    sk = {"Authorization": f"Bearer {tenant['sk']}"}
    reasons = client.get("/v1/tenant/usage", headers=sk).json()["reasons"]
    assert [(r["reason"], r["n"]) for r in reasons] == [("incomplete", 1)]
    assert _feedback(client, token, rid, helpful=True, reason="incorrect").status_code == 200
    assert client.get("/v1/tenant/usage", headers=sk).json()["reasons"] == []
    row = conn.execute("SELECT feedback, feedback_reason FROM request_log WHERE id = %s", (rid,)).fetchone()
    assert row == {"feedback": 1, "feedback_reason": None}
    usage = client.get("/v1/tenant/usage", headers={"Authorization": f"Bearer {tenant['sk']}"}).json()["rows"]
    assert usage[0]["helpful"] == 1 and usage[0]["unhelpful"] == 0


def test_feedback_only_for_own_session(client, tenant, conn):
    mine, other = (_session(client, tenant["pk"], session_id=s).json()["token"] for s in ("a", "b"))
    rid = _chat(client, mine).json()["request_id"]
    r = _feedback(client, other, rid, helpful=False)
    assert r.status_code == 404 and r.json()["error"]["code"] == "answer_not_found"
    assert _feedback(client, mine, rid, helpful=False, reason="noi dung tu do").status_code == 422
    assert _feedback(client, "sai", rid, helpful=True).status_code == 401
    assert conn.execute("SELECT feedback FROM request_log").fetchone()["feedback"] is None


def test_widget_js_never_injects_html(client):
    assert not re.search(r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(", client.get("/widget.js").text)


# ---------- khóa hỏi thử của trang giới thiệu ----------
@pytest.fixture
def demo(tenant, monkeypatch):
    monkeypatch.setenv("PUBLIC_DEMO_KEY", tenant["pk"])
    monkeypatch.setenv("DEMO_VISITOR_DAILY_LIMIT", "2")
    monkeypatch.setenv("DEMO_TOTAL_DAILY_LIMIT", "3")
    get_settings.cache_clear()
    return tenant


def _visitor(ip):
    return TestClient(create_app(), client=(ip, 1234))


def _asks(ip, pk, n, **body):
    c = _visitor(ip)
    token = _session(c, pk, **body).json()["token"]
    return [_chat(c, token) for _ in range(n)]


def test_demo_limit_per_visitor_survives_new_sessions_and_names(demo):
    assert [r.status_code for r in _asks("203.0.113.5", demo["pk"], 2, session_id="a")] == [200, 200]
    r = _asks("203.0.113.5", demo["pk"], 1, session_id="b")[0]
    assert r.status_code == 429 and r.json()["error"]["code"] == "demo_limit_reached"
    assert "2 câu" in r.json()["error"]["message"] and int(r.headers["retry-after"]) > 0
    assert _asks("203.0.113.6", demo["pk"], 1)[0].status_code == 200


def test_demo_total_limit_and_blocked_visitor_does_not_use_it_up(demo):
    assert [r.status_code for r in _asks("203.0.113.5", demo["pk"], 5)] == [200, 200, 429, 429, 429]
    assert [r.status_code for r in _asks("203.0.113.6", demo["pk"], 2)] == [200, 429]


def test_demo_limit_covers_streaming(demo):
    c = _visitor("203.0.113.5")
    h = {"Authorization": f"Bearer {_session(c, demo['pk']).json()['token']}", "Origin": ORIGIN}
    codes = [c.post("/v1/widget/chat/stream", json={"question": "Xin chào"}, headers=h).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_demo_ipv6_counts_by_network_and_loopback_by_session(demo, monkeypatch):
    monkeypatch.setenv("DEMO_TOTAL_DAILY_LIMIT", "99")
    get_settings.cache_clear()
    codes = [_asks(ip, demo["pk"], 1)[0].status_code for ip in ("2001:db8::1", "2001:db8::2", "2001:db8::3", "2001:db8:0:1::1")]
    assert codes == [200, 200, 429, 200]
    assert [_asks("127.0.0.1", demo["pk"], 2, session_id=s)[1].status_code for s in ("x", "y")] == [200, 200]
    assert _asks("127.0.0.1", demo["pk"], 1, session_id="x")[0].status_code == 429


def test_demo_notice_and_no_daily_limit_for_other_keys(demo, conn):
    assert "2 câu" in _session(_visitor("203.0.113.5"), demo["pk"]).json()["notice"]
    other = create_key(conn, demo["id"], "pk")
    assert _session(_visitor("203.0.113.5"), other).json()["notice"] is None
    assert {r.status_code for r in _asks("203.0.113.5", other, 5)} == {200}
