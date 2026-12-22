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
    tid = create_tenant(conn, "Công ty Widget", ["lao_dong"], [ORIGIN])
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
