from fastapi.testclient import TestClient

from app import __version__, db
from app.main import app

client = TestClient(app)


def test_healthz_returns_ok():
    response = client.get("/healthz")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == __version__


def test_readyz_ready_when_database_ok(monkeypatch):
    monkeypatch.setattr(db, "check_database", lambda: True)
    response = client.get("/readyz")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "database": True}


def test_readyz_503_when_database_down(monkeypatch):
    monkeypatch.setattr(db, "check_database", lambda: False)
    response = client.get("/readyz")
    assert response.status_code == 503
    assert response.json()["status"] == "not_ready"
