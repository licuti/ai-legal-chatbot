import pytest

from app import widget_token
from app.errors import ApiError
from app.origins import normalize_origin
from app.ratelimit import DAY_SECONDS, MemoryRateLimiter, RedisRateLimiter, enforce


@pytest.fixture(autouse=True)
def _secret(monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("APP_SECRET_KEY", "unit-secret")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_token_roundtrip():
    t = widget_token.issue("tid", "kid", "https://a.vn", "sess", 60, now=1000)
    s = widget_token.verify(t, now=1010)
    assert (s.tenant_id, s.key_id, s.origin, s.session_id) == ("tid", "kid", "https://a.vn", "sess")


def test_token_expired():
    t = widget_token.issue("tid", "kid", "https://a.vn", "sess", 60, now=1000)
    with pytest.raises(widget_token.TokenError):
        widget_token.verify(t, now=1060)


def test_token_tampered_payload_or_signature():
    t = widget_token.issue("tid", "kid", "https://a.vn", "sess", 60, now=1000)
    payload, sig = t.split(".")
    forged = widget_token.issue("OTHER", "kid", "https://a.vn", "sess", 60, now=1000).split(".")[0]
    for bad in (f"{forged}.{sig}", f"{payload}.{sig[:-2]}xx", "abc", "", "a.b.c"):
        with pytest.raises(widget_token.TokenError):
            widget_token.verify(bad, now=1010)


def test_token_signed_with_other_secret_is_rejected(monkeypatch):
    from app.config import get_settings

    t = widget_token.issue("tid", "kid", "https://a.vn", "sess", 60, now=1000)
    monkeypatch.setenv("APP_SECRET_KEY", "another-secret")
    get_settings.cache_clear()
    with pytest.raises(widget_token.TokenError):
        widget_token.verify(t, now=1010)


@pytest.mark.parametrize("raw,expected", [
    ("https://Example.com/", "https://example.com"),
    ("https://example.com:443", "https://example.com"),
    ("http://localhost:3000", "http://localhost:3000"),
    ("https://a.b.vn:8443", "https://a.b.vn:8443"),
    ("https://example.com/path", None),
    ("ftp://example.com", None),
    ("example.com", None),
    ("https://", None),
    ("", None),
    (None, None),
])
def test_normalize_origin(raw, expected):
    assert normalize_origin(raw) == expected


def test_memory_rate_limiter_blocks_then_resets():
    now = [0.0]
    rl = MemoryRateLimiter(clock=lambda: now[0])
    assert [rl.hit("k", 2)[0] for _ in range(3)] == [True, True, False]
    assert rl.hit("other", 2)[0] is True
    now[0] = 61.0
    assert rl.hit("k", 2)[0] is True


def test_enforce_raises_429_with_retry_after():
    rl = MemoryRateLimiter()
    enforce(rl, ("k", 1))
    with pytest.raises(ApiError) as exc:
        enforce(rl, ("k", 1))
    assert exc.value.status_code == 429 and int(exc.value.headers["Retry-After"]) >= 1


class _FakePipe:
    def __init__(self, store):
        self.store, self.ops = store, []

    def incr(self, key):
        self.ops.append(key)

    def expire(self, key, ttl):
        pass

    def execute(self):
        out = []
        for k in self.ops:
            self.store[k] = self.store.get(k, 0) + 1
            out.append(self.store[k])
        return out


class _FakeRedis:
    def __init__(self):
        self.store = {}

    def pipeline(self):
        return _FakePipe(self.store)


def test_redis_rate_limiter_counts_per_window():
    t = [0.0]
    rl = RedisRateLimiter(_FakeRedis(), clock=lambda: t[0])
    assert [rl.hit("k", 2)[0] for _ in range(3)] == [True, True, False]
    t[0] = 120.0
    assert rl.hit("k", 2)[0] is True


@pytest.mark.parametrize("make", [lambda clock: MemoryRateLimiter(clock=clock),
                                  lambda clock: RedisRateLimiter(_FakeRedis(), clock=clock)])
def test_daily_window_resets_at_vietnam_midnight(make):
    t = [16 * 3600.0]  # 16 giờ UTC = 23 giờ Việt Nam
    rl = make(lambda: t[0])
    assert rl.hit("k", 1, DAY_SECONDS) == (True, 0)
    assert rl.hit("k", 1, DAY_SECONDS) == (False, 3600)
    t[0] += 3599
    assert rl.hit("k", 1, DAY_SECONDS)[0] is False
    t[0] += 1
    assert rl.hit("k", 1, DAY_SECONDS)[0] is True


def test_memory_cleanup_keeps_running_daily_counts():
    t = [0.0]
    rl = MemoryRateLimiter(clock=lambda: t[0])
    rl.hit("ngay", 1, DAY_SECONDS)
    for i in range(10_001):
        rl.hit(f"phut{i}", 1)
    t[0] = 61.0
    rl.hit("moi", 1)
    assert len(rl._windows) == 2 and rl.hit("ngay", 1, DAY_SECONDS)[0] is False


def test_env_example_loads_without_errors():
    """Sao chép nguyên .env.example thành .env không được làm hỏng việc khởi động."""
    from pathlib import Path

    from app.config import Settings

    s = Settings(_env_file=Path(__file__).resolve().parents[2] / ".env.example")
    assert s.embedding_provider == "" and s.embedding_dimension is None
    assert s.retrieval_min_similarity is None and s.llm_provider == "extractive"
