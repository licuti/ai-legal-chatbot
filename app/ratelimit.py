"""Giới hạn lượt gọi theo cửa sổ cố định: mặc định 60 giây, hoặc một ngày (theo giờ Việt Nam).

- `MemoryRateLimiter`: trong một tiến trình (đủ cho một worker / thử nghiệm).
- `RedisRateLimiter`: dùng chung giữa nhiều tiến trình/máy (đặt RATE_LIMIT_BACKEND=redis).
"""

from __future__ import annotations

import threading
import time
from functools import lru_cache
from typing import Protocol

from app.config import get_settings
from app.errors import ApiError

WINDOW_SECONDS = 60
DAY_SECONDS = 86_400
_UTC_OFFSET = 7 * 3600  # cửa sổ một ngày bắt đầu lúc 0 giờ Việt Nam; không ảnh hưởng cửa sổ 60 giây


def _window(now: float, size: int) -> tuple[int, int]:
    """(số thứ tự cửa sổ, số giây còn lại của cửa sổ)."""
    local = now + _UTC_OFFSET
    return int(local // size), max(1, int(size - local % size))


class RateLimiter(Protocol):
    def hit(self, key: str, limit: int, window: int = WINDOW_SECONDS) -> tuple[bool, int]:
        """Ghi một lượt. Trả về (được phép, số giây phải chờ nếu bị chặn)."""
        ...

    def count(self, key: str, window: int = WINDOW_SECONDS) -> int:
        """Số lượt đã ghi trong cửa sổ hiện tại (gồm cả lượt bị chặn), không ghi thêm."""
        ...


class MemoryRateLimiter:
    def __init__(self, clock=time.time) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._windows: dict[str, tuple[int, int, float]] = {}  # key -> (số cửa sổ, đếm, lúc hết hạn)

    def hit(self, key: str, limit: int, window: int = WINDOW_SECONDS) -> tuple[bool, int]:
        now = self._clock()
        index, left = _window(now, window)
        with self._lock:
            if len(self._windows) > 10_000:  # dọn các cửa sổ đã cũ
                self._windows = {k: v for k, v in self._windows.items() if v[2] > now}
            seen, count, _ = self._windows.get(key, (index, 0, 0.0))
            count = count + 1 if seen == index else 1
            self._windows[key] = (index, count, now + left)
        return (True, 0) if count <= limit else (False, left)

    def count(self, key: str, window: int = WINDOW_SECONDS) -> int:
        index, _ = _window(self._clock(), window)
        with self._lock:
            seen, count, _ = self._windows.get(key, (index, 0, 0.0))
        return count if seen == index else 0


class RedisRateLimiter:
    def __init__(self, client, clock=time.time) -> None:
        self._r = client
        self._clock = clock

    def hit(self, key: str, limit: int, window: int = WINDOW_SECONDS) -> tuple[bool, int]:
        index, left = _window(self._clock(), window)
        redis_key = f"rl:{key}:{index}"
        pipe = self._r.pipeline()
        pipe.incr(redis_key)
        pipe.expire(redis_key, window + WINDOW_SECONDS)
        count = int(pipe.execute()[0])
        return (True, 0) if count <= limit else (False, left)

    def count(self, key: str, window: int = WINDOW_SECONDS) -> int:
        index, _ = _window(self._clock(), window)
        return int(self._r.get(f"rl:{key}:{index}") or 0)


@lru_cache
def get_rate_limiter() -> RateLimiter:
    s = get_settings()
    if s.rate_limit_backend == "redis":
        import redis  # noqa: PLC0415 - chỉ cần khi dùng backend redis

        return RedisRateLimiter(redis.Redis.from_url(s.redis_url))
    return MemoryRateLimiter()


def enforce(limiter: RateLimiter, *checks: tuple[str, int]) -> None:
    """Kiểm tra lần lượt các (khóa, giới hạn); vi phạm thì ném lỗi 429 kèm Retry-After."""
    for key, limit in checks:
        allowed, retry_after = limiter.hit(key, limit)
        if not allowed:
            raise ApiError(429, "rate_limited", f"Quá nhiều yêu cầu, thử lại sau {retry_after} giây.",
                           headers={"Retry-After": str(retry_after)})
