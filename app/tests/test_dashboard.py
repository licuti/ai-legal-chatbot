"""Trang quản trị: phục vụ tệp tĩnh với tiêu đề bảo mật; không có script/style inline; không dùng innerHTML."""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

STATIC = Path(__file__).resolve().parents[1] / "static" / "dashboard"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("APP_SECRET_KEY", "test-secret")
    monkeypatch.setenv("DATABASE_URL", "postgresql://x:x@localhost:1/x")
    from app.config import get_settings
    get_settings.cache_clear()
    yield TestClient(create_app())
    get_settings.cache_clear()


@pytest.mark.parametrize("path,ctype", [("/dashboard", "text/html"), ("/dashboard/app.js", "javascript"),
                                        ("/dashboard/app.css", "text/css")])
def test_assets_served_with_security_headers(client, path, ctype):
    r = client.get(path)
    assert r.status_code == 200 and ctype in r.headers["content-type"]
    csp = r.headers["content-security-policy"]
    assert "default-src 'none'" in csp and "frame-ancestors 'none'" in csp and "'unsafe-inline'" not in csp
    assert r.headers["x-frame-options"] == "DENY" and r.headers["referrer-policy"] == "no-referrer"
    assert r.headers["cache-control"] == "no-store"


def test_page_has_no_inline_script_or_style():
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    for m in re.finditer(r"<script\b([^>]*)>", html):
        assert "src=" in m.group(1)
    assert "<style" not in html and " style=" not in html and not re.search(r"\son\w+=", html)


def test_script_never_uses_innerhtml():
    js = (STATIC / "app.js").read_text(encoding="utf-8")
    assert not re.search(r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(", js)


def test_dashboard_not_in_openapi(client):
    assert not any(p.startswith("/dashboard") for p in client.get("/openapi.json").json()["paths"])
