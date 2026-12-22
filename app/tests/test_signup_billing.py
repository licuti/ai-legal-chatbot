from datetime import date

import pytest
from fastapi.testclient import TestClient

from app import admin
from app.config import get_settings
from app.main import create_app

FORM = {"org_name": "Công ty  Thử", "contact_name": "An", "email": "an@congty.vn", "phone": "0900 000 000",
        "website": "https://WWW.congty.vn/", "fields": ["lao_dong"], "note": "", "accept_terms": True}


@pytest.fixture
def client(conn):
    yield TestClient(create_app())
    conn.execute("DELETE FROM signup_requests")


@pytest.fixture
def tenant(conn):
    tid = admin.create_tenant(conn, "Công ty A", ["lao_dong"], [])
    return {"id": tid, "h": {"Authorization": f"Bearer {admin.create_key(conn, tid, 'sk')}"}}


def test_site_info_hides_non_public_demo_key(client, monkeypatch):
    body = client.get("/v1/site").json()
    assert body["demo_key"] is None and {f["code"] for f in body["fields"]} >= {"lao_dong", "dat_dai"}
    for value, shown in (("sk_live_x", None), ("pk_live_x", "pk_live_x")):
        monkeypatch.setenv("PUBLIC_DEMO_KEY", value)
        get_settings.cache_clear()
        assert client.get("/v1/site").json()["demo_key"] == shown


def test_signup_then_approve_gives_working_login(client, conn):
    assert client.post("/v1/signup", json=FORM).status_code == 202
    again = client.post("/v1/signup", json={**FORM, "email": "AN@congty.vn"})
    assert again.status_code == 202 and again.json() == {"received": True}
    rows = conn.execute("SELECT * FROM signup_requests").fetchall()
    assert len(rows) == 1 and rows[0]["org_name"] == "Công ty Thử" and rows[0]["website"] == "https://www.congty.vn"
    out = admin.approve_signup(conn, str(rows[0]["id"]))
    me = client.get("/v1/tenant", headers={"Authorization": f"Bearer {out['sk']}"}).json()
    assert me["name"] == "Công ty Thử" and me["origins"] == ["https://www.congty.vn"]
    with pytest.raises(ValueError):
        admin.approve_signup(conn, str(rows[0]["id"]))


@pytest.mark.parametrize("change", [{"email": "sai"}, {"accept_terms": False}, {"website": "https://a.vn/trang"},
                                    {"fields": ["dat_dai"]}, {"fields": []}, {"phone": "abc"}, {"org_name": "   "}])
def test_signup_rejects_bad_input(client, conn, change):
    assert client.post("/v1/signup", json={**FORM, **change}).status_code == 422
    assert conn.execute("SELECT count(*) AS n FROM signup_requests").fetchone()["n"] == 0


def test_signup_is_rate_limited(client):
    codes = [client.post("/v1/signup", json={**FORM, "email": f"a{i}@b.vn"}).status_code for i in range(6)]
    assert codes == [202] * 5 + [429]


def test_plan_request_invoice_and_payment(client, conn, tenant):
    url, h = "/v1/tenant/billing", tenant["h"]
    first = client.get(url, headers=h).json()
    assert first["prices_provisional"] == client.get("/v1/site").json()["prices_provisional"]
    assert first["plan"] == "trial" and first["invoices"] == [] and first["bank"] is None
    for plan in ("api", "widget"):  # gửi lại thì thay yêu cầu đang chờ
        assert client.post(f"{url}/plan-request", json={"plan": plan}, headers=h).status_code == 202
    assert client.get(url, headers=h).json()["requested_plan"] == "widget"
    assert client.post(f"{url}/plan-request", json={"plan": "trial"}, headers=h).status_code == 422
    code = admin.create_invoice(conn, tenant["id"], "widget", 1_000_000, date(2027, 1, 15))
    inv = client.get(url, headers=h).json()["invoices"][0]
    assert inv["code"] == code and inv["status"] == "unpaid" and inv["due_on"] == "2027-01-15"
    admin.mark_paid(conn, code)
    after = client.get(url, headers=h).json()
    assert after["plan"] == "widget" and after["requested_plan"] is None and after["invoices"][0]["paid_at"]
    assert client.post(f"{url}/plan-request", json={"plan": "widget"}, headers=h).status_code == 409
    with pytest.raises(ValueError):
        admin.mark_paid(conn, code)


def test_invoices_are_private_to_tenant(client, conn, tenant):
    other = admin.create_tenant(conn, "Công ty B", ["lao_dong"], [])
    admin.create_invoice(conn, other, "api", 5, date(2027, 1, 1))
    assert client.get("/v1/tenant/billing", headers=tenant["h"]).json()["invoices"] == []
    assert client.get("/v1/tenant/billing").status_code == 401


def test_bank_details_need_all_three_values(client, tenant, monkeypatch):
    for name, value in (("BANK_NAME", "NH"), ("BANK_ACCOUNT_NUMBER", "1"), ("BANK_ACCOUNT_NAME", "A")):
        assert client.get("/v1/tenant/billing", headers=tenant["h"]).json()["bank"] is None
        monkeypatch.setenv(name, value)
        get_settings.cache_clear()
    assert client.get("/v1/tenant/billing", headers=tenant["h"]).json()["bank"]["account"] == "1"
