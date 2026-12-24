"""Luồng trả lời: truy xuất -> kiểm tra căn cứ -> LLM -> kiểm tra trích dẫn.

Nguyên tắc: không có căn cứ thì không gọi LLM; trích dẫn trả về luôn lấy từ đoạn luật đã truy xuất,
không lấy từ chữ do mô hình viết.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date

import psycopg

from app.config import Settings
from app.conversation import split_clarifying
from app.embeddings import Embedder, Reranker
from app.llm import AnswerRequest, LLMProvider, Source
from app.retrieval import Hit, search
from app.small_talk import small_talk_reply
from app.text import strip_marks

DEFAULT_DISCLAIMER = "Thông tin chỉ mang tính tham khảo, không thay thế tư vấn của luật sư."
NO_BASIS_MESSAGE = (
    "Mình chưa tìm thấy căn cứ pháp lý phù hợp trong phạm vi dữ liệu hiện có để trả lời câu hỏi này. "
    "Bạn có thể nêu rõ hơn vấn đề (ví dụ loại hợp đồng, đối tượng, tình huống) hoặc liên hệ người tư vấn."
)
CLARIFY_MESSAGE = "Mình cần biết thêm một chút để tra đúng quy định cho trường hợp của bạn."
SOURCE_SCOPE = "van_ban_trung_uong"

# Cụm từ (đã bỏ dấu) cho thấy vụ việc rủi ro cao -> khuyến nghị chuyển người thật.
HANDOFF_TRIGGERS = (
    "khoi kien", "toa an", "hinh su", "bi bat", "bi truy to", "bi khoi to", "tu hinh", "ly hon",
    "tranh chap dat", "bi cong an", "bao hiem tu ky",
)

_MARKER = re.compile(r"\[(\d{1,2})\]")


@dataclass
class TenantContext:
    id: str
    name: str
    tone: str
    disclaimer: str | None
    handoff: dict
    fields: list[str]
    field_status: dict[str, str]
    field_names: dict[str, str] = field(default_factory=dict)


@dataclass
class ChatResult:
    answer: str
    # answered | small_talk | needs_clarification | insufficient_basis | handoff_recommended
    status: str
    as_of: date
    source_scope: str = SOURCE_SCOPE
    handoff: dict = field(default_factory=lambda: {"recommended": False, "reason": None, "channel": None})
    citations: list[dict] = field(default_factory=list)
    clarifying_questions: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    disclaimer: str = DEFAULT_DISCLAIMER
    resolved_question: str | None = None  # câu hỏi nối tiếp sau khi viết lại; None nếu dùng nguyên câu gốc
    request_id: str = field(default_factory=lambda: str(uuid.uuid4()))


def load_tenant_context(conn: psycopg.Connection, tenant_id: str) -> TenantContext:
    t = conn.execute(
        "SELECT id, name FROM tenants WHERE id = %s AND status = 'active'", (tenant_id,)
    ).fetchone()
    if t is None:
        raise LookupError("tenant không tồn tại hoặc đã bị tạm ngưng")
    cfg = conn.execute("SELECT tone, disclaimer, handoff FROM tenant_configs WHERE tenant_id = %s",
                       (tenant_id,)).fetchone() or {}
    rows = conn.execute(
        "SELECT f.code, f.name, f.status FROM tenant_fields tf JOIN fields f ON f.code = tf.field_code "
        "WHERE tf.tenant_id = %s AND f.status <> 'not_available'", (tenant_id,)).fetchall()
    return TenantContext(
        id=str(t["id"]), name=t["name"], tone=cfg.get("tone", "lịch sự, rõ ràng, dễ hiểu"),
        disclaimer=cfg.get("disclaimer"), handoff=cfg.get("handoff") or {},
        fields=[r["code"] for r in rows], field_status={r["code"]: r["status"] for r in rows},
        field_names={r["code"]: r["name"] for r in rows},
    )


def _handoff_reason(question: str) -> str | None:
    plain = strip_marks(question).lower()
    for trig in HANDOFF_TRIGGERS:
        if trig in plain:
            return f"Câu hỏi liên quan đến vụ việc rủi ro cao ({trig})."
    return None


def _no_basis(result: ChatResult) -> ChatResult:
    """Không đủ căn cứ: không đưa câu trả lời; nếu vụ việc rủi ro cao vẫn khuyến nghị chuyển người thật."""
    result.answer = NO_BASIS_MESSAGE
    result.citations = []
    result.status = "handoff_recommended" if result.handoff["recommended"] else "insufficient_basis"
    return result


def _source_label(hit: Hit) -> str:
    """Kèm tên chương, mục: nhiều điều chỉ đúng cho một đối tượng mà trong nội dung điều không nhắc lại."""
    where = f" ({' > '.join(hit.path)})" if hit.path else ""
    return f"{hit.document_title} - {hit.citation}{where}"


def _citation(hit: Hit, as_of: date) -> dict:
    return {
        "document": hit.document_title,
        "doc_number": hit.doc_number,
        "article": hit.citation,
        "path": hit.path,
        "effective_status": "in_force",
        "effective_from": (hit.law_effective_from or hit.effective_from).isoformat(),
        "version_from": hit.effective_from.isoformat(),
        "as_of": as_of.isoformat(),
        "source_quality": hit.source_quality,
        "text_excerpt": hit.text[:400],
        "chunk_id": hit.chunk_id,
    }


@dataclass
class Prepared:
    """Kết quả bước truy xuất. `request` là None khi không cần gọi LLM (đã có kết quả cuối trong `result`)."""

    result: ChatResult
    tenant: TenantContext
    hits: list[Hit] = field(default_factory=list)
    request: AnswerRequest | None = None


# Câu nối tiếp sau khi viết lại mang thêm lời kể nên độ phủ từ khóa thấp hơn câu hỏi thẳng.
FOLLOW_UP_COVERAGE = 0.75


def _has_basis(top: Hit, settings: Settings, *, follow_up: bool = False) -> bool:
    """Đoạn đứng đầu đủ căn cứ nếu đạt ngưỡng từ khóa, hoặc ngưỡng ngữ nghĩa nếu có cấu hình."""
    if top.coverage >= settings.retrieval_min_coverage * (FOLLOW_UP_COVERAGE if follow_up else 1.0):
        return True
    if (settings.retrieval_min_similarity is not None and top.similarity is not None
            and top.similarity >= settings.retrieval_min_similarity):
        return True
    return (settings.retrieval_min_rerank_score is not None and top.rerank_score is not None
            and top.rerank_score >= settings.retrieval_min_rerank_score)


def prepare_answer(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    question: str,
    tenant: TenantContext,
    as_of: date | None = None,
    embedder: Embedder | None = None,
    reranker: Reranker | None = None,
    resolved: str | None = None,
    small_talk: str | None = None,
    rephrase: Callable[[str], str] | None = None,
) -> Prepared:
    """Truy xuất và kiểm tra căn cứ. Dùng chung cho trả lời một lần và trả lời dạng luồng.

    `resolved`: câu hỏi nối tiếp đã viết lại cho đủ nghĩa (app/conversation.py); dùng để tra cứu và trả lời.
    `rephrase`: khi câu hỏi không tìm ra căn cứ, đổi nó sang thuật ngữ luật để tìm thêm một lần.
    `small_talk`: loại câu xã giao (app/small_talk.py); trả lời ngay, không tra cứu.
    """
    as_of = as_of or date.today()
    result = ChatResult(answer="", status="insufficient_basis", as_of=as_of,
                        disclaimer=tenant.disclaimer or DEFAULT_DISCLAIMER)

    if small_talk:
        result.status = "small_talk"
        result.answer = small_talk_reply(small_talk, tenant.fields, tenant.field_names)
        return Prepared(result, tenant)

    reason = _handoff_reason(question) or _handoff_reason(resolved or "")
    if resolved and resolved != question:
        result.resolved_question = question = resolved
    if reason:
        result.handoff = {"recommended": True, "reason": reason, "channel": tenant.handoff or None}

    def find(query: str) -> list[Hit]:
        """Các đoạn luật cho `query`; rỗng nếu đoạn đứng đầu chưa đủ căn cứ."""
        found = search(conn, query, fields=tenant.fields, as_of=as_of, limit=settings.retrieval_top_k,
                       pool=settings.retrieval_pool, embedder=embedder, reranker=reranker,
                       rrf_k=settings.retrieval_rrf_k, rerank_top=settings.rerank_top_n)
        follow_up = result.resolved_question is not None
        return found if found and _has_basis(found[0], settings, follow_up=follow_up) else []

    hits = find(question)
    if not hits and rephrase:
        query = rephrase(question)
        if query != question:
            hits = find(query)
    if not hits:
        return Prepared(_no_basis(result), tenant)

    sources = [Source(i, _source_label(h), h.text) for i, h in enumerate(hits, 1)]
    request = AnswerRequest(question=question, sources=sources, tone=tenant.tone, as_of=as_of.isoformat())
    return Prepared(result, tenant, hits, request)


def finalize_answer(prepared: Prepared, raw: str) -> ChatResult:
    """Kiểm tra trích dẫn trong câu trả lời của mô hình và dựng kết quả cuối."""
    result, hits, tenant = prepared.result, prepared.hits, prepared.tenant
    as_of = result.as_of

    raw, result.clarifying_questions = split_clarifying(raw)
    cited: list[int] = []
    for m in _MARKER.finditer(raw):
        n = int(m.group(1))
        if 1 <= n <= len(hits) and n not in cited:
            cited.append(n)
    if not cited:  # mô hình không dựa vào nguồn nào -> không tin câu trả lời
        if not result.clarifying_questions:
            return _no_basis(result)
        result.answer = CLARIFY_MESSAGE  # chỉ giữ câu hỏi lại, bỏ mọi lời không có căn cứ
        result.status = "handoff_recommended" if result.handoff["recommended"] else "needs_clarification"
        return result

    # Bỏ các dấu [n] không hợp lệ để không dẫn người dùng tới nguồn không tồn tại.
    clean = _MARKER.sub(lambda m: m.group(0) if 1 <= int(m.group(1)) <= len(hits) else "", raw)
    result.answer = clean
    result.citations = [_citation(hits[n - 1], as_of) for n in cited]
    result.status = "handoff_recommended" if result.handoff["recommended"] else "answered"

    used_fields = {f for n in cited for f in hits[n - 1].fields}
    for f in sorted(used_fields):
        if tenant.field_status.get(f) == "experimental":
            name = tenant.field_names.get(f, f)
            result.warnings.append(f"Lĩnh vực '{name}' đang ở mức thử nghiệm, chưa được luật sư xác nhận.")
    if any(hits[n - 1].source_quality == "ocr_unverified" for n in cited):
        result.warnings.append("Một số nguồn trích dẫn lấy từ bản quét chưa được đối chiếu.")
    return result


def answer_question(
    conn: psycopg.Connection,
    provider: LLMProvider,
    settings: Settings,
    *,
    question: str,
    tenant: TenantContext,
    as_of: date | None = None,
    embedder: Embedder | None = None,
    reranker: Reranker | None = None,
    resolved: str | None = None,
    small_talk: str | None = None,
    rephrase: Callable[[str], str] | None = None,
) -> ChatResult:
    prepared = prepare_answer(conn, settings, question=question, tenant=tenant, as_of=as_of,
                              embedder=embedder, reranker=reranker, resolved=resolved, small_talk=small_talk,
                              rephrase=rephrase)
    if prepared.request is None:
        return prepared.result
    return finalize_answer(prepared, provider.generate(prepared.request))
