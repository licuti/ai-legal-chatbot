"""Đăng nhập cho chủ hệ thống (trang /admin): tài khoản riêng, tách khỏi khóa API của khách.

- Mật khẩu băm scrypt; phiên là chuỗi ngẫu nhiên trong cookie HttpOnly, DB chỉ lưu bản băm.
- Chỉ nhận qua HTTPS, hoặc từ chính máy chủ (kể cả đường hầm SSH): mật khẩu và khóa không đi qua mạng dạng rõ.
- Yêu cầu có thay đổi phải kèm header X-Admin (trang khác không gửi được) để chống CSRF.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass

from fastapi import Request

from app.config import get_settings
from app.db import connect_admin
from app.errors import ApiError

COOKIE = "admin_session"
SESSION_HOURS = 8
MIN_PASSWORD = 12
ROLES = ("owner", "viewer")
_LOCAL = {"localhost", "127.0.0.1", "::1"}


@dataclass(frozen=True)
class Admin:
    user_id: str
    username: str
    role: str


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def hash_password(password: str) -> str:
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"Mật khẩu cần ít nhất {MIN_PASSWORD} ký tự.")
    salt = secrets.token_bytes(16)
    return f"scrypt${salt.hex()}${_scrypt(password, salt).hex()}"


def _matches(password: str, stored: str) -> bool:
    _, salt, digest = stored.split("$")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), digest)


_DUMMY = "scrypt$" + "00" * 16 + "$" + "00" * 32  # tên sai vẫn băm, để không đoán được tên qua thời gian


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_admin(conn, username: str, password: str, role: str = "owner") -> None:
    username = username.strip()
    if not username or len(username) > 100 or role not in ROLES:
        raise ValueError("Tên đăng nhập hoặc quyền không hợp lệ.")
    if conn.execute("SELECT 1 FROM admin_users WHERE lower(username) = lower(%s)", (username,)).fetchone():
        raise ValueError("Tên đăng nhập đã tồn tại.")
    conn.execute("INSERT INTO admin_users (username, password_hash, role) VALUES (%s, %s, %s)",
                 (username, hash_password(password), role))


def reset_password(conn, username: str, password: str) -> None:
    """Đổi mật khẩu và đăng xuất mọi phiên của tài khoản."""
    row = conn.execute("UPDATE admin_users SET password_hash = %s WHERE lower(username) = lower(%s) "
                       "RETURNING id", (hash_password(password), username.strip())).fetchone()
    if row is None:
        raise ValueError("Không có tài khoản này.")
    conn.execute("DELETE FROM admin_sessions WHERE user_id = %s", (row["id"],))


def remove_admin(conn, username: str) -> None:
    if not conn.execute("DELETE FROM admin_users WHERE lower(username) = lower(%s)",
                        (username.strip(),)).rowcount:
        raise ValueError("Không có tài khoản này.")


def login(conn, username: str, password: str) -> tuple[str, Admin] | None:
    row = conn.execute("SELECT id::text AS id, username, password_hash, role FROM admin_users "
                       "WHERE lower(username) = lower(%s)", (username.strip(),)).fetchone()
    if not _matches(password, row["password_hash"] if row else _DUMMY) or row is None:
        return None
    token = secrets.token_urlsafe(32)
    conn.execute("DELETE FROM admin_sessions WHERE expires_at < now()")
    conn.execute("INSERT INTO admin_sessions (token_hash, user_id, expires_at) "
                 "VALUES (%s, %s, now() + make_interval(hours => %s))",
                 (_token_hash(token), row["id"], SESSION_HOURS))
    return token, Admin(row["id"], row["username"], row["role"])


def end_session(conn, token: str) -> None:
    conn.execute("DELETE FROM admin_sessions WHERE token_hash = %s", (_token_hash(token),))


def guard_request(request: Request) -> None:
    """Chặn trước khi xét đăng nhập: chưa cấu hình, kết nối không an toàn, hoặc yêu cầu từ trang khác."""
    if not get_settings().admin_database_url:
        raise ApiError(503, "admin_disabled", "Trang quản trị chưa bật: máy chủ thiếu ADMIN_DATABASE_URL.")
    client = request.client.host if request.client else ""
    if request.url.scheme != "https" and not (client in _LOCAL and request.url.hostname in _LOCAL):
        raise ApiError(403, "insecure_connection",
                       "Trang quản trị chỉ mở qua HTTPS hoặc từ chính máy chủ (đường hầm SSH).")
    if request.method not in ("GET", "HEAD") and request.headers.get("x-admin") != "1":
        raise ApiError(403, "missing_admin_header", "Yêu cầu không đến từ trang quản trị.")


def current_admin(request: Request) -> Admin:
    guard_request(request)
    token = request.cookies.get(COOKIE)
    if token:
        with connect_admin() as conn:
            row = conn.execute(
                "SELECT u.id::text AS id, u.username, u.role FROM admin_sessions s "
                "JOIN admin_users u ON u.id = s.user_id "
                "WHERE s.token_hash = %s AND s.expires_at > now()", (_token_hash(token),)).fetchone()
        if row:
            return Admin(row["id"], row["username"], row["role"])
    raise ApiError(401, "login_required", "Hãy đăng nhập.")


def current_owner(request: Request) -> Admin:
    admin = current_admin(request)
    if admin.role != "owner":
        raise ApiError(403, "read_only", "Tài khoản của bạn chỉ được xem.")
    return admin
