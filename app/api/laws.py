"""API văn bản luật của trang /admin: tải lên, rà soát, duyệt, đưa vào sử dụng (xem app/laws.py)."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app import law_review, laws
from app.api.dashboard import SECURITY_HEADERS
from app.api.owner import API as ADMIN_API
from app.api.owner import STATIC, _log
from app.db import connect_admin
from app.errors import ApiError
from app.owner_auth import Admin, current_admin, current_owner

router = APIRouter(tags=["owner"], include_in_schema=False)
API = f"{ADMIN_API}/laws"


@router.get("/admin/laws.js")
def script() -> FileResponse:
    return FileResponse(
        STATIC / "laws.js", media_type="application/javascript; charset=utf-8", headers=SECURITY_HEADERS
    )


@router.get("/admin/laws.css")
def styles() -> FileResponse:
    return FileResponse(STATIC / "laws.css", media_type="text/css; charset=utf-8", headers=SECURITY_HEADERS)


def _run(who: Admin, action: str, work):
    """Chạy một thao tác và ghi nhật ký trong cùng giao dịch. `work(conn)` trả về (kết quả, đối tượng)."""
    with connect_admin() as conn:
        try:
            result, target = work(conn)
        except LookupError as exc:
            raise ApiError(404, "not_found", str(exc)) from exc
        except ValueError as exc:
            raise ApiError(409, "not_possible", str(exc)) from exc
        _log(conn, who, action, target)
    return result


def _detail(conn, upload_id) -> dict:
    up = laws.get_upload(conn, upload_id)
    running = laws.is_running(conn, up)
    up["review_status"] = (
        "partial" if up["review_status"] == "running" and not running else up["review_status"]
    )
    up.pop("review_beat")
    versions = conn.execute(
        "SELECT effective_from, effective_to FROM documents WHERE doc_number = %s "
        "AND id IS DISTINCT FROM %s ORDER BY effective_from",
        (up["doc_number"], up["document_id"]),
    ).fetchall()
    findings = conn.execute(
        "SELECT id, source, level, kind, article, quote, suggestion, reason FROM law_findings "
        "WHERE upload_id = %s AND status = 'open' ORDER BY array_position(ARRAY['must','check','safe'], "
        "level), id",
        (upload_id,),
    ).fetchall()
    for f in findings:
        f["can_accept"] = (
            bool(f["suggestion"]) and laws.suggestion_level(f["quote"], f["suggestion"]) != "blocked"
        )
    return {**up, "findings": findings, "other_versions": versions}


# ---------------------------------------------------------------- Xem


@router.get(API)
def index(_: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        documents = conn.execute(
            "SELECT d.id, d.doc_number, d.title, d.effective_from, d.effective_to, d.source_quality, "
            "(SELECT count(DISTINCT article) FROM chunks c WHERE c.document_id = d.id) AS articles, "
            "ARRAY(SELECT f.name FROM document_fields x JOIN fields f ON f.code = x.field_code "
            "  WHERE x.document_id = d.id ORDER BY f.name) AS fields, "
            "(SELECT u.id::text FROM law_uploads u WHERE u.document_id = d.id LIMIT 1) AS upload_id "
            "FROM documents d ORDER BY d.title, d.effective_from DESC"
        ).fetchall()
        drafts = conn.execute(
            "SELECT u.id::text AS id, u.filename, u.title, u.doc_number, u.review_status, u.uploaded_by, "
            "u.created_at, (SELECT count(*) FROM law_findings f WHERE f.upload_id = u.id AND f.status = "
            "'open') "
            "AS open_findings FROM law_uploads u WHERE u.status = 'draft' ORDER BY u.created_at DESC"
        ).fetchall()
        fields = conn.execute("SELECT code, name, status FROM fields ORDER BY name").fetchall()
    return {
        "documents": documents,
        "drafts": drafts,
        "fields": fields,
        "doc_types": [{"code": c, "name": n} for c, (n, _level) in laws.DOC_TYPES.items()],
    }


@router.get(f"{API}/uploads/{{upload_id}}")
def detail(upload_id: UUID, _: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        try:
            return _detail(conn, upload_id)
        except LookupError as exc:
            raise ApiError(404, "not_found", str(exc)) from exc


@router.get(f"{API}/uploads/{{upload_id}}/file")
def original(upload_id: UUID, _: Admin = Depends(current_admin)) -> Response:
    """File gốc để đối chiếu. Luôn tải về, không mở trong trang: file HTML tải lên có thể chứa script."""
    with connect_admin() as conn:
        row = conn.execute(
            "SELECT filename, file_bytes FROM law_uploads WHERE id = %s", (upload_id,)
        ).fetchone()
    if row is None:
        raise ApiError(404, "not_found", "Không tìm thấy văn bản.")
    return Response(
        bytes(row["file_bytes"]),
        media_type="application/octet-stream",
        headers={
            **SECURITY_HEADERS,
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(row['filename'])}",
        },
    )


# ---------------------------------------------------------------- Thay đổi (chỉ quyền owner)


class Metadata(BaseModel):
    doc_number: str = Field(max_length=50)
    title: str = Field(max_length=300)
    doc_type: str = Field(max_length=20)
    effective_from: date | None = None
    fields: list[str] = Field(max_length=20)
    source_url: str = Field(default="", max_length=500)
    source_quality: Literal["official_text", "ocr_unverified"] = "official_text"


class ArticleEdit(BaseModel):
    article: str = Field(max_length=10)
    text: str = Field(max_length=laws.MAX_ARTICLE_CHARS)


class Publish(BaseModel):
    accept_open: bool = False


class EndDate(BaseModel):
    effective_to: date | None


@router.post(f"{API}/uploads", status_code=201)
async def upload(request: Request, filename: str = "", who: Admin = Depends(current_owner)) -> dict:
    """Thân yêu cầu là nội dung file (không dùng multipart, để không thêm thư viện)."""
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > laws.MAX_FILE_BYTES:
            raise ApiError(413, "file_too_large", "File lớn hơn 20 MB.")
    name = Path(filename.replace("\\", "/")).name

    def work(conn):
        return {"id": laws.create_upload(conn, name, bytes(data), who.username)}, name

    return await run_in_threadpool(_run, who, "upload_law", work)


@router.put(f"{API}/uploads/{{upload_id}}")
def save_metadata(upload_id: UUID, body: Metadata, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        laws.update_metadata(conn, upload_id, body.model_dump())
        return _detail(conn, upload_id), body.title or body.doc_number

    return _run(who, "edit_law", work)


@router.put(f"{API}/uploads/{{upload_id}}/articles/{{position}}")
def save_article(
    upload_id: UUID, position: int, body: ArticleEdit, who: Admin = Depends(current_owner)
) -> dict:
    def work(conn):
        laws.edit_article(conn, upload_id, position, body.article, body.text)
        out = _detail(conn, upload_id)
        return out, f"Điều {body.article}, {out['title'] or out['filename']}"

    return _run(who, "edit_law_article", work)


@router.post(f"{API}/uploads/{{upload_id}}/review", status_code=202)
def review(upload_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        batches = law_review.start(conn, upload_id)
        return batches, laws.get_upload(conn, upload_id)["filename"]

    batches = _run(who, "review_law", work)
    law_review.launch(upload_id, batches)
    return {"total": len(batches)}


@router.post(f"{API}/uploads/{{upload_id}}/accept-safe")
def accept_safe(upload_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        n = laws.accept_safe(conn, upload_id)
        out = _detail(conn, upload_id)
        return {**out, "accepted": n}, f"{n} chỗ, {out['title'] or out['filename']}"

    return _run(who, "fix_law_marks", work)


@router.post(f"{API}/findings/{{finding_id}}/accept")
def accept(finding_id: int, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        out = _detail(conn, laws.accept_finding(conn, finding_id))
        return out, out["title"] or out["filename"]

    return _run(who, "accept_law_fix", work)


@router.post(f"{API}/findings/{{finding_id}}/dismiss")
def dismiss(finding_id: int, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        upload_id, target = laws.dismiss_finding(conn, finding_id)
        out = _detail(conn, upload_id)
        return out, f"{target}, {out['title'] or out['filename']}"

    return _run(who, "dismiss_law_finding", work)


@router.post(f"{API}/uploads/{{upload_id}}/publish")
def publish(upload_id: UUID, body: Publish, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        label = laws.publish(conn, upload_id, body.accept_open)
        return {"ok": True}, label

    return _run(who, "publish_law", work)


@router.post(f"{API}/uploads/{{upload_id}}/unpublish")
def unpublish(upload_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    return _run(who, "unpublish_law", lambda conn: ({"ok": True}, laws.unpublish(conn, upload_id)))


@router.delete(f"{API}/uploads/{{upload_id}}")
def delete(upload_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    return _run(who, "delete_law_draft", lambda conn: ({"ok": True}, laws.delete_upload(conn, upload_id)))


@router.put(f"{API}/documents/{{document_id}}/end")
def set_end(document_id: int, body: EndDate, who: Admin = Depends(current_owner)) -> dict:
    return _run(
        who, "end_law", lambda conn: ({"ok": True}, laws.set_end(conn, document_id, body.effective_to))
    )
