"""Trang /admin của chủ hệ thống: đăng nhập, phân quyền, thao tác và nhật ký."""

import hashlib
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import admin, owner_auth
from app.config import get_settings
from app.main import create_app

STATIC = Path(__file__).resolve().parents[1] / "static" / "owner"
WEB = Path(__file__).resolve().parents[2] / "web" / "admin"
PASSWORD = "mat-khau-thu-123"  # noqa: S105 - chỉ dùng trong test
API = "/v1/admin"


@pytest.fixture
def app_env(conn, settings_env, monkeypatch):
    monkeypatch.setenv("ADMIN_DATABASE_URL", settings_env)
    get_settings.cache_clear()
    owner_auth.create_admin(conn, "chu", PASSWORD, "owner")
    owner_auth.create_admin(conn, "xem", PASSWORD, "viewer")
    yield create_app()
    conn.execute("DELETE FROM signup_requests")
    conn.execute("TRUNCATE admin_users, admin_log CASCADE")


def _client(app, username=None, base="https://quantri.test"):
    c = TestClient(app, base_url=base, headers={"X-Admin": "1"})
    if username:
        assert c.post(f"{API}/login", json={"username": username, "password": PASSWORD}).status_code == 200
    return c


@pytest.fixture
def owner(app_env):
    return _client(app_env, "chu")


def _signup(conn, email="an@congty.vn"):
    return str(conn.execute(
        "INSERT INTO signup_requests (org_name, contact_name, email, website, fields) "
        "VALUES ('Công ty A', 'An', %s, 'https://a.vn', '{lao_dong}') RETURNING id", (email,)).fetchone()["id"])


# ---------------------------------------------------------------- Đăng nhập

def test_login_sets_strict_cookie_and_stores_only_hashes(app_env, conn):
    c = _client(app_env)
    r = c.post(f"{API}/login", json={"username": " CHU ", "password": PASSWORD})
    cookie = r.headers["set-cookie"].lower()
    assert r.status_code == 200 and r.json()["role"] == "owner"
    assert all(x in cookie for x in ("httponly", "samesite=strict", "secure", "path=/v1/admin"))
    token = c.cookies[owner_auth.COOKIE]
    stored = conn.execute("SELECT token_hash FROM admin_sessions").fetchone()["token_hash"]
    assert token != stored and PASSWORD not in conn.execute(
        "SELECT password_hash FROM admin_users LIMIT 1").fetchone()["password_hash"]


def test_wrong_login_looks_the_same_and_is_rate_limited(app_env):
    c = _client(app_env)
    a = c.post(f"{API}/login", json={"username": "chu", "password": "sai"})
    b = c.post(f"{API}/login", json={"username": "khong-co", "password": "sai"})
    assert a.status_code == b.status_code == 401 and a.json() == b.json()
    codes = [c.post(f"{API}/login", json={"username": "chu", "password": "sai"}).status_code for _ in range(4)]
    assert codes == [401, 401, 401, 429]


def test_logout_expiry_and_password_reset_end_sessions(app_env, conn):
    c = _client(app_env, "chu")
    token = c.cookies[owner_auth.COOKIE]
    c.post(f"{API}/logout")
    assert c.get(f"{API}/me", headers={"Cookie": f"{owner_auth.COOKIE}={token}"}).status_code == 401
    c = _client(app_env, "chu")
    conn.execute("UPDATE admin_sessions SET expires_at = now()")
    assert c.get(f"{API}/me").status_code == 401
    c = _client(app_env, "chu")
    owner_auth.reset_password(conn, "chu", "mat-khau-moi-456")
    assert c.get(f"{API}/me").status_code == 401


def test_plain_http_is_refused_except_from_the_server_itself(app_env):
    body = {"username": "chu", "password": PASSWORD}
    for base, peer, ok in (("http://1.2.3.4:8000", "9.9.9.9", False), ("http://localhost", "9.9.9.9", False),
                           ("http://tenmien.vn", "127.0.0.1", False), ("http://localhost", "127.0.0.1", True)):
        c = TestClient(app_env, base_url=base, headers={"X-Admin": "1"}, client=(peer, 5000))
        r = c.post(f"{API}/login", json=body)
        assert (r.status_code == 200) is ok, (base, peer)
        if not ok:
            assert r.json()["error"]["code"] == "insecure_connection"


def test_disabled_without_admin_database(app_env, monkeypatch):
    monkeypatch.setenv("ADMIN_DATABASE_URL", "")
    get_settings.cache_clear()
    assert _client(app_env).get(f"{API}/me").status_code == 503


# ---------------------------------------------------------------- Phân quyền

def _admin_routes(app):
    fake = "00000000-0000-0000-0000-000000000000"
    for r in _walk(app.routes):
        if r.path.startswith(API):
            path = re.sub(r"\{(position|finding_id|document_id)\}", "0", r.path)
            yield re.sub(r"\{[^}]+\}", fake, path), (r.methods - {"HEAD"}).pop()


