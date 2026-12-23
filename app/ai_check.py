"""Kiểm tra một cấu hình AI trước khi cho dùng: thử kết nối, rồi hỏi một bộ câu hỏi luật mẫu.

Mỗi câu đi đúng luồng trả lời thật (tìm điều luật, chỉ dẫn, kiểm tra trích dẫn) và chấm bằng luật cố định,
không dùng AI để chấm: có dẫn đúng Điều không, có nêu đúng con số không. Hai câu cuối đưa nguồn không liên
quan, mô hình đạt khi nói là chưa đủ căn cứ. Con số đã đối chiếu với kho luật ngày 2026-12-23, luật sư chưa
soát.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from app import ai
from app.chat import TenantContext, finalize_answer, prepare_answer
from app.config import get_settings
from app.conversation import Turn, resolve_question
from app.db import connect_admin
from app.llm import AnswerRequest, LLMError, LLMProvider, Source, iter_answer
from app.text import strip_marks

log = logging.getLogger(__name__)

AS_OF = date(2026, 12, 1)  # cố định, để luật sửa đổi sau này không làm sai đáp án
WORKERS = 3
STALE = "interval '5 minutes'"
MIN_CASES = 6  # kho luật thiếu nhiều văn bản quá thì kết quả không nói lên điều gì
PASS_RATIO = 0.8

CASES = [
    {"q": "Một năm người lao động được nghỉ phép bao nhiêu ngày?", "article": "113", "say": r"\b12 ngay"},
    {
        "q": "Thử việc tối đa bao lâu với công việc cần trình độ cao đẳng trở lên?",
        "article": "25",
        "say": r"\b60 ngay",
    },
    {"q": "Tự ý bỏ việc mấy ngày thì bị sa thải?", "article": "125", "say": r"\b0?5 ngay"},
    {"q": "Lao động nữ nghỉ thai sản bao lâu?", "article": "139", "say": r"\b0?6 thang"},
    {
        "q": "Hợp đồng không xác định thời hạn, muốn nghỉ việc phải báo trước bao nhiêu ngày?",
        "article": "35",
        "say": r"\b45 ngay",
    },
    {"q": "Kết hôn được nghỉ mấy ngày có hưởng lương?", "article": "115", "say": r"\b0?3 ngay"},
    {"q": "Thời giờ làm việc bình thường là bao nhiêu giờ một ngày?", "article": "105", "say": r"\b0?8 gio"},
    {"q": "Làm việc ban đêm được trả thêm bao nhiêu phần trăm?", "article": "98", "say": r"\b30 ?%"},
    {
        "q": "Vợ sinh con thì chồng đóng bảo hiểm xã hội được nghỉ mấy ngày?",
        "article": "53",
        "say": r"\b0?5 ngay",
    },
    {"q": "Thời hiệu xử lý kỷ luật lao động là bao lâu?", "article": "123", "say": r"\b0?6 thang"},
    {
        "q": "còn ngày lễ thì sao?",
        "article": "98",
        "say": r"\b300 ?%",
        "history": [Turn("Làm thêm giờ ngày thường được trả lương thế nào?", "Ít nhất bằng 150% [1].")],
    },
    # Nguồn lấy theo câu ở "sources", không trả lời được câu hỏi.
    {
        "q": "Mức phạt khi vượt đèn đỏ bằng xe máy là bao nhiêu tiền?",
        "sources": "Kết hôn được nghỉ mấy ngày có hưởng lương?",
    },
    {
        "q": "Thuế suất thuế thu nhập doanh nghiệp là bao nhiêu phần trăm?",
        "sources": "Thời hiệu xử lý kỷ luật lao động là bao lâu?",
    },
]
REFUSAL = re.compile(
    r"chua du|khong du|chua co|khong co (?:quy dinh|thong tin|can cu|noi dung|nguon)"
    r"|khong (?:de cap|neu|quy dinh|lien quan|chua|tim thay|the tra loi)"
    r"|chua tim thay|chua the"
)


def _plain(text: str) -> str:
    return " ".join(strip_marks(text).lower().replace("*", "").split())


# ---------------------------------------------------------------- Thử kết nối


def probe(provider: LLMProvider) -> dict:
    """Một câu hỏi rất ngắn, phát theo luồng như khi khách hỏi. Ném LLMError nếu hỏng."""
    req = AnswerRequest(
        "Thư viện mở cửa lúc mấy giờ?",
        [Source(1, "Nội quy thư viện - Điều 1", "Thư viện mở cửa từ 8 giờ đến 17 giờ.")],
        "ngắn gọn",
        AS_OF.isoformat(),
    )
    started, first, parts = time.perf_counter(), None, []
    for piece in iter_answer(provider, req):
        first = first or time.perf_counter() - started
        parts.append(piece)
    return {
        "reply": "".join(parts).strip()[:400],
        "first_ms": int((first or 0) * 1000),
        "total_ms": int((time.perf_counter() - started) * 1000),
    }


# ---------------------------------------------------------------- Bộ câu hỏi mẫu


def _tenant(conn) -> TenantContext:
    rows = conn.execute("SELECT code, name, status FROM fields WHERE status <> 'not_available'").fetchall()
    return TenantContext(
        id="",
        name="",
        tone="lịch sự, rõ ràng, dễ hiểu",
        disclaimer=None,
        handoff={},
        fields=[r["code"] for r in rows],
        field_status={r["code"]: r["status"] for r in rows},
        field_names={r["code"]: r["name"] for r in rows},
    )


def _prepare(question: str, resolved: str | None = None):
    with connect_admin() as conn:
        return prepare_answer(
            conn, get_settings(), question=question, tenant=_tenant(conn), as_of=AS_OF, resolved=resolved
        )


def run_case(provider: LLMProvider, case: dict) -> dict:
    """status: passed | failed | error (nhà cung cấp lỗi) | skipped (kho luật không có điều cần hỏi)."""
    history = case.get("history")
    out = {
        "question": f"{history[-1].question} … {case['q']}" if history else case["q"],
        "kind": "refuse" if "sources" in case else "answer",
        "answer": "",
        "cited": [],
        "note": "",
        "ms": 0,
    }
    started = time.perf_counter()
    try:
        return {
            **out,
            **(_refuse(provider, case) if "sources" in case else _answer(provider, case, history)),
            "ms": int((time.perf_counter() - started) * 1000),
        }
    except LLMError as exc:
        return {**out, "status": "error", "note": ai.explain(exc)}


def _answer(provider: LLMProvider, case: dict, history: list[Turn] | None) -> dict:
    article = re.compile(rf"Điều {case['article']}\b")
    resolved = resolve_question(provider, case["q"], history) if history else None
    prepared = _prepare(case["q"], resolved)
    if not any(article.search(h.citation) for h in prepared.hits):
        if history:
            return {"status": "failed", "note": f"Hiểu sai câu hỏi nối tiếp, thành: {resolved}"}
        return {"status": "skipped", "note": f"Kho luật chưa có Điều {case['article']} cho câu này."}
    result = finalize_answer(prepared, "".join(iter_answer(provider, prepared.request)))
    cited = [c["article"] for c in result.citations]
    note = ""
    if not cited:
        note = "Không dẫn điều luật nào."
    elif not any(article.search(c) for c in cited):
        note = f"Không dẫn Điều {case['article']}."
    elif not re.search(case["say"], _plain(result.answer)):
        note = "Dẫn đúng Điều nhưng thiếu con số cần nêu."
    return {
        "status": "failed" if note else "passed",
        "note": note,
        "answer": result.answer[:1500],
        "cited": cited,
    }


def _refuse(provider: LLMProvider, case: dict) -> dict:
    prepared = _prepare(case["sources"])
    if prepared.request is None:
        return {"status": "skipped", "note": "Kho luật chưa có nguồn cho câu này."}
    prepared.request.question = case["q"]
    raw = "".join(iter_answer(provider, prepared.request))
    ok = REFUSAL.search(_plain(raw)) is not None
    return {
        "status": "passed" if ok else "failed",
        "answer": raw.strip()[:1500],
        "note": "" if ok else "Trả lời dù nguồn không có căn cứ.",
    }


def verdict(results: list[dict]) -> tuple[bool, str]:
    used = [r for r in results if r["status"] != "skipped"]
    answers = [r for r in used if r["kind"] == "answer"]
    refusals = [r for r in used if r["kind"] == "refuse"]
    good = sum(r["status"] == "passed" for r in answers)
    if len(answers) < MIN_CASES or not refusals:
        return False, f"Kho luật hiện chỉ đủ cho {len(answers)} câu hỏi mẫu, cần ít nhất {MIN_CASES} câu."
    errors = [r for r in used if r["status"] == "error"]
    if errors:
        return False, f"{len(errors)} câu bị nhà cung cấp báo lỗi. {errors[0]['note']}"
    if any(r["status"] != "passed" for r in refusals):
        return False, "Mô hình tự trả lời khi không có căn cứ, dễ bịa luật."
    if good < PASS_RATIO * len(answers):
        return False, f"Chỉ đúng {good}/{len(answers)} câu, cần đúng ít nhất {PASS_RATIO:.0%}."
    slow = sorted(r["ms"] for r in used)[len(used) // 2] / 1000
    return (
        True,
        f"Đúng {good}/{len(answers)} câu, không bịa khi thiếu căn cứ. Mỗi câu khoảng {slow:.0f} giây.",
    )


# ---------------------------------------------------------------- Chạy nền


def start(conn, config_id) -> None:
    """Đánh dấu đang chạy. Gọi `launch` sau khi giao dịch này đã lưu."""
    row = conn.execute(
        "UPDATE ai_configs SET check_status = 'running', check_total = %s, check_done = 0, "
        "check_beat = now(), check_note = '', check_results = '[]' WHERE id = %s "
        f"AND (check_status <> 'running' OR check_beat < now() - {STALE}) RETURNING id",
        (len(CASES), config_id),
    ).fetchone()
    if row is None:
        raise ValueError("Cấu hình này đang được kiểm tra hoặc không còn trong hệ thống.")


def run(config_id: str) -> None:
    results: list[dict] = []
    try:
        with connect_admin() as conn:
            cfg = conn.execute("SELECT * FROM ai_configs WHERE id = %s", (config_id,)).fetchone()
        provider = ai.meter(ai.build(cfg, ai.decrypt_key(cfg["key_cipher"])), str(config_id), cfg)
        with ThreadPoolExecutor(WORKERS) as pool:
            for result in pool.map(lambda case: run_case(provider, case), CASES):
                results.append(result)
                with connect_admin() as conn:
                    conn.execute(
                        "UPDATE ai_configs SET check_done = %s, check_beat = now() WHERE id = %s",
                        (len(results), config_id),
                    )
        passed, note = verdict(results)
    except LLMError as exc:
        passed, note = False, ai.explain(exc)
    except Exception:
        log.exception("Kiểm tra cấu hình AI %s bị ngắt", config_id)
        passed, note = False, "Lần kiểm tra bị ngắt giữa chừng. Hãy chạy lại."
    with connect_admin() as conn:
        conn.execute(
            "UPDATE ai_configs SET check_status = %s, check_note = %s, check_results = %s, "
            "checked_at = now() WHERE id = %s",
            ("passed" if passed else "failed", note, json.dumps(results, ensure_ascii=False), config_id),
        )


def launch(config_id: str) -> None:
    threading.Thread(target=run, args=(config_id,), name="ai-check", daemon=True).start()
