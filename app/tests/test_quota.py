"""Hạn mức câu hỏi mỗi ngày và tính năng theo gói, áp ở máy chủ."""

import re

import pytest
from fastapi.testclient import TestClient

from app import admin
from app.config import get_settings
from app.main import create_app
from app.plans import DEFAULT_PLAN, daily_limit, has_feature
from app.quota import questions_today, spend_question
from app.ratelimit import DAY_SECONDS, MemoryRateLimiter, RedisRateLimiter

ORIGIN = "https://www.congty.vn"
ASK = {"question": "Xin chào"}


@pytest.fixture
def client(settings_env, monkeypatch):
    for plan, limit in (("TRIAL", 2), ("WIDGET", 3), ("API", 4)):
        monkeypatch.setenv(f"PLAN_{plan}_DAILY_LIMIT", str(limit))
    get_settings.cache_clear()
    return TestClient(create_app())


def _tenant(conn, plan):
    tid = admin.create_tenant(conn, f"Công ty {plan}", ["lao_dong"], [ORIGIN], plan)
    return {"id": tid, "pk": admin.create_key(conn, tid, "pk"),
            "h": {"Authorization": f"Bearer {admin.create_key(conn, tid, 'sk')}"}}


def _token(client, tenant, **body):
    r = client.post("/v1/widget/session", json=body,
                    headers={"Authorization": f"Bearer {tenant['pk']}", "Origin": ORIGIN})
    return {"Authorization": f"Bearer {r.json()['token']}", "Origin": ORIGIN}


def _widget(client, headers, path="/v1/widget/chat"):
    return client.post(path, json=ASK, headers=headers)


def _today(client, tenant):
    return client.get("/v1/tenant/billing", headers=tenant["h"]).json()["questions_today"]


def test_new_sessions_do_not_reset_the_quota(client, conn):
    t = _tenant(conn, "trial")
    codes = [_widget(client, _token(client, t, session_id=s)).status_code for s in "abc"]
    assert codes == [200, 200, 429]
    r = _widget(client, _token(client, t, session_id="d"))
    error = r.json()["error"]
    assert error["code"] == "daily_quota_reached" and "hết lượt" in error["message"]
    assert "gói" not in error["message"]  # khách trên web không cần biết đối tác dùng gói nào
    assert 0 < int(r.headers["retry-after"]) <= DAY_SECONDS
    assert r.headers["access-control-allow-origin"] == ORIGIN
    assert _today(client, t) == {"used": 2, "limit": 2}


def test_widget_and_api_share_one_quota(client, conn):
    t = _tenant(conn, "api")
    h = _token(client, t)
    codes = [_widget(client, h).status_code, _widget(client, h, "/v1/widget/chat/stream").status_code,
             client.post("/v1/chat", json=ASK, headers=t["h"]).status_code,
             client.post("/v1/chat/stream", json=ASK, headers=t["h"]).status_code]
    assert codes == [200] * 4 and _today(client, t) == {"used": 4, "limit": 4}
    for path, headers in (("/v1/chat", t["h"]), ("/v1/chat/stream", t["h"]),
                          ("/v1/widget/chat", h), ("/v1/widget/chat/stream", h)):
        r = client.post(path, json=ASK, headers=headers)
        assert r.status_code == 429 and r.json()["error"]["code"] == "daily_quota_reached", path
    message = client.post("/v1/chat", json=ASK, headers=t["h"]).json()["error"]["message"]
    assert "4 câu" in message and "Chuyên nghiệp" in message


def test_quota_is_checked_before_calling_the_ai(client, conn, monkeypatch):
    t = _tenant(conn, "trial")
    h = _token(client, t)
    for _ in range(2):
        _widget(client, h)

    def boom(*_, **__):
        raise AssertionError("không được gọi AI khi hết lượt")
    monkeypatch.setattr("app.api.widget.handle_chat", boom)
    monkeypatch.setattr("app.api.widget.begin_stream", boom)
    assert _widget(client, h).status_code == _widget(client, h, "/v1/widget/chat/stream").status_code == 429


def test_tenants_do_not_share_quota_and_upgrade_applies_to_open_sessions(client, conn):
    a, b = _tenant(conn, "trial"), _tenant(conn, "trial")
    h = _token(client, a)
    assert [_widget(client, h).status_code for _ in range(3)] == [200, 200, 429]
    assert _widget(client, _token(client, b)).status_code == 200
    admin.set_plan(conn, a["id"], "api")
    assert _widget(client, h).status_code == 200


