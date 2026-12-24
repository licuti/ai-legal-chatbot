import logging
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.ai import current_provider
from app.auth import Principal, authenticate
from app.config import Settings, get_settings
from app.conversation import Turn
from app.errors import ApiError
from app.llm import LLMError, LLMProvider
from app.plans import SERVER_API
from app.quota import require_feature, spend_question
from app.ratelimit import RateLimiter, enforce, get_rate_limiter
from app.service import begin_stream, handle_chat, run_stream

log = logging.getLogger(__name__)
router = APIRouter(prefix="/v1", tags=["chat"])

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}  # no: tắt bộ đệm của Nginx


class HistoryTurn(BaseModel):
    """Một lượt trước do client gửi kèm; máy chủ không lưu và chỉ dùng vài lượt cuối."""

    question: str = Field(min_length=1, max_length=8000)
    answer: str = Field(default="", max_length=40000)
    clarifying_questions: list[str] = Field(default_factory=list, max_length=10)


History = Annotated[list[HistoryTurn], Field(default_factory=list, max_length=20)]


def to_turns(history: list[HistoryTurn]) -> list[Turn]:
    return [Turn(t.question, t.answer, t.clarifying_questions) for t in history]


class ChatRequest(BaseModel):
    question: str = Field(min_length=1)
    session_id: str | None = Field(default=None, max_length=128)
    user_ref: str | None = Field(default=None, max_length=128)
    as_of: date | None = None
    history: History


def get_llm(settings: Settings = Depends(get_settings)) -> LLMProvider:
    try:
        return current_provider(settings)
    except LLMError as exc:
        log.error("Không có nhà cung cấp AI: %s", exc)
        raise ApiError(503, "llm_unavailable", "Chưa trả lời được lúc này, vui lòng thử lại sau.") from exc


def _admit(principal: Principal, settings: Settings, limiter: RateLimiter) -> None:
    """Gói có API không, có gọi quá nhanh không, còn lượt hôm nay không. Dùng chung cho hai đường gọi."""
    require_feature(principal.plan, SERVER_API, "Gọi API từ máy chủ")
    enforce(
        limiter,
        (f"key:{principal.key_id}", settings.rate_limit_per_minute),
        (f"tenant:{principal.tenant_id}", settings.rate_limit_tenant_per_minute),
    )
    spend_question(limiter, settings, principal.tenant_id, principal.plan, end_user=False)


@router.post("/chat")
def chat(
    body: ChatRequest,
    principal: Principal = Depends(authenticate),
    provider: LLMProvider = Depends(get_llm),
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> dict:
    _admit(principal, settings, limiter)
    return handle_chat(tenant_id=principal.tenant_id, question=body.question, session_id=body.session_id,
                       as_of=body.as_of, provider=provider, settings=settings,
                       history=to_turns(body.history))


@router.post("/chat/stream")
def chat_stream(
    body: ChatRequest,
    principal: Principal = Depends(authenticate),
    provider: LLMProvider = Depends(get_llm),
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> StreamingResponse:
    """Như /v1/chat nhưng phát dần bằng Server-Sent Events (xem docs/11)."""
    _admit(principal, settings, limiter)
    plan = begin_stream(tenant_id=principal.tenant_id, question=body.question, session_id=body.session_id,
                        as_of=body.as_of, settings=settings, provider=provider,
                        history=to_turns(body.history))
    return StreamingResponse(run_stream(plan, provider), media_type="text/event-stream", headers=SSE_HEADERS)
