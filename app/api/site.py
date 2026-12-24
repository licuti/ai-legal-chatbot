"""Trang công khai (giới thiệu, đăng ký, điều khoản) và API đi kèm. Trang tĩnh, CSP chặt như dashboard."""

from __future__ import annotations

import re
from pathlib import Path

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from app.api.dashboard import SECURITY_HEADERS
from app.config import Settings, get_settings
from app.db import connect
from app.errors import ApiError
from app.origins import normalize_origin
from app.plans import PRICES_PROVISIONAL, public_plans
from app.ratelimit import RateLimiter, enforce, get_rate_limiter

router = APIRouter(tags=["site"])

STATIC = Path(__file__).resolve().parent.parent / "static" / "site"
IMAGES = {p.name: p for p in (STATIC / "img").glob("*.webp")}
HEADERS = {**SECURITY_HEADERS, "Cache-Control": "public, max-age=300"}
SIGNUP_PER_IP_PER_MINUTE = 5
SIGNUP_TOTAL_PER_MINUTE = 30
_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_PHONE = re.compile(r"\+?[\d\s().-]{8,20}")


def _file(name: str, media_type: str = "text/html") -> FileResponse:
    return FileResponse(STATIC / name, media_type=f"{media_type}; charset=utf-8", headers=HEADERS)


@router.get("/", include_in_schema=False)
def home() -> FileResponse:
    return _file("index.html")


@router.get("/dang-ky", include_in_schema=False)
def signup_page() -> FileResponse:
    return _file("dang-ky.html")


@router.get("/dieu-khoan", include_in_schema=False)
def terms_page() -> FileResponse:
    return _file("dieu-khoan.html")


@router.get("/site/site.css", include_in_schema=False)
def styles() -> FileResponse:
    return _file("site.css", "text/css")


@router.get("/site/site.js", include_in_schema=False)
def script() -> FileResponse:
    return _file("site.js", "application/javascript")


@router.get("/site/landing.js", include_in_schema=False)
def landing_script() -> FileResponse:
    return _file("landing.js", "application/javascript")


@router.get("/site/img/{name}", include_in_schema=False)
def image(name: str) -> FileResponse:
    path = IMAGES.get(name)
    if path is None:
        raise ApiError(404, "not_found", "Không tìm thấy ảnh.")
    return FileResponse(path, media_type=f"image/{path.suffix[1:]}",
                        headers={**HEADERS, "Cache-Control": "public, max-age=86400"})


@router.get("/v1/site")
def site_info(settings: Settings = Depends(get_settings)) -> dict:
    """Dữ liệu công khai cho trang giới thiệu: lĩnh vực, gói, khóa pk_ của widget chạy thử (nếu có)."""
    with connect() as conn:
        fields = conn.execute(
            "SELECT code, name, status FROM fields ORDER BY status = 'not_available', code DESC").fetchall()
    demo = settings.public_demo_key
    return {"fields": fields, "plans": public_plans(settings), "prices_provisional": PRICES_PROVISIONAL,
            "demo_key": demo if demo.startswith("pk_") else None}


class SignupRequest(BaseModel):
    org_name: str = Field(min_length=2, max_length=150)
    contact_name: str = Field(min_length=2, max_length=100)
    email: str = Field(max_length=200)
    phone: str = Field(default="", max_length=20)
    website: str = Field(default="", max_length=255)
    fields: list[str] = Field(min_length=1, max_length=20)
    note: str = Field(default="", max_length=1000)
    accept_terms: bool

    @field_validator("org_name", "contact_name", "email", "phone", "website", "note", mode="before")
    @classmethod
    def _single_line(cls, value: object) -> object:
        return " ".join(value.split()) if isinstance(value, str) else value


def _invalid(message: str) -> ApiError:
    return ApiError(422, "invalid_signup", message)


@router.post("/v1/signup", status_code=202)
def signup(body: SignupRequest, request: Request,
           limiter: RateLimiter = Depends(get_rate_limiter)) -> dict:
    """Ghi yêu cầu dùng thử để người vận hành duyệt (`app.admin approve-signup`). Không cấp khóa ngay.

    Email đang có yêu cầu chờ duyệt vẫn nhận cùng một phản hồi, để không lộ ai đã đăng ký.
    """
    client = request.client.host if request.client else "unknown"
    enforce(limiter, (f"signup:{client}", SIGNUP_PER_IP_PER_MINUTE), ("signup:all", SIGNUP_TOTAL_PER_MINUTE))
    if not body.accept_terms:
        raise _invalid("Bạn cần đồng ý với điều khoản để đăng ký.")
    if not _EMAIL.fullmatch(body.email):
        raise _invalid("Email chưa đúng, ví dụ ten@congty.vn.")
    if body.phone and not _PHONE.fullmatch(body.phone):
        raise _invalid("Số điện thoại chưa đúng.")
    website = ""
    if body.website:
        website = normalize_origin(body.website) or ""
        if not website:
            raise _invalid("Địa chỉ trang web cần có dạng https://www.congty.vn, không kèm đường dẫn.")
    with connect() as conn:
        opened = {r["code"] for r in conn.execute("SELECT code FROM fields WHERE status <> 'not_available'")}
        if not set(body.fields) <= opened:
            raise _invalid("Có lĩnh vực chưa mở. Hãy tải lại trang và chọn lại.")
        conn.execute(
            "INSERT INTO signup_requests (org_name, contact_name, email, phone, website, fields, note) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
            (body.org_name, body.contact_name, body.email, body.phone, website, sorted(set(body.fields)),
             body.note))
    return {"received": True}
