"""Widget nhúng: khóa công khai (pk_) đổi lấy token phiên ngắn hạn, rồi hỏi đáp bằng token.

Bảo vệ: (1) pk_ chỉ có tác dụng với Origin đã đăng ký của tenant; (2) token gắn với Origin và phiên,
hết hạn sau widget_token_ttl_seconds; (3) giới hạn tốc độ theo phiên và theo tenant; (4) hạn mức câu hỏi
mỗi ngày theo gói của tenant (app/quota.py).
Lưu ý: Origin do trình duyệt gửi, chỉ chặn việc nhúng trái phép từ trình duyệt; kẻ gọi trực tiếp bằng
máy chủ có thể giả Origin, nên hạn mức theo gói là lớp bảo vệ chính chống dùng ké khóa pk_.
"""

from __future__ import annotations

import hmac
import ipaddress
import uuid
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from app import widget_token
from app.api.chat import SSE_HEADERS, History, get_llm, to_turns
from app.auth import bearer_token, hash_key, lookup_key, session_plan
from app.chat import DEFAULT_DISCLAIMER
from app.config import Settings, get_settings
from app.db import connect
from app.errors import ApiError
from app.llm import LLMProvider
from app.origins import normalize_origin
from app.quota import spend_question
from app.ratelimit import DAY_SECONDS, RateLimiter, enforce, get_rate_limiter
from app.service import begin_stream, handle_chat, run_stream
from app.suggestions import suggestions_for

router = APIRouter(tags=["widget"])

WIDGET_JS = Path(__file__).resolve().parent.parent / "static" / "widget.js"
SESSION_ID_MAX = 128


class SessionRequest(BaseModel):
    session_id: str | None = Field(default=None, max_length=SESSION_ID_MAX)


class WidgetChatRequest(BaseModel):
    question: str = Field(min_length=1)
    as_of: date | None = None
    history: History


class FeedbackRequest(BaseModel):
    request_id: uuid.UUID
    helpful: bool
    reason: Literal["incorrect", "incomplete", "unclear", "other"] | None = None


def _request_origin(origin: str | None) -> str:
    normalized = normalize_origin(origin)
    if normalized is None:
        raise ApiError(403, "origin_required",
                       "Thiếu hoặc sai header Origin; widget chỉ chạy trong trình duyệt.")
    return normalized


@router.get("/widget.js", include_in_schema=False)
def widget_js() -> FileResponse:
    return FileResponse(WIDGET_JS, media_type="application/javascript; charset=utf-8",
                        headers={"Cache-Control": "public, max-age=300"})


