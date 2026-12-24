"""Khóa API: tạo, băm, xác thực. Khóa gốc chỉ hiện một lần lúc tạo, DB chỉ lưu bản băm."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass

from fastapi import Header

from app.config import get_settings
from app.db import connect
from app.errors import ApiError


def generate_key(kind: str) -> tuple[str, str]:
    """Trả về (khóa đầy đủ, tiền tố hiển thị). kind: 'pk' hoặc 'sk'."""
    if kind not in ("pk", "sk"):
        raise ValueError("kind phải là 'pk' hoặc 'sk'")
    key = f"{kind}_live_{secrets.token_urlsafe(32)}"
    return key, key[:12]


def hash_key(key: str) -> str:
    return hmac.new(get_settings().app_secret_key.encode(), key.encode(), hashlib.sha256).hexdigest()


@dataclass
class Principal:
    tenant_id: str
    key_id: str
    kind: str
    plan: str


def bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ApiError(401, "missing_api_key", "Thiếu header Authorization: Bearer <khóa API>.")
    return authorization[7:].strip()


def lookup_key(key: str) -> Principal:
    """Tìm khóa còn hiệu lực của tenant đang hoạt động; cập nhật thời điểm dùng gần nhất."""
    with connect() as conn:
        row = conn.execute(
            "SELECT k.id, k.tenant_id, k.kind, t.plan FROM api_keys k JOIN tenants t ON t.id = k.tenant_id "
            "WHERE k.key_hash = %s AND k.revoked_at IS NULL AND t.status = 'active'", (hash_key(key),),
        ).fetchone()
        if row is None:
            raise ApiError(401, "invalid_api_key", "Khóa API không hợp lệ hoặc đã bị thu hồi.")
        conn.execute("UPDATE api_keys SET last_used_at = now() WHERE id = %s", (row["id"],))
    return Principal(tenant_id=str(row["tenant_id"]), key_id=str(row["id"]), kind=row["kind"],
                     plan=row["plan"])


def session_plan(tenant_id: str, key_id: str) -> str:
    """Gói hiện tại của tenant, đồng thời chặn token widget mở bằng khóa vừa bị thu hồi."""
    with connect() as conn:
        row = conn.execute(
            "SELECT t.plan FROM api_keys k JOIN tenants t ON t.id = k.tenant_id "
            "WHERE k.id = %s AND t.id = %s AND k.revoked_at IS NULL AND t.status = 'active'",
            (key_id, tenant_id)).fetchone()
    if row is None:
        raise ApiError(401, "invalid_session", "Phiên widget không còn hiệu lực: khóa đã bị thu hồi "
                       "hoặc khách hàng đang tạm ngưng.")
    return row["plan"]


def authenticate(authorization: str | None = Header(default=None)) -> Principal:
    """Xác thực header `Authorization: Bearer <khóa>`. Chỉ khóa bí mật (sk_) dùng cho /v1/chat."""
    principal = lookup_key(bearer_token(authorization))
    if principal.kind != "sk":
        raise ApiError(403, "wrong_key_type",
                       "Khóa công khai (pk_) chỉ dùng cho widget qua /v1/widget/session; "
                       "gọi /v1/chat từ máy chủ bằng khóa bí mật (sk_).")
    return principal
