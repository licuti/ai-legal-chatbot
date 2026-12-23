"""Lõi xử lý một lượt hỏi đáp, dùng chung cho /v1/chat (khóa sk) và /v1/widget/chat (token phiên)."""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Iterator
from dataclasses import asdict, dataclass
from datetime import date

from app.chat import (
    Prepared,
    answer_question,
    finalize_answer,
    load_tenant_context,
    prepare_answer,
)
from app.config import Settings
from app.conversation import Turn, hide_clarifying, rephrase_for_search, resolve_question
from app.db import connect
from app.embeddings import EmbeddingError, get_embedder, get_reranker
from app.errors import ApiError
from app.llm import LLMError, LLMProvider, iter_answer
from app.small_talk import small_talk

log = logging.getLogger(__name__)


def _retrieval_services(settings: Settings):
    """Embedder/reranker nếu đã cấu hình; cấu hình sai thì ghi log và dùng tìm từ khóa."""
    try:
        return get_embedder(settings), get_reranker(settings)
    except EmbeddingError as exc:
        log.error("Cấu hình embedding/rerank sai, dùng tìm từ khóa: %s", exc)
        return None, None


def _understand(provider: LLMProvider, question: str, history: list[Turn]) -> dict:
    """Câu xã giao thì khỏi gọi LLM; còn lại viết lại câu nối tiếp nếu có lượt trước."""
    kind = small_talk(question)
    if kind == "ack" and history and history[-1].clarifying_questions:
        kind = None  # "ok" có thể là câu trả lời cho điều bot vừa hỏi lại
    return {"small_talk": kind,
            "resolved": question if kind else resolve_question(provider, question, history)}


def handle_chat(
    *,
    tenant_id: str,
    question: str,
    session_id: str | None,
    as_of: date | None,
    provider: LLMProvider,
    settings: Settings,
    history: list[Turn] | None = None,
) -> dict:
    if len(question) > settings.max_input_chars:
        raise ApiError(422, "question_too_long", f"Câu hỏi tối đa {settings.max_input_chars} ký tự.")

    started = time.perf_counter()
    understood = _understand(provider, question, history or [])
    embedder, reranker = _retrieval_services(settings)
    with connect(tenant_id) as conn:
        try:
            tenant = load_tenant_context(conn, tenant_id)
        except LookupError as exc:
            raise ApiError(401, "tenant_inactive", "Tenant không tồn tại hoặc đã bị tạm ngưng.") from exc
        if not tenant.fields:
            raise ApiError(409, "no_fields_enabled", "Tenant chưa bật lĩnh vực tư vấn nào.")
        try:
            result = answer_question(conn, provider, settings, question=question, tenant=tenant, as_of=as_of,
                                     embedder=embedder, reranker=reranker, **understood,
                                     rephrase=lambda q: rephrase_for_search(provider, q))
        except LLMError as exc:
            log.warning("LLM lỗi: %s", exc)
            raise ApiError(502, "llm_error", "Không tạo được câu trả lời lúc này, vui lòng thử lại.") from exc
        conn.execute(
            "INSERT INTO request_log (id, tenant_id, session_id, status, latency_ms) "
            "VALUES (%s, %s, %s, %s, %s)",
            (result.request_id, tenant_id, session_id, result.status,
             int((time.perf_counter() - started) * 1000)),
        )
    payload = asdict(result)
    payload["as_of"] = result.as_of.isoformat()
    return payload


# ---------------------------------------------------------------- Trả lời dạng luồng (SSE)


@dataclass
class StreamPlan:
    prepared: Prepared
    tenant_id: str
    session_id: str | None
    started: float


def _result_payload(result) -> dict:
    payload = asdict(result)
    payload["as_of"] = result.as_of.isoformat()
    return payload


def _log_request(request_id: str, tenant_id: str, session_id: str | None, status: str,
                 started: float) -> None:
    try:
        with connect(tenant_id) as conn:
            conn.execute(
                "INSERT INTO request_log (id, tenant_id, session_id, status, latency_ms) "
                "VALUES (%s, %s, %s, %s, %s)",
                (request_id, tenant_id, session_id, status, int((time.perf_counter() - started) * 1000)))
    except Exception:  # ghi nhật ký không được làm hỏng luồng trả lời
        log.exception("Không ghi được request_log")


def begin_stream(
    *,
    tenant_id: str,
    question: str,
    session_id: str | None,
    as_of: date | None,
    settings: Settings,
    provider: LLMProvider,
    history: list[Turn] | None = None,
) -> StreamPlan:
    """Bước đồng bộ trước khi phát luồng: kiểm tra đầu vào và truy xuất.

    Lỗi (câu hỏi quá dài, tenant bị khóa...) được ném thành ApiError để trả về mã HTTP thường,
    trước khi bắt đầu luồng. Kết nối DB được đóng trước khi gọi LLM trả lời.
    """
    if len(question) > settings.max_input_chars:
        raise ApiError(422, "question_too_long", f"Câu hỏi tối đa {settings.max_input_chars} ký tự.")
    started = time.perf_counter()
    understood = _understand(provider, question, history or [])
    embedder, reranker = _retrieval_services(settings)
    with connect(tenant_id) as conn:
        try:
            tenant = load_tenant_context(conn, tenant_id)
        except LookupError as exc:
            raise ApiError(401, "tenant_inactive", "Tenant không tồn tại hoặc đã bị tạm ngưng.") from exc
        if not tenant.fields:
            raise ApiError(409, "no_fields_enabled", "Tenant chưa bật lĩnh vực tư vấn nào.")
        prepared = prepare_answer(conn, settings, question=question, tenant=tenant, as_of=as_of,
                                  embedder=embedder, reranker=reranker, **understood,
                                  rephrase=lambda q: rephrase_for_search(provider, q))
    return StreamPlan(prepared, tenant_id, session_id, started)


def sse(event: str, data: dict) -> bytes:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode()


def run_stream(plan: StreamPlan, provider: LLMProvider) -> Iterator[bytes]:
    """Phát các sự kiện SSE: `delta` (mẩu văn bản thô), rồi `final` (kết quả đã kiểm tra trích dẫn).

    Văn bản trong `delta` chưa qua kiểm tra: client phải thay bằng `final.answer` khi nhận được `final`.
    Có lỗi giữa chừng thì phát `error` (không phát `final`).
    """
    prepared, status = plan.prepared, "aborted"
    try:
        if prepared.request is None:
            status = prepared.result.status
            yield sse("final", _result_payload(prepared.result))
            return
        parts: list[str] = []
        try:
            for piece, shown in hide_clarifying(iter_answer(provider, prepared.request)):
                parts.append(piece)
                if shown:
                    yield sse("delta", {"text": shown})
        except LLMError as exc:
            log.warning("LLM lỗi khi phát luồng: %s", exc)
            status = "llm_error"
            yield sse("error", {"error": {
                "code": "llm_error", "message": "Không tạo được câu trả lời lúc này, vui lòng thử lại."}})
            return
        result = finalize_answer(prepared, "".join(parts))
        status = result.status
        yield sse("final", _result_payload(result))
    finally:  # chạy cả khi client ngắt kết nối giữa chừng
        _log_request(prepared.result.request_id, plan.tenant_id, plan.session_id, status, plan.started)
