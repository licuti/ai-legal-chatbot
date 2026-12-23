"""Token phiên ngắn hạn cho widget: ký HMAC-SHA256, không cần lưu DB.

Định dạng: base64url(JSON).base64url(chữ ký). Khóa ký dẫn xuất từ APP_SECRET_KEY (tách miền sử dụng
khỏi băm khóa API).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass

from app.config import get_settings


class TokenError(Exception):
    pass


@dataclass(frozen=True)
class WidgetSession:
    tenant_id: str
    key_id: str
    origin: str
    session_id: str
    expires_at: int
    demo: bool = False  # mở bằng khóa hỏi thử của trang giới thiệu, chịu giới hạn theo ngày


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _signing_key() -> bytes:
    return hmac.new(get_settings().app_secret_key.encode(), b"widget-token-v1", hashlib.sha256).digest()


def issue(tenant_id: str, key_id: str, origin: str, session_id: str, ttl: int,
          now: float | None = None, demo: bool = False) -> str:
    exp = int((now if now is not None else time.time()) + ttl)
    data = {"v": 1, "t": tenant_id, "k": key_id, "o": origin, "s": session_id, "e": exp}
    if demo:
        data["d"] = 1
    payload = _b64(json.dumps(data, separators=(",", ":")).encode())
    sig = _b64(hmac.new(_signing_key(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def verify(token: str, now: float | None = None) -> WidgetSession:
    try:
        payload, sig = token.split(".", 1)
        expected = _b64(hmac.new(_signing_key(), payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            raise TokenError("chữ ký không hợp lệ")
        data = json.loads(_unb64(payload))
        if data.get("v") != 1:
            raise TokenError("phiên bản token không hỗ trợ")
        if (now if now is not None else time.time()) >= int(data["e"]):
            raise TokenError("token đã hết hạn")
        return WidgetSession(data["t"], data["k"], data["o"], data["s"], int(data["e"]),
                             bool(data.get("d")))
    except TokenError:
        raise
    except (ValueError, KeyError, TypeError) as exc:
        raise TokenError("token sai định dạng") from exc
