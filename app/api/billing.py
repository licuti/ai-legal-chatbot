"""Gói dịch vụ và hóa đơn của tenant (khóa sk_). Thu bằng chuyển khoản, người vận hành xác nhận thủ công."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.auth import Principal, authenticate
from app.config import Settings, get_settings
from app.db import connect
from app.errors import ApiError
from app.plans import PAID_CODES, PRICES_PROVISIONAL, public_plans
from app.quota import questions_today
from app.ratelimit import RateLimiter, get_rate_limiter

router = APIRouter(prefix="/v1/tenant/billing", tags=["billing"])


class PlanRequest(BaseModel):
    plan: str = Field(max_length=50)


def _current_plan(conn, tenant_id: str) -> str:
    return conn.execute("SELECT plan FROM tenants WHERE id = %s", (tenant_id,)).fetchone()["plan"]


@router.get("")
def billing(principal: Principal = Depends(authenticate),
            settings: Settings = Depends(get_settings),
            limiter: RateLimiter = Depends(get_rate_limiter)) -> dict:
    with connect(principal.tenant_id) as conn:
        plan = _current_plan(conn, principal.tenant_id)
        pending = conn.execute("SELECT plan FROM plan_requests WHERE tenant_id = %s AND status = 'pending'",
                               (principal.tenant_id,)).fetchone()
        invoices = conn.execute(
            "SELECT code, plan, amount_vnd, status, due_on, paid_at, created_at FROM invoices "
            "WHERE tenant_id = %s AND status <> 'void' ORDER BY created_at DESC LIMIT 100",
            (principal.tenant_id,)).fetchall()
    bank = {"bank": settings.bank_name, "account": settings.bank_account_number,
            "holder": settings.bank_account_name}
    return {"plan": plan, "plans": public_plans(settings), "prices_provisional": PRICES_PROVISIONAL,
            "questions_today": questions_today(limiter, settings, principal.tenant_id, plan),
            "requested_plan": pending["plan"] if pending else None,
            "invoices": invoices, "bank": bank if all(bank.values()) else None}


@router.post("/plan-request", status_code=202)
def request_plan(body: PlanRequest, principal: Principal = Depends(authenticate)) -> dict:
    """Ghi nguyện vọng đổi gói; gói chỉ đổi khi người vận hành xác nhận. Gửi lại thì thay yêu cầu đang chờ."""
    if body.plan not in PAID_CODES:
        raise ApiError(422, "unknown_plan", "Gói này không đăng ký được.")
    with connect(principal.tenant_id) as conn:
        if _current_plan(conn, principal.tenant_id) == body.plan:
            raise ApiError(409, "same_plan", "Bạn đang dùng gói này.")
        conn.execute(
            "INSERT INTO plan_requests (tenant_id, plan) VALUES (%s, %s) "
            "ON CONFLICT (tenant_id) WHERE status = 'pending' "
            "DO UPDATE SET plan = excluded.plan, created_at = now()",
            (principal.tenant_id, body.plan))
    return {"requested_plan": body.plan}