def _walk(routes):
    for r in routes:
        if hasattr(r, "methods") and hasattr(r, "path"):
            yield r
        inner = getattr(r, "routes", None) or getattr(getattr(r, "original_router", None), "routes", None)
        if inner:
            yield from _walk(inner)


def test_every_route_needs_login_and_viewer_cannot_change(app_env):
    anon, viewer = _client(app_env), _client(app_env, "xem")
    routes = [(p, m) for p, m in _admin_routes(app_env) if not p.endswith(("/login", "/logout"))]
    assert len(routes) >= 13
    for path, method in routes:
        assert anon.request(method, path, json={}).status_code == 401, (method, path)
        got = viewer.request(method, path, json={}).status_code
        assert got in ((200, 404) if method == "GET" else (403,)), (method, path, got)


def test_changes_need_the_csrf_header(app_env, conn, owner):
    sid = _signup(conn)
    r = owner.post(f"{API}/signups/{sid}/approve", headers={"X-Admin": ""})
    assert r.status_code == 403 and conn.execute("SELECT count(*) AS n FROM tenants").fetchone()["n"] == 0


def test_customer_key_does_not_open_admin(app_env, conn):
    tid = admin.create_tenant(conn, "A", ["lao_dong"], [])
    sk = admin.create_key(conn, tid, "sk")
    assert _client(app_env).get(f"{API}/customers", headers={"Authorization": f"Bearer {sk}"}).status_code == 401


# ---------------------------------------------------------------- Thao tác

def test_approve_invoice_pay_flow_is_logged(app_env, conn, owner):
    keys = owner.post(f"{API}/signups/{_signup(conn)}/approve").json()
    h = {"Authorization": f"Bearer {keys['sk']}"}
    assert owner.get("/v1/tenant", headers=h).json()["origins"] == ["https://a.vn"]
    owner.post("/v1/tenant/billing/plan-request", json={"plan": "widget"}, headers=h)
    assert owner.get(f"{API}/overview").json()["todo"] == {
        "signups": 0, "plan_requests": 1, "unpaid": 0, "overdue": 0}
    c = owner.get(f"{API}/customers").json()["customers"][0]
    assert (c["plan"], c["requested_plan"], c["email"]) == ("trial", "widget", "an@congty.vn")

    body = {"customer_id": c["id"], "plan": "widget", "amount_vnd": 990000, "due_on": "2099-01-01"}
    assert not c["request_billed"]
    code = owner.post(f"{API}/invoices", json=body).json()["code"]
    assert owner.get(f"{API}/customers").json()["customers"][0]["request_billed"]
    assert owner.post(f"{API}/invoices/{code}/paid").status_code == 200
    assert owner.post(f"{API}/invoices/{code}/paid").status_code == 409  # bấm hai lần không tính hai lần
    assert owner.post(f"{API}/invoices/{code}/void").status_code == 409
    assert owner.get(f"{API}/customers").json()["customers"][0]["plan"] == "widget"

    log = owner.get(f"{API}/log").json()["log"]
    assert [r["action"] for r in log] == ["mark_paid", "create_invoice", "approve_signup", "login"]
    assert all(keys[k] not in str(log) for k in ("sk", "pk"))


def test_reject_and_void(conn, owner):
    sid = _signup(conn)
    assert owner.post(f"{API}/signups/{sid}/reject").status_code == 200
    assert owner.post(f"{API}/signups/{sid}/approve").status_code == 409
    tid = admin.create_tenant(conn, "A", ["lao_dong"], [])
    body = {"customer_id": tid, "plan": "api", "amount_vnd": 5, "due_on": "2099-01-01"}
    code = owner.post(f"{API}/invoices", json=body).json()["code"]
    assert owner.post(f"{API}/invoices/{code}/void").status_code == 200
    assert owner.get(f"{API}/invoices").json()["invoices"][0]["status"] == "void"
    for bad in ({"plan": "trial"}, {"amount_vnd": 0}, {"customer_id": sid}):
        assert owner.post(f"{API}/invoices", json={**body, **bad}).status_code in (404, 409, 422)


def test_suspend_stops_customer_and_new_key_works(conn, owner):
    tid = admin.create_tenant(conn, "A", ["lao_dong"], [])
    key = owner.post(f"{API}/customers/{tid}/login-key").json()["sk"]
    h = {"Authorization": f"Bearer {key}"}
    assert owner.get("/v1/tenant", headers=h).status_code == 200
    for status, expected in (("suspended", 401), ("active", 200)):
        owner.put(f"{API}/customers/{tid}/status", json={"status": status})
        assert owner.get("/v1/tenant", headers=h).status_code == expected
    assert owner.put(f"{API}/customers/{tid}/plan", json={"plan": "khong-co"}).status_code == 409
    assert owner.put(f"{API}/customers/{tid}/plan", json={"plan": "api"}).json() == {"plan": "api"}