def test_blocked_burst_does_not_use_up_the_day(client, conn, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    get_settings.cache_clear()
    t = _tenant(conn, "widget")
    h = _token(client, t)
    codes = [_widget(client, h).json().get("error", {}).get("code") for _ in range(3)]
    assert codes == [None, "rate_limited", "rate_limited"] and _today(client, t)["used"] == 1


@pytest.mark.parametrize("plan,allowed", [("trial", False), ("widget", False), ("api", True)])
def test_server_api_only_in_api_plan(client, conn, plan, allowed):
    t = _tenant(conn, plan)
    for path in ("/v1/chat", "/v1/chat/stream"):
        r = client.post(path, json=ASK, headers=t["h"])
        assert r.status_code == (200 if allowed else 403)
        if not allowed:
            assert r.json()["error"]["code"] == "plan_feature_locked"
            assert "Chuyên nghiệp" in r.json()["error"]["message"]
    assert _today(client, t)["used"] == (2 if allowed else 0)
    assert client.get("/v1/tenant", headers=t["h"]).status_code == 200  # trang đối tác vẫn vào được


@pytest.mark.parametrize("change", [{"tone": "thân thiện"}, {"disclaimer": "Riêng."}, {"handoff": {"Hotline": "0900"}}])
def test_custom_voice_needs_paid_plan(client, conn, change):
    t = _tenant(conn, "trial")
    r = client.put("/v1/tenant/config", json=change, headers=t["h"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "plan_feature_locked"
    assert client.get("/v1/tenant", headers=t["h"]).json()["can_customize"] is False
    admin.set_plan(conn, t["id"], "widget")
    assert client.put("/v1/tenant/config", json=change, headers=t["h"]).status_code == 200


def test_after_downgrade_old_voice_can_be_kept_or_cleared_but_not_changed(client, conn):
    t = _tenant(conn, "widget")
    url, saved = "/v1/tenant/config", {"tone": "thân thiện", "disclaimer": "Riêng.", "handoff": {"Hotline": "0900"}}
    client.put(url, json=saved, headers=t["h"])
    admin.set_plan(conn, t["id"], "trial")
    assert client.put(url, json=saved, headers=t["h"]).status_code == 200
    assert client.put(url, json={**saved, "handoff": {"Hotline": "0911"}}, headers=t["h"]).status_code == 403
    r = client.put(url, json={**saved, "disclaimer": "", "handoff": {}}, headers=t["h"])
    assert r.json() == {"tone": "thân thiện", "disclaimer": None, "handoff": {}}


def test_demo_key_uses_its_own_limits_instead_of_the_plan(client, conn, monkeypatch):
    t = _tenant(conn, "trial")
    monkeypatch.setenv("PUBLIC_DEMO_KEY", t["pk"])
    monkeypatch.setenv("DEMO_VISITOR_DAILY_LIMIT", "3")
    get_settings.cache_clear()
    h = _token(client, t)
    assert [_widget(client, h).status_code for _ in range(4)] == [200, 200, 200, 429]
    assert _widget(client, h).json()["error"]["code"] == "demo_limit_reached"
    assert _today(client, t)["used"] == 0


def test_revoking_a_public_key_stops_open_sessions(client, conn):
    t = _tenant(conn, "widget")
    h = _token(client, t)
    assert _widget(client, h).status_code == 200
    conn.execute("UPDATE api_keys SET revoked_at = now() WHERE kind = 'pk'")
    assert _widget(client, h).json()["error"]["code"] == "invalid_session"


def test_site_and_billing_show_the_limits_in_force(client, conn):
    t = _tenant(conn, "trial")
    for plans in (client.get("/v1/site").json()["plans"],
                  client.get("/v1/tenant/billing", headers=t["h"]).json()["plans"]):
        assert [(p["code"], p["daily_questions"]) for p in plans] == [("trial", 2), ("widget", 3), ("api", 4)]


def test_unknown_plan_gets_the_lowest_limits(settings_env):
    s = get_settings()
    assert daily_limit("goi-la", s) == daily_limit(DEFAULT_PLAN, s) and not has_feature("goi-la", "server_api")


class FakeRedis:
    """Đủ cho RedisRateLimiter: incr/expire theo pipeline và get."""

    def __init__(self):
        self.data, self.ops = {}, []

    def pipeline(self):
        return self

    def incr(self, key):
        self.data[key] = self.data.get(key, 0) + 1
        self.ops.append(self.data[key])

    def expire(self, key, seconds):
        self.ops.append(True)

    def execute(self):
        out, self.ops = self.ops, []
        return out

    def get(self, key):
        value = self.data.get(key)
        return None if value is None else str(value).encode()


@pytest.mark.parametrize("make", [MemoryRateLimiter, lambda clock: RedisRateLimiter(FakeRedis(), clock)])
def test_day_restarts_at_vietnam_midnight(settings_env, make):
    now = [1_800_000_000.0 // DAY_SECONDS * DAY_SECONDS + 17 * 3600 - 10]  # 23:59:50 giờ Việt Nam
    limiter, s = make(lambda: now[0]), get_settings()
    assert questions_today(limiter, s, "t", "trial")["used"] == 0
    for _ in range(s.plan_trial_daily_limit):
        spend_question(limiter, s, "t", "trial", end_user=False)
    with pytest.raises(Exception) as e:
        spend_question(limiter, s, "t", "trial", end_user=False)
    assert e.value.headers["Retry-After"] == "10"
    assert questions_today(limiter, s, "t", "trial") == {"used": s.plan_trial_daily_limit, "limit": s.plan_trial_daily_limit}
    now[0] += 11
    assert questions_today(limiter, s, "t", "trial")["used"] == 0
    spend_question(limiter, s, "t", "trial", end_user=False)


def test_widget_js_handles_the_quota_code(client):
    js = client.get("/widget.js").text
    assert re.search(r"daily_quota_reached'\) return e\.message", js)
