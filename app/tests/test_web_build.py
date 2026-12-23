"""Trang đối tác (/dashboard) và trang chủ hệ thống (/admin): bản build phục vụ với CSP chặt, không chèn HTML thô,
và khớp với mã nguồn ở web/."""

import hashlib
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
PAGES = {"/dashboard": ROOT / "app/static/dashboard", "/admin": ROOT / "app/static/owner"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("APP_SECRET_KEY", "test-secret")
    monkeypatch.setenv("DATABASE_URL", "postgresql://x:x@localhost:1/x")
    monkeypatch.setenv("ADMIN_DATABASE_URL", "postgresql://x:x@localhost:1/x")
    from app.config import get_settings
    get_settings.cache_clear()
    yield TestClient(create_app())
    get_settings.cache_clear()


@pytest.mark.parametrize("page", PAGES)
def test_page_and_assets_are_strict(client, page):
    html = (PAGES[page] / "index.html").read_text(encoding="utf-8")
    assets = re.findall(rf'"({page}/assets/[^"]+)"', html)
    assert {a.rsplit(".", 1)[1] for a in assets} == {"js", "css"}
    for path in (page, *assets):
        r = client.get(path)
        csp = r.headers["content-security-policy"]
        assert r.status_code == 200
        assert "default-src 'none'" in csp and "frame-ancestors 'none'" in csp and "'unsafe-" not in csp
        assert r.headers["x-frame-options"] == "DENY" and r.headers["referrer-policy"] == "no-referrer"
        assert ("immutable" if path != page else "no-store") in r.headers["cache-control"]
    sub = client.get(f"{page}/muc-bat-ky")
    assert sub.text == html and sub.headers["content-security-policy"] == client.get(page).headers["content-security-policy"]
    for path in ("assets/khong-co.js", "assets/..%2Findex.html", "source.sha256"):
        assert client.get(f"{page}/{path}").status_code == 404
    assert all("src=" in m for m in re.findall(r"<script\b([^>]*)>", html))
    assert "<style" not in html and " style=" not in html and not re.search(r"\son\w+=", html)


def test_pages_not_in_openapi(client):
    assert not any(p.startswith(tuple(PAGES)) or "admin" in p for p in client.get("/openapi.json").json()["paths"])


def _sources():
    return [f for f in (WEB / "src").rglob("*") if f.is_file() and ".test." not in f.name]


def test_source_never_injects_html():
    for f in _sources():
        assert not re.search(r"dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(",
                             f.read_text(encoding="utf-8")), f.name


@pytest.mark.parametrize("static", PAGES.values(), ids=PAGES)
def test_build_matches_the_source(static):
    """Sửa web/ mà quên `npm run build` thì trang đang phục vụ vẫn là bản cũ. Cách tính: web/vite.config.ts."""
    files = [f.relative_to(WEB).as_posix() for f in _sources()]
    files += ["package-lock.json", "vite.config.ts", "../app/static/brand/brand.css"]
    h = hashlib.sha256()
    for f in sorted(files):
        h.update(f"{f}\n".encode() + (WEB / f).read_bytes().replace(b"\r\n", b"\n"))
    assert h.hexdigest() == (static / "source.sha256").read_text().strip(), "Chạy `npm run build` trong web/."