@router.post("/v1/widget/session")
def create_session(
    body: SessionRequest | None = None,
    authorization: str | None = Header(default=None),
    origin: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> dict:
    key = bearer_token(authorization)
    principal = lookup_key(key)
    if principal.kind != "pk":
        raise ApiError(403, "wrong_key_type", "Endpoint này chỉ nhận khóa công khai (pk_).")
    request_origin = _request_origin(origin)

    with connect(principal.tenant_id) as conn:
        allowed = {r["origin"] for r in conn.execute(
            "SELECT origin FROM tenant_origins WHERE tenant_id = %s", (principal.tenant_id,)).fetchall()}
        config = conn.execute("SELECT disclaimer FROM tenant_configs WHERE tenant_id = %s",
                              (principal.tenant_id,)).fetchone() or {}
        fields = conn.execute(
            "SELECT f.code, f.name FROM tenant_fields tf JOIN fields f ON f.code = tf.field_code "
            "WHERE tf.tenant_id = %s AND f.status <> 'not_available' ORDER BY f.code DESC",
            (principal.tenant_id,)).fetchall()
    if request_origin not in {normalize_origin(o) for o in allowed}:
        raise ApiError(403, "origin_not_allowed", "Domain này chưa được đăng ký để nhúng widget.")

    enforce(limiter, (f"wsession:{principal.key_id}", settings.rate_limit_per_minute))
    demo_key = settings.public_demo_key
    demo = bool(demo_key) and hmac.compare_digest(key.encode(), demo_key.encode())
    session_id = (body.session_id if body and body.session_id else uuid.uuid4().hex)
    token = widget_token.issue(principal.tenant_id, principal.key_id, request_origin, session_id,
                               settings.widget_token_ttl_seconds, demo=demo)
    return {"token": token, "session_id": session_id, "expires_in": settings.widget_token_ttl_seconds,
            "disclaimer": config.get("disclaimer") or DEFAULT_DISCLAIMER,
            "notice": (f"Bản hỏi thử, mỗi người {settings.demo_visitor_daily_limit} câu mỗi ngày."
                       if demo else None),
            "fields": [f["name"] for f in fields],
            "suggestions": suggestions_for([f["code"] for f in fields])}


def _widget_session(authorization: str | None, origin: str | None, settings: Settings,
                    limiter: RateLimiter) -> widget_token.WidgetSession:
    """Kiểm tra token phiên + Origin và áp giới hạn tốc độ; dùng chung cho chat thường và chat luồng."""
    try:
        session = widget_token.verify(bearer_token(authorization))
    except widget_token.TokenError as exc:
        raise ApiError(401, "invalid_session", f"Phiên widget không hợp lệ: {exc}.") from exc
    if _request_origin(origin) != session.origin:
        raise ApiError(403, "origin_mismatch", "Origin không khớp với phiên widget.")
    enforce(
        limiter,
        (f"wsess:{session.session_id}", settings.rate_limit_per_minute),
        (f"tenant:{session.tenant_id}", settings.rate_limit_tenant_per_minute),
    )
    return session


def _visitor(request: Request, session_id: str) -> str:
    """Nhận ra một người hỏi thử theo IP; IPv6 tính theo dải /64 vì một máy đổi được địa chỉ trong dải.

    Địa chỉ nội bộ của máy chủ nghĩa là đang qua đường hầm hoặc proxy không gửi X-Forwarded-For: mọi người
    trông như một, nên đếm theo phiên. Phiên do trình duyệt giữ và xóa được, khi đó chỉ còn trần tổng.
    """
    host = request.client.host if request.client else ""
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return f"s:{session_id}"
    ip = getattr(ip, "ipv4_mapped", None) or ip
    if ip.is_loopback:
        return f"s:{session_id}"
    return f"ip:{ipaddress.ip_network((ip, 64), strict=False) if ip.version == 6 else ip}"


def _spend(session: widget_token.WidgetSession, request: Request, settings: Settings,
           limiter: RateLimiter) -> None:
    """Trừ một lượt trong ngày: hạn mức theo gói, riêng khóa hỏi thử có giới hạn riêng thay cho gói.

    Địa chỉ IP của người hỏi thử chỉ giữ dưới dạng băm và tự hết hạn sau một ngày.
    """
    plan = session_plan(session.tenant_id, session.key_id)
    if not session.demo:
        spend_question(limiter, settings, session.tenant_id, plan, end_user=True)
        return
    visitor = hash_key(_visitor(request, session.session_id))[:32]
    for key, limit, message in (
        (f"demo:{visitor}", settings.demo_visitor_daily_limit,
         f"Bạn đã dùng hết {settings.demo_visitor_daily_limit} câu hỏi thử hôm nay."),
        ("demo:all", settings.demo_total_daily_limit, "Lượt hỏi thử hôm nay đã hết."),
    ):
        allowed, retry_after = limiter.hit(key, limit, DAY_SECONDS)
        if not allowed:
            raise ApiError(429, "demo_limit_reached", message, headers={"Retry-After": str(retry_after)})


@router.post("/v1/widget/chat")
def widget_chat(
    body: WidgetChatRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    origin: str | None = Header(default=None),
    provider: LLMProvider = Depends(get_llm),
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> dict:
    session = _widget_session(authorization, origin, settings, limiter)
    _spend(session, request, settings, limiter)
    return handle_chat(tenant_id=session.tenant_id, question=body.question, session_id=session.session_id,
                       as_of=body.as_of, provider=provider, settings=settings,
                       history=to_turns(body.history))


@router.post("/v1/widget/chat/stream")
def widget_chat_stream(
    body: WidgetChatRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    origin: str | None = Header(default=None),
    provider: LLMProvider = Depends(get_llm),
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> StreamingResponse:
    session = _widget_session(authorization, origin, settings, limiter)
    _spend(session, request, settings, limiter)
    plan = begin_stream(tenant_id=session.tenant_id, question=body.question, session_id=session.session_id,
                        as_of=body.as_of, settings=settings, provider=provider,
                        history=to_turns(body.history))
    return StreamingResponse(run_stream(plan, provider), media_type="text/event-stream", headers=SSE_HEADERS)


@router.post("/v1/widget/feedback")
def widget_feedback(
    body: FeedbackRequest,
    authorization: str | None = Header(default=None),
    origin: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> dict:
    """Đánh giá một câu trả lời của chính phiên này; gửi lại thì ghi đè. Không nhận nội dung tự do."""
    session = _widget_session(authorization, origin, settings, limiter)
    with connect(session.tenant_id) as conn:
        updated = conn.execute(
            "UPDATE request_log SET feedback = %s, feedback_reason = %s "
            "WHERE id = %s AND tenant_id = %s AND session_id = %s",
            (1 if body.helpful else -1, None if body.helpful else body.reason,
             body.request_id, session.tenant_id, session.session_id)).rowcount
    if not updated:
        raise ApiError(404, "answer_not_found", "Không tìm thấy câu trả lời cần đánh giá.")
    return {"ok": True}
