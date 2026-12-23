"""Trang quản trị cho đối tác (tĩnh, cùng nguồn với API). Đăng nhập bằng khóa bí mật sk_ qua /v1/tenant.

Trang giữ khóa sk_ trong sessionStorage nên áp CSP chặt: chỉ script/style của chính máy chủ, không inline,
không nhúng khung, không gửi Referer.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

router = APIRouter(tags=["dashboard"], include_in_schema=False)

STATIC = Path(__file__).resolve().parent.parent / "static" / "dashboard"
SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
        "img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    ),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}


def _file(name: str, media_type: str) -> FileResponse:
    return FileResponse(STATIC / name, media_type=media_type, headers=SECURITY_HEADERS)


@router.get("/dashboard")
def page() -> FileResponse:
    return _file("index.html", "text/html; charset=utf-8")


@router.get("/dashboard/app.js")
def script() -> FileResponse:
    return _file("app.js", "application/javascript; charset=utf-8")


@router.get("/dashboard/common.js")
def common() -> FileResponse:
    return _file("common.js", "application/javascript; charset=utf-8")


@router.get("/dashboard/app.css")
def styles() -> FileResponse:
    return _file("app.css", "text/css; charset=utf-8")
