"""API tự phục vụ cho tenant (xác thực bằng khóa bí mật sk_): cấu hình, lĩnh vực, domain, khóa, thống kê."""

from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.admin import create_key
from app.auth import Principal, authenticate
from app.db import connect
from app.errors import ApiError
from app.origins import normalize_origin
from app.plans import CUSTOM_VOICE, has_feature
from app.quota import require_feature

router = APIRouter(prefix="/v1/tenant", tags=["tenant"])

MAX_KEYS_PER_TENANT = 20
MAX_ORIGINS_PER_TENANT = 50


class ConfigUpdate(BaseModel):
    tone: str | None = Field(default=None, min_length=3, max_length=200)
    disclaimer: str | None = Field(default=None, max_length=500)
    handoff: dict[str, str] | None = None


class FieldsUpdate(BaseModel):
    fields: list[str] = Field(min_length=1, max_length=20)


class OriginCreate(BaseModel):
    origin: str = Field(max_length=255)


class KeyCreate(BaseModel):
    kind: Literal["pk", "sk"]
    label: str = Field(default="", max_length=100)


def _single_line(text: str) -> str:
    return " ".join(text.split())


@router.get("")
def get_tenant(principal: Principal = Depends(authenticate)) -> dict:
    with connect(principal.tenant_id) as conn:
        t = conn.execute("SELECT id::text AS id, name, status FROM tenants WHERE id = %s",
                         (principal.tenant_id,)).fetchone()
        cfg = conn.execute("SELECT tone, disclaimer, handoff FROM tenant_configs WHERE tenant_id = %s",
                           (principal.tenant_id,)).fetchone() or {}
        enabled = {r["field_code"] for r in conn.execute(
            "SELECT field_code FROM tenant_fields WHERE tenant_id = %s", (principal.tenant_id,)).fetchall()}
        fields = conn.execute("SELECT code, name, status FROM fields ORDER BY code").fetchall()
        origins = [r["origin"] for r in conn.execute(
            "SELECT origin FROM tenant_origins WHERE tenant_id = %s ORDER BY origin", (principal.tenant_id,))]
    return {
        **t,
        "can_customize": has_feature(principal.plan, CUSTOM_VOICE),
        "config": {"tone": cfg.get("tone"), "disclaimer": cfg.get("disclaimer"),
                   "handoff": cfg.get("handoff") or {}},
        "fields": [{**f, "enabled": f["code"] in enabled} for f in fields],
        "origins": origins,
    }


@router.put("/config")
def update_config(body: ConfigUpdate, principal: Principal = Depends(authenticate)) -> dict:
    """Chỉ đổi phong thái, câu miễn trừ và kênh chuyển người thật; không đổi được quy tắc nền tảng.

    Gói không có tính năng này vẫn giữ và xóa được cấu hình cũ (ví dụ sau khi hạ gói), chỉ không đặt được mới.
    """
    changes: dict[str, object] = {}
    if body.tone is not None:
        changes["tone"] = _single_line(body.tone)
    if body.disclaimer is not None:
        changes["disclaimer"] = _single_line(body.disclaimer) or None
    if body.handoff is not None:
        if len(body.handoff) > 10 or any(len(k) > 50 or len(v) > 300 for k, v in body.handoff.items()):
            raise ApiError(422, "invalid_handoff", "Cấu hình chuyển người thật quá dài.")
        changes["handoff"] = body.handoff
    if not changes:
        raise ApiError(422, "nothing_to_update", "Không có trường nào để cập nhật.")
    with connect(principal.tenant_id) as conn:
        if not has_feature(principal.plan, CUSTOM_VOICE):
            current = conn.execute(
                "SELECT tone, disclaimer, handoff FROM tenant_configs WHERE tenant_id = %s",
                (principal.tenant_id,)).fetchone()
            if any(value and value != current[column] for column, value in changes.items()):
                require_feature(principal.plan, CUSTOM_VOICE, "Phong thái, câu miễn trừ, kênh liên hệ riêng")
        for column, value in changes.items():
            if column == "handoff":
                conn.execute("UPDATE tenant_configs SET handoff = %s::jsonb WHERE tenant_id = %s",
                             (json.dumps(value, ensure_ascii=False), principal.tenant_id))
            else:
                conn.execute(f"UPDATE tenant_configs SET {column} = %s WHERE tenant_id = %s",  # noqa: S608
                             (value, principal.tenant_id))
    return get_tenant(principal)["config"]


@router.put("/fields")
def update_fields(body: FieldsUpdate, principal: Principal = Depends(authenticate)) -> dict:
    wanted = sorted(set(body.fields))
    with connect(principal.tenant_id) as conn:
        rows = conn.execute("SELECT code, status FROM fields WHERE code = ANY(%s)", (wanted,)).fetchall()
        status = {r["code"]: r["status"] for r in rows}
        for code in wanted:
            if code not in status:
                raise ApiError(422, "unknown_field", f"Lĩnh vực không tồn tại: {code}.")
            if status[code] == "not_available":
                raise ApiError(422, "field_not_available", f"Lĩnh vực '{code}' chưa mở.")
        conn.execute("DELETE FROM tenant_fields WHERE tenant_id = %s", (principal.tenant_id,))
        for code in wanted:
            conn.execute("INSERT INTO tenant_fields (tenant_id, field_code) VALUES (%s, %s)",
                         (principal.tenant_id, code))
    return {"fields": wanted}


