"""Trang quản trị của chủ hệ thống (/admin) và API đi kèm. Khác /dashboard, là trang của từng khách.

Dùng ADMIN_DATABASE_URL vì cần đọc dữ liệu của mọi khách; vai trò legal_app không có quyền đó.
"""

from __future__ import annotations

import logging
from datetime import date
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app import admin as ops
from app.api.dashboard import SECURITY_HEADERS
from app.db import connect_admin
from app.errors import ApiError
from app.owner_auth import (
    COOKIE,
    SESSION_HOURS,
    Admin,
    current_admin,
    current_owner,
    end_session,
    guard_request,
    login,
)
from app.plans import PLANS
from app.ratelimit import RateLimiter, enforce, get_rate_limiter

log = logging.getLogger(__name__)
router = APIRouter(tags=["owner"], include_in_schema=False)

# Bản build của web/admin (React). Không sửa tay: sửa ở web/admin rồi chạy `npm run build`.
STATIC = Path(__file__).resolve().parent.parent / "static" / "owner"
ASSET_TYPES = {".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8"}
ASSETS = {p.name: p for p in (STATIC / "assets").glob("*") if p.suffix in ASSET_TYPES}
API = "/v1/admin"
LOGIN_PER_IP_PER_MINUTE = 5
LOGIN_TOTAL_PER_MINUTE = 20
MAX_ROWS = 200


@router.get("/admin")
def page() -> FileResponse:
    return FileResponse(STATIC / "index.html", media_type="text/html; charset=utf-8",
                        headers=SECURITY_HEADERS)


@router.get("/admin/assets/{name}")
def asset(name: str) -> FileResponse:
    path = ASSETS.get(name)
    if path is None:
        raise ApiError(404, "not_found", "Không tìm thấy tệp.")
    # Tên tệp có mã băm theo nội dung, bản mới mang tên mới nên trình duyệt được giữ lâu.
    return FileResponse(path, media_type=ASSET_TYPES[path.suffix],
                        headers={**SECURITY_HEADERS, "Cache-Control": "public, max-age=31536000, immutable"})


# ---------------------------------------------------------------- Đăng nhập

class LoginRequest(BaseModel):
    username: str = Field(max_length=100)
    password: str = Field(max_length=200)


@router.post(f"{API}/login")
def do_login(body: LoginRequest, request: Request, response: Response,
             limiter: RateLimiter = Depends(get_rate_limiter)) -> dict:
    guard_request(request)
    client = request.client.host if request.client else "unknown"
    enforce(limiter, (f"admin-login:{client}", LOGIN_PER_IP_PER_MINUTE),
            ("admin-login:all", LOGIN_TOTAL_PER_MINUTE))
    with connect_admin() as conn:
        found = login(conn, body.username, body.password)
        if found:
            _log(conn, found[1], "login")
    if not found:
        log.warning("Đăng nhập quản trị thất bại từ %s", client)
        raise ApiError(401, "wrong_login", "Tên đăng nhập hoặc mật khẩu chưa đúng.")
    token, who = found
    response.set_cookie(COOKIE, token, max_age=SESSION_HOURS * 3600, path=API, httponly=True,
                        samesite="strict", secure=request.url.scheme == "https")
    return _me(who)


@router.post(f"{API}/logout")
def do_logout(request: Request, response: Response) -> dict:
    guard_request(request)
    token = request.cookies.get(COOKIE)
    if token:
        with connect_admin() as conn:
            end_session(conn, token)
    response.delete_cookie(COOKIE, path=API)
    return {"ok": True}


@router.get(f"{API}/me")
def me(who: Admin = Depends(current_admin)) -> dict:
    return _me(who)


def _me(who: Admin) -> dict:
    return {"username": who.username, "role": who.role, "plans": PLANS}


def _log(conn, who: Admin, action: str, target: str = "") -> None:
    conn.execute("INSERT INTO admin_log (username, action, target) VALUES (%s, %s, %s)",
                 (who.username, action, target))


def _run(who: Admin, action: str, work):
    """Chạy một thao tác và ghi nhật ký trong cùng giao dịch. `work(conn)` trả về (kết quả, đối tượng)."""
    with connect_admin() as conn:
        try:
            result, target = work(conn)
        except ValueError as exc:
            raise ApiError(409, "not_possible", str(exc)) from exc
        _log(conn, who, action, target)
    return result


