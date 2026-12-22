"""Chuẩn hóa và kiểm tra Origin (scheme + host + cổng), dùng cho danh sách domain được phép nhúng widget."""

from __future__ import annotations

import re

_ORIGIN = re.compile(
    r"^(?P<scheme>https?)://(?P<host>[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*)"
    r"(?P<port>:\d{1,5})?$"
)


def normalize_origin(value: str | None) -> str | None:
    """Trả về origin dạng chuẩn (chữ thường, không dấu '/' cuối) hoặc None nếu không hợp lệ."""
    if not value:
        return None
    candidate = value.strip().lower().rstrip("/")
    m = _ORIGIN.match(candidate)
    if not m:
        return None
    # Bỏ cổng mặc định để https://a.vn và https://a.vn:443 coi là một.
    default = {"http": ":80", "https": ":443"}[m["scheme"]]
    if m["port"] == default:
        candidate = candidate[: -len(default)]
    return candidate
