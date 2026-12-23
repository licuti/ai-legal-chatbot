"""Trang quản trị cho đối tác (tĩnh, cùng nguồn với API). Đăng nhập bằng khóa bí mật sk_ qua /v1/tenant.

Trang giữ khóa sk_ trong sessionStorage nên áp CSP chặt: chỉ script/style của chính máy chủ, không inline,
không nhúng khung, không gửi Referer.
"""

from __future__ import annotations

import re
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.errors import ApiError

router = APIRouter(tags=["dashboard"], include_in_schema=False)

# Bản build của web/ (React). Không sửa tay: sửa ở web/src rồi chạy `npm run build` trong web/.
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


ASSET_TYPES = {".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8"}


def list_assets(static: Path) -> dict[str, Path]:
    return {p.name: p for p in (static / "assets").glob("*") if p.suffix in ASSET_TYPES}


def page_response(static: Path, view: str = "") -> FileResponse:
    """Mỗi mục của trang có địa chỉ riêng (/admin/thong-ke) nhưng cùng một tệp; mục nào do trang tự chọn."""
    if not re.fullmatch(r"[a-z-]*", view):
        raise ApiError(404, "not_found", "Không tìm thấy trang.")
    return FileResponse(static / "index.html", media_type="text/html; charset=utf-8",
                        headers=SECURITY_HEADERS)


def asset_response(assets: dict[str, Path], name: str) -> FileResponse:
    path = assets.get(name)
    if path is None:
        raise ApiError(404, "not_found", "Không tìm thấy tệp.")
    # Tên tệp có mã băm theo nội dung, bản mới mang tên mới nên trình duyệt được giữ lâu.
    return FileResponse(path, media_type=ASSET_TYPES[path.suffix],
                        headers={**SECURITY_HEADERS, "Cache-Control": "public, max-age=31536000, immutable"})


ASSETS = list_assets(STATIC)


@router.get("/dashboard")
def page() -> FileResponse:
    return page_response(STATIC)


@router.get("/dashboard/{view}")
def view_page(view: str) -> FileResponse:
    return page_response(STATIC, view)


@router.get("/dashboard/assets/{name}")
def asset(name: str) -> FileResponse:
    return asset_response(ASSETS, name)
