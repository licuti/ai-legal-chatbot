import pytest
from fastapi.testclient import TestClient

from app.admin import create_key, create_tenant
from app.main import create_app


@pytest.fixture
def client(settings_env):
    return TestClient(create_app())


@pytest.fixture
def sk(conn, sample_doc):
    tid = create_tenant(conn, "Công ty API", ["lao_dong"], [], "api")
    return tid, create_key(conn, tid, "sk")


def _post(client, key, question="Điều kiện thành lập câu lạc bộ là gì?", **extra):
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    return client.post("/v1/chat", json={"question": question, **extra}, headers=headers)


def test_requires_api_key(client):
    r = _post(client, None)
    assert r.status_code == 401 and r.json()["error"]["code"] == "missing_api_key"


def test_rejects_unknown_key(client):
    assert _post(client, "sk_live_khongtontai").json()["error"]["code"] == "invalid_api_key"


def test_public_key_cannot_call_chat(client, conn, sample_doc):
    tid = create_tenant(conn, "T", ["lao_dong"], [])
    pk = create_key(conn, tid, "pk")
    r = _post(client, pk)
    assert r.status_code == 403 and r.json()["error"]["code"] == "wrong_key_type"


def test_chat_success_and_logged_without_content(client, conn, sk):
    _, key = sk
    r = _post(client, key, session_id="s1")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "answered" and body["citations"][0]["article"] == "Điều 4"
    assert body["as_of"] and body["request_id"] and body["disclaimer"]
    log = conn.execute("SELECT * FROM request_log").fetchone()
    assert log["status"] == "answered" and log["session_id"] == "s1"
    assert "question" not in log and "answer" not in log


def test_revoked_key_is_rejected(client, conn, sk):
    _, key = sk
    conn.execute("UPDATE api_keys SET revoked_at = now()")
    assert _post(client, key).status_code == 401


def test_suspended_tenant_is_rejected(client, conn, sk):
    _, key = sk
    conn.execute("UPDATE tenants SET status = 'suspended'")
    assert _post(client, key).status_code == 401


def test_question_too_long(client, sk, monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("MAX_INPUT_CHARS", "20")
    get_settings.cache_clear()
    r = _post(client, sk[1], question="x" * 21)
    assert r.status_code == 422 and r.json()["error"]["code"] == "question_too_long"


def test_tenant_without_fields_gets_409(client, conn, sk):
    tid, key = sk
    conn.execute("DELETE FROM tenant_fields WHERE tenant_id = %s", (tid,))
    assert _post(client, key).status_code == 409


def test_as_of_before_effective_date_has_no_basis(client, sk):
    r = _post(client, sk[1], as_of="2019-01-01")
    assert r.json()["status"] == "insufficient_basis"
