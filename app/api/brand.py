"""Tệp nhận diện dùng chung: phông chữ, logo, biểu tượng (app/static/brand)."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.errors import ApiError

router = APIRouter(include_in_schema=False)

STATIC = Path(__file__).resolve().parent.parent / "static" / "brand"
TYPES = {".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2"}
FILES = {p.name: p for p in STATIC.iterdir() if p.suffix in TYPES}


@router.get("/favicon.ico")
def favicon() -> FileResponse:
    return brand_file("logo.svg")


@router.get("/brand/{name}")
def brand_file(name: str) -> FileResponse:
    path = FILES.get(name)
    if path is None:
        raise ApiError(404, "not_found", "Không tìm thấy tệp.")
    # Widget chạy trên trang web khác nên phông cần cho phép tải khác nguồn.
    return FileResponse(path, media_type=TYPES[path.suffix], headers={
        "Cache-Control": f"public, max-age={2592000 if path.suffix == '.woff2' else 300}",
        "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*"})