def _tenant_name(conn, tenant_id: UUID) -> str:
    row = conn.execute("SELECT name FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    if row is None:
        raise ApiError(404, "customer_not_found", "Không tìm thấy khách hàng.")
    return row["name"]


# ---------------------------------------------------------------- Xem

@router.get(f"{API}/overview")
def overview(days: int = 30, _: Admin = Depends(current_admin)) -> dict:
    days = max(1, min(days, 365))
    with connect_admin() as conn:
        todo = conn.execute(
            "SELECT (SELECT count(*) FROM signup_requests WHERE status = 'pending') AS signups, "
            "(SELECT count(*) FROM plan_requests WHERE status = 'pending') AS plan_requests, "
            "(SELECT count(*) FROM invoices WHERE status = 'unpaid') AS unpaid, "
            "(SELECT count(*) FROM invoices WHERE status = 'unpaid' AND due_on < current_date) AS overdue"
        ).fetchone()
        rows = conn.execute(
            "SELECT created_at::date AS day, status, count(*) AS n, "
            "count(*) FILTER (WHERE feedback = 1) AS helpful, "
            "count(*) FILTER (WHERE feedback = -1) AS unhelpful "
            "FROM request_log WHERE created_at >= now() - make_interval(days => %s) "
            "GROUP BY 1, 2 ORDER BY 1, 2", (days,)).fetchall()
        top = conn.execute(
            "SELECT t.name, count(*) AS n, count(*) FILTER (WHERE r.status = 'answered') AS answered, "
            "round(avg(r.latency_ms))::int AS avg_ms FROM request_log r JOIN tenants t ON t.id = r.tenant_id "
            "WHERE r.created_at >= now() - make_interval(days => %s) "
            "GROUP BY t.id, t.name ORDER BY n DESC, t.name LIMIT 10", (days,)).fetchall()
    return {"todo": todo, "days": days, "top": top,
            "rows": [{**r, "day": r["day"].isoformat()} for r in rows]}


@router.get(f"{API}/signups")
def signups(_: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        rows = conn.execute(
            "SELECT id::text AS id, org_name, contact_name, email, phone, website, fields, note, status, "
            "created_at FROM signup_requests ORDER BY status <> 'pending', created_at DESC LIMIT %s",
            (MAX_ROWS,)).fetchall()
        names = {r["code"]: r["name"] for r in conn.execute("SELECT code, name FROM fields")}
    return {"signups": [{**r, "fields": [names.get(f, f) for f in r["fields"]]} for r in rows]}


@router.get(f"{API}/customers")
def customers(_: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        rows = conn.execute(
            "SELECT t.id::text AS id, t.name, t.status, t.plan, t.created_at, "
            "s.contact_name, s.email, s.phone, "
            "(SELECT plan FROM plan_requests p WHERE p.tenant_id = t.id AND p.status = 'pending') "
            "AS requested_plan, "
            "EXISTS (SELECT 1 FROM invoices i JOIN plan_requests p ON p.tenant_id = i.tenant_id "
            "  AND p.plan = i.plan AND p.status = 'pending' "
            "  WHERE i.tenant_id = t.id AND i.status = 'unpaid') AS request_billed, "
            "COALESCE((SELECT json_agg(json_build_object('id', k.id, 'kind', k.kind, 'prefix', k.prefix, "
            "  'label', k.label, 'created_at', k.created_at, 'last_used_at', k.last_used_at, "
            "  'revoked_at', k.revoked_at) ORDER BY k.revoked_at IS NOT NULL, k.created_at) "
            "  FROM api_keys k WHERE k.tenant_id = t.id), '[]') AS keys, "
            "ARRAY(SELECT origin FROM tenant_origins o WHERE o.tenant_id = t.id ORDER BY origin) AS origins, "
            "u.n AS requests_30d, u.answered AS answered_30d, u.last_at AS last_request_at, "
            "ARRAY(SELECT count(r.id)::int FROM generate_series(current_date - 29, current_date, '1 day') d "
            "  LEFT JOIN request_log r ON r.tenant_id = t.id AND r.created_at >= d "
            "  AND r.created_at < d + interval '1 day' GROUP BY d ORDER BY d) AS daily "
            "FROM tenants t "
            "LEFT JOIN LATERAL (SELECT contact_name, email, phone FROM signup_requests "
            "  WHERE tenant_id = t.id ORDER BY created_at DESC LIMIT 1) s ON true "
            "LEFT JOIN LATERAL ("
            "  SELECT count(*) FILTER (WHERE created_at >= now() - interval '30 days') AS n, "
            "  count(*) FILTER (WHERE created_at >= now() - interval '30 days' "
            "    AND status = 'answered') AS answered, "
            "  max(created_at) AS last_at FROM request_log WHERE tenant_id = t.id) u ON true "
            "ORDER BY t.created_at DESC").fetchall()
    return {"customers": rows}


@router.get(f"{API}/invoices")
def invoices(_: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        rows = conn.execute(
            "SELECT i.code, i.plan, i.amount_vnd, i.status, i.due_on, i.paid_at, i.created_at, "
            "i.due_on < current_date AS overdue, t.name AS customer "
            "FROM invoices i JOIN tenants t ON t.id = i.tenant_id "
            "ORDER BY i.status <> 'unpaid', i.created_at DESC LIMIT %s", (MAX_ROWS,)).fetchall()
    return {"invoices": rows}


@router.get(f"{API}/log")
def activity(_: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        rows = conn.execute("SELECT username, action, target, created_at FROM admin_log "
                            "ORDER BY id DESC LIMIT 100").fetchall()
    return {"log": rows}


# ---------------------------------------------------------------- Thay đổi (chỉ quyền owner)

class PlanChange(BaseModel):
    plan: str = Field(max_length=50)


class StatusChange(BaseModel):
    status: Literal["active", "suspended"]


class InvoiceCreate(BaseModel):
    customer_id: UUID
    plan: str = Field(max_length=50)
    amount_vnd: int = Field(gt=0, le=1_000_000_000)
    due_on: date


@router.post(f"{API}/signups/{{signup_id}}/approve")
def approve(signup_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    """Tạo khách và trả hai khóa. Khóa chỉ có trong phản hồi này, không lưu và không vào nhật ký."""
    def work(conn):
        out = ops.approve_signup(conn, str(signup_id))
        return {"email": out["email"], "sk": out["sk"], "pk": out["pk"]}, out["email"]
    return _run(who, "approve_signup", work)


@router.post(f"{API}/signups/{{signup_id}}/reject")
def reject(signup_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        ops.reject_signup(conn, str(signup_id))
        row = conn.execute("SELECT email FROM signup_requests WHERE id = %s", (signup_id,)).fetchone()
        return {"ok": True}, row["email"]
    return _run(who, "reject_signup", work)


@router.put(f"{API}/customers/{{tenant_id}}/plan")
def change_plan(tenant_id: UUID, body: PlanChange, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        name = _tenant_name(conn, tenant_id)
        ops.set_plan(conn, str(tenant_id), body.plan)
        return {"plan": body.plan}, f"{name}: {body.plan}"
    return _run(who, "set_plan", work)


@router.put(f"{API}/customers/{{tenant_id}}/status")
def change_status(tenant_id: UUID, body: StatusChange, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        name = _tenant_name(conn, tenant_id)
        conn.execute("UPDATE tenants SET status = %s WHERE id = %s", (body.status, tenant_id))
        return {"status": body.status}, name
    return _run(who, "suspend" if body.status == "suspended" else "activate", work)


@router.post(f"{API}/customers/{{tenant_id}}/login-key", status_code=201)
def new_login_key(tenant_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    """Khóa đăng nhập mới cho khách làm mất khóa. Khóa cũ vẫn chạy tới khi khách tự thu hồi."""
    def work(conn):
        name = _tenant_name(conn, tenant_id)
        return {"sk": ops.create_key(conn, str(tenant_id), "sk", "cấp lại từ trang quản trị")}, name
    return _run(who, "new_login_key", work)


@router.post(f"{API}/customers/{{tenant_id}}/keys/{{key_id}}/revoke")
def revoke_key(tenant_id: UUID, key_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    """Thu hồi ngay một khóa của khách, ví dụ khi khóa bị lộ mà khách không tự làm được."""
    def work(conn):
        name = _tenant_name(conn, tenant_id)
        row = conn.execute("UPDATE api_keys SET revoked_at = now() WHERE id = %s AND tenant_id = %s "
                           "AND revoked_at IS NULL RETURNING prefix", (key_id, tenant_id)).fetchone()
        if row is None:
            raise ValueError("Không tìm thấy khóa, hoặc khóa đã bị thu hồi.")
        return {"ok": True}, f"{row['prefix']}…, {name}"
    return _run(who, "revoke_key", work)


@router.post(f"{API}/invoices", status_code=201)
def new_invoice(body: InvoiceCreate, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        name = _tenant_name(conn, body.customer_id)
        code = ops.create_invoice(conn, str(body.customer_id), body.plan, body.amount_vnd, body.due_on)
        return {"code": code}, f"{code}, {name}"
    return _run(who, "create_invoice", work)


@router.post(f"{API}/invoices/{{code}}/paid")
def paid(code: str, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        ops.mark_paid(conn, code)
        return {"ok": True}, code
    return _run(who, "mark_paid", work)


@router.post(f"{API}/invoices/{{code}}/void")
def void(code: str, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        ops.void_invoice(conn, code)
        return {"ok": True}, code
    return _run(who, "void_invoice", work)