def test_keys_are_listed_without_secrets_and_can_be_revoked(conn, owner):
    a, b = (admin.create_tenant(conn, n, ["lao_dong"], []) for n in ("A", "B"))
    sk, _pk = admin.create_key(conn, a, "sk", "máy chủ"), admin.create_key(conn, a, "pk")
    r = owner.get(f"{API}/customers")
    rows = {c["id"]: c["keys"] for c in r.json()["customers"]}
    assert [(k["kind"], k["label"]) for k in rows[a]] == [("sk", "máy chủ"), ("pk", "")] and rows[b] == []
    assert sk not in r.text and "hash" not in r.text and rows[a][0]["prefix"] == sk[:12]
    h, kid = {"Authorization": f"Bearer {sk}"}, rows[a][0]["id"]
    assert owner.get("/v1/tenant", headers=h).status_code == 200
    assert owner.post(f"{API}/customers/{b}/keys/{kid}/revoke").status_code == 409  # khóa của khách khác
    assert owner.post(f"{API}/customers/{a}/keys/{kid}/revoke").status_code == 200
    assert owner.get("/v1/tenant", headers=h).status_code == 401
    assert owner.post(f"{API}/customers/{a}/keys/{kid}/revoke").status_code == 409
    keys = {c["id"]: c["keys"] for c in owner.get(f"{API}/customers").json()["customers"]}[a]
    assert [bool(k["revoked_at"]) for k in keys] == [False, True]
    assert owner.get(f"{API}/log").json()["log"][0]["target"] == f"{sk[:12]}…, A"


def test_usage_totals_cover_all_customers(conn, owner):
    for name, n in (("A", 1), ("B", 2)):
        tid = admin.create_tenant(conn, name, ["lao_dong"], [])
        for _ in range(n):
            conn.execute("INSERT INTO request_log (tenant_id, status, latency_ms) VALUES (%s, 'answered', 1000)",
                         (tid,))
    d = owner.get(f"{API}/overview?days=7").json()
    assert sum(r["n"] for r in d["rows"]) == 3 and [(t["name"], t["n"]) for t in d["top"]] == [("B", 2), ("A", 1)]


def test_customers_have_thirty_day_trend(conn, owner):
    tid = admin.create_tenant(conn, "A", ["lao_dong"], [])
    for status, days in (("answered", 0), ("failed", 0), ("answered", 29), ("answered", 40)):
        conn.execute("INSERT INTO request_log (tenant_id, status, latency_ms, created_at) "
                     "VALUES (%s, %s, 1000, now() - make_interval(days => %s))", (tid, status, days))
    c = owner.get(f"{API}/customers").json()["customers"][0]
    assert len(c["daily"]) == 30 and c["daily"][-1] == 2 and sum(c["daily"]) >= 2 and c["answered_30d"] == 2


# ---------------------------------------------------------------- Tài khoản và tệp tĩnh

def test_account_rules(app_env, conn):
    for args in (("chu", PASSWORD, "owner"), ("moi", "ngan", "owner"), ("moi", PASSWORD, "vua")):
        with pytest.raises(ValueError):
            owner_auth.create_admin(conn, *args)
    owner_auth.remove_admin(conn, "xem")
    with pytest.raises(ValueError):
        owner_auth.remove_admin(conn, "xem")


def test_static_page_is_strict(app_env):
    c = _client(app_env)
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    assets = re.findall(r'"(/admin/assets/[^"]+)"', html)
    assert {a.rsplit(".", 1)[1] for a in assets} == {"js", "css"}
    for path in ("/admin", *assets):
        r = c.get(path)
        assert r.status_code == 200 and "'unsafe-" not in r.headers["content-security-policy"]
        assert ("immutable" in r.headers["cache-control"]) is (path != "/admin")
    for path in ("/admin/assets/khong-co.js", "/admin/assets/..%2Findex.html", "/admin/source.sha256"):
        assert c.get(path).status_code == 404
    assert all("src=" in m for m in re.findall(r"<script\b([^>]*)>", html))
    assert "<style" not in html and " style=" not in html and not re.search(r"\son\w+=", html)
    assert not any("admin" in p for p in c.get("/openapi.json").json()["paths"])


def test_admin_source_never_injects_html():
    for f in (WEB / "src").rglob("*.ts*"):
        if ".test." in f.name:
            continue
        assert not re.search(r"dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(",
                             f.read_text(encoding="utf-8")), f.name


def test_build_matches_the_source():
    """Sửa web/admin mà quên `npm run build` thì trang đang phục vụ vẫn là bản cũ. Cách tính: web/admin/vite.config.ts."""
    files = [f.relative_to(WEB).as_posix() for f in (WEB / "src").rglob("*") if f.is_file()]
    files += ["index.html", "package-lock.json", "vite.config.ts", "../../app/static/brand/brand.css"]
    h = hashlib.sha256()
    for f in sorted(files):
        h.update(f"{f}\n".encode() + (WEB / f).read_bytes().replace(b"\r\n", b"\n"))
    assert h.hexdigest() == (STATIC / "source.sha256").read_text().strip(), "Chạy `npm run build` trong web/admin."