@router.post("/origins", status_code=201)
def add_origin(body: OriginCreate, principal: Principal = Depends(authenticate)) -> dict:
    origin = normalize_origin(body.origin)
    if origin is None:
        raise ApiError(422, "invalid_origin",
                       "Origin phải có dạng https://ten-mien.vn (có thể kèm cổng, không kèm đường dẫn).")
    with connect(principal.tenant_id) as conn:
        count = conn.execute("SELECT count(*) AS n FROM tenant_origins WHERE tenant_id = %s",
                             (principal.tenant_id,)).fetchone()["n"]
        if count >= MAX_ORIGINS_PER_TENANT:
            raise ApiError(409, "too_many_origins", f"Tối đa {MAX_ORIGINS_PER_TENANT} domain.")
        conn.execute("INSERT INTO tenant_origins (tenant_id, origin) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                     (principal.tenant_id, origin))
    return {"origin": origin}


@router.delete("/origins")
def remove_origin(origin: str, principal: Principal = Depends(authenticate)) -> dict:
    normalized = normalize_origin(origin)
    if normalized is None:
        raise ApiError(422, "invalid_origin", "Origin không hợp lệ.")
    with connect(principal.tenant_id) as conn:
        conn.execute("DELETE FROM tenant_origins WHERE tenant_id = %s AND origin = %s",
                     (principal.tenant_id, normalized))
    return {"removed": normalized}


@router.get("/keys")
def list_keys(principal: Principal = Depends(authenticate)) -> dict:
    with connect() as conn:
        rows = conn.execute(
            "SELECT id::text AS id, kind, prefix, label, created_at, revoked_at, last_used_at "
            "FROM api_keys WHERE tenant_id = %s ORDER BY created_at", (principal.tenant_id,)).fetchall()
    return {"keys": [{**r, "current": r["id"] == principal.key_id} for r in rows]}


@router.post("/keys", status_code=201)
def new_key(body: KeyCreate, principal: Principal = Depends(authenticate)) -> dict:
    with connect() as conn:
        active = conn.execute(
            "SELECT count(*) AS n FROM api_keys WHERE tenant_id = %s AND revoked_at IS NULL",
            (principal.tenant_id,),
        ).fetchone()["n"]
        if active >= MAX_KEYS_PER_TENANT:
            raise ApiError(409, "too_many_keys", f"Tối đa {MAX_KEYS_PER_TENANT} khóa đang hoạt động.")
        key = create_key(conn, principal.tenant_id, body.kind, _single_line(body.label))
    return {"key": key, "kind": body.kind, "note": "Khóa chỉ hiển thị một lần, hãy lưu lại ngay."}


@router.delete("/keys/{key_id}")
def revoke_key(key_id: str, principal: Principal = Depends(authenticate)) -> dict:
    if key_id == principal.key_id:
        raise ApiError(409, "cannot_revoke_current_key",
                       "Không thể thu hồi khóa đang dùng để gọi API; hãy dùng khóa khác.")
    with connect() as conn:
        try:
            row = conn.execute(
                "UPDATE api_keys SET revoked_at = now() "
                "WHERE id = %s AND tenant_id = %s AND revoked_at IS NULL RETURNING id::text AS id",
                (key_id, principal.tenant_id)).fetchone()
        except Exception as exc:  # id không phải UUID hợp lệ
            raise ApiError(404, "key_not_found", "Không tìm thấy khóa.") from exc
    if row is None:
        raise ApiError(404, "key_not_found", "Không tìm thấy khóa (hoặc đã thu hồi).")
    return {"revoked": row["id"]}


@router.get("/usage")
def usage(days: int = 30, principal: Principal = Depends(authenticate)) -> dict:
    days = max(1, min(days, 365))
    with connect(principal.tenant_id) as conn:
        rows = conn.execute(
            "SELECT created_at::date AS day, status, count(*) AS n, round(avg(latency_ms))::int AS avg_ms, "
            "count(*) FILTER (WHERE feedback = 1) AS helpful, "
            "count(*) FILTER (WHERE feedback = -1) AS unhelpful "
            "FROM request_log WHERE tenant_id = %s AND created_at >= now() - make_interval(days => %s) "
            "GROUP BY 1, 2 ORDER BY 1, 2", (principal.tenant_id, days)).fetchall()
        reasons = conn.execute(
            "SELECT created_at::date AS day, coalesce(feedback_reason, 'none') AS reason, count(*) AS n "
            "FROM request_log WHERE tenant_id = %s AND feedback = -1 "
            "AND created_at >= now() - make_interval(days => %s) "
            "GROUP BY 1, 2 ORDER BY 1, 2", (principal.tenant_id, days)).fetchall()
    return {"days": days, "rows": [{**r, "day": r["day"].isoformat()} for r in rows],
            "reasons": [{**r, "day": r["day"].isoformat()} for r in reasons]}
