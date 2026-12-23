"""Trang công khai: tệp tĩnh có CSP chặt, không inline, không chèn HTML."""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

STATIC = Path(__file__).resolve().parents[1] / "static" / "site"


@pytest.mark.parametrize("path,ctype", [("/", "text/html"), ("/dang-ky", "text/html"), ("/dieu-khoan", "text/html"),
                                        ("/site/site.css", "text/css"), ("/site/site.js", "javascript"),
                                        ("/site/landing.js", "javascript")])
def test_pages_served_with_csp(path, ctype):
    r = TestClient(create_app()).get(path)
    assert r.status_code == 200 and ctype in r.headers["content-type"]
    csp = r.headers["content-security-policy"]
    assert "default-src 'none'" in csp and "'unsafe-inline'" not in csp


@pytest.mark.parametrize("page", sorted(STATIC.glob("*.html")), ids=lambda p: p.name)
def test_pages_have_no_inline_code(page):
    html = page.read_text(encoding="utf-8")
    assert all("src=" in m for m in re.findall(r"<script\b([^>]*)>", html))
    assert "<style" not in html and " style=" not in html and not re.search(r"\son\w+=", html)


@pytest.mark.parametrize("name", ["site.js", "landing.js"])
def test_script_never_injects_html(name):
    js = (STATIC / name).read_text(encoding="utf-8")
    assert not re.search(r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(", js)


def test_every_local_file_the_pages_use_is_served():
    c = TestClient(create_app())
    pages = [*STATIC.glob("*.html"), STATIC.parent / "dashboard" / "index.html", STATIC.parent / "owner" / "index.html"]
    urls = {u for p in pages for u in re.findall(r'(?:src|href)="(/[^"#]+)', p.read_text(encoding="utf-8"))}
    urls |= set(re.findall(r"url\([\"']?(/[^\"')]+)", (STATIC.parent / "brand" / "brand.css").read_text(encoding="utf-8")))
    urls |= set(re.findall(r"url\([\"']?(/[^\"')]+)", (STATIC / "site.css").read_text(encoding="utf-8")))
    assert any(u.endswith(".webp") for u in urls) and any(u.endswith(".woff2") for u in urls)
    urls -= {"/admin"}  # tắt khi thiếu ADMIN_DATABASE_URL, kiểm ở test_owner_admin
    bad = [u for u in urls if not u.startswith("/admin/") and c.get(u).status_code != 200]
    assert not bad


def test_icons_exist():
    sprite = (STATIC.parent / "brand" / "icons.svg").read_text(encoding="utf-8")
    ids = set(re.findall(r'<symbol id="([^"]+)"', sprite))
    used = set()
    for p in STATIC.parent.rglob("*.html"):
        used |= set(re.findall(r"icons\.svg#([\w-]+)", p.read_text(encoding="utf-8")))
    assert used and used <= ids


def test_brand_files_are_whitelisted_and_shared():
    c = TestClient(create_app())
    r = c.get("/brand/brand.css")
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "*"
    assert c.get("/favicon.ico").headers["content-type"].startswith("image/svg")
    for path in ("/brand/OFL-literata.txt", "/brand/..%2Fwidget.js", "/site/img/NGUON.md", "/site/img/khong-co.webp"):
        assert c.get(path).status_code == 404
