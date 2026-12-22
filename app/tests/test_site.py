"""Trang công khai: tệp tĩnh có CSP chặt, không inline, không chèn HTML."""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

STATIC = Path(__file__).resolve().parents[1] / "static" / "site"


@pytest.mark.parametrize("path,ctype", [("/", "text/html"), ("/dang-ky", "text/html"), ("/dieu-khoan", "text/html"),
                                        ("/site/site.css", "text/css"), ("/site/site.js", "javascript")])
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


def test_script_never_injects_html():
    js = (STATIC / "site.js").read_text(encoding="utf-8")
    assert not re.search(r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(", js)
