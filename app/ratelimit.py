"""Giới hạn tốc độ theo cửa sổ cố định 60 giây.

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


class RateLimiter(Protocol):
    def hit(self, key: str, limit: int) -> tuple[bool, int]:
        """Ghi một lượt. Trả về (được phép, số giây phải chờ nếu bị chặn)."""
        ...


class MemoryRateLimiter:
    def __init__(self, clock=time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._windows: dict[str, tuple[int, int]] = {}  # key -> (số cửa sổ, đếm)

    def hit(self, key: str, limit: int) -> tuple[bool, int]:
        now = self._clock()
        window = int(now // WINDOW_SECONDS)
        with self._lock:
            if len(self._windows) > 10_000:  # dọn các cửa sổ đã cũ
                self._windows = {k: v for k, v in self._windows.items() if v[0] == window}
            w, count = self._windows.get(key, (window, 0))
            if w != window:
                w, count = window, 0
            count += 1
            self._windows[key] = (w, count)
        if count > limit:
            return False, max(1, int(WINDOW_SECONDS - now % WINDOW_SECONDS))
        return True, 0


class RedisRateLimiter:
    def __init__(self, client, clock=time.time) -> None:
        self._r = client
        self._clock = clock

    def hit(self, key: str, limit: int) -> tuple[bool, int]:
        now = self._clock()
        window = int(now // WINDOW_SECONDS)
        redis_key = f"rl:{key}:{window}"
        pipe = self._r.pipeline()
        pipe.incr(redis_key)
        pipe.expire(redis_key, WINDOW_SECONDS * 2)
        count = int(pipe.execute()[0])
        if count > limit:
            return False, max(1, int(WINDOW_SECONDS - now % WINDOW_SECONDS))
        return True, 0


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
