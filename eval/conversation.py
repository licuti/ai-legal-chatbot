"""Đo hội thoại nhiều lượt và việc hỏi lại (cần DB đã nạp luật và một LLM thật; có tốn lượt gọi).

    python -m eval.conversation [--split dev|holdout] [--raw] [--verbose]

- followup / topic: câu mới sau khi viết lại có tìm ra đúng điều luật không (`--raw`: không dùng lượt trước).
- offtopic: câu mới không thuộc phạm vi dữ liệu, bot không được trả lời.
- clarify / complete: bot có hỏi lại khi thiếu dữ kiện, và có im lặng khi câu hỏi đã đủ không.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from app.chat import TenantContext, _has_basis, finalize_answer, prepare_answer
from app.config import get_settings
from app.conversation import Turn, resolve_question
from app.db import connect
from app.embeddings import get_embedder, get_reranker
from app.llm import LLMError, get_provider
from app.retrieval import search

GOLD = "eval/golden/conversation.jsonl"


def run(item: dict, *, raw: bool, settings, provider, tenant: TenantContext, embedder, reranker) -> dict:
    history = [] if raw else [Turn(**t) for t in item["history"]]
    started = time.perf_counter()
    try:
        question = resolve_question(provider, item["question"], history)
        out = {"kind": item["kind"], "question": item["question"], "resolved": question,
               "rewrite_s": round(time.perf_counter() - started, 1)}
        with connect() as conn:
            hits = search(conn, question, fields=tenant.fields, as_of=date.today(),
                          limit=settings.retrieval_top_k, pool=settings.retrieval_pool, embedder=embedder,
                          reranker=reranker, rrf_k=settings.retrieval_rrf_k, rerank_top=settings.rerank_top_n)
            want = [(item["doc_number"], a) for a in item["expected_articles"]]
            ranks = [(h.doc_number, h.article) for h in hits]
            out |= {"top1": ranks[:1] != [] and ranks[0] in want, "topk": any(r in want for r in ranks),
                    "basis": bool(hits) and _has_basis(hits[0], settings,
                                                       follow_up=question != item["question"]),
                    "coverage": round(hits[0].coverage, 2) if hits else 0, "ranks": [r[1] for r in ranks]}
            prepared = prepare_answer(conn, settings, question=item["question"], tenant=tenant,
                                      embedder=embedder, reranker=reranker, resolved=question)
        if item["kind"] != "topic" and not raw:
            result = prepared.result
            if prepared.request is not None:
                result = finalize_answer(prepared, provider.generate(prepared.request))
            out |= {"status": result.status, "answer": result.answer[:200],
                    "asked": result.clarifying_questions}
    except LLMError as exc:
        return {"kind": item["kind"], "question": item["question"], "error": str(exc)}
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--gold", default=GOLD)
    ap.add_argument("--split", choices=["dev", "holdout"])
    ap.add_argument("--kind", action="append")
    ap.add_argument("--raw", action="store_true", help="bỏ qua các lượt trước (mốc so sánh)")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args(argv)

    settings = get_settings()
    with open(args.gold, encoding="utf-8") as fh:
        gold = [json.loads(line) for line in fh if line.strip()]
    gold = [g for g in gold if args.split in (None, g["split"]) and (not args.kind or g["kind"] in args.kind)]
    with connect() as conn:
        fields = [r["code"] for r in conn.execute("SELECT code FROM fields WHERE status <> 'not_available'")]
    tenant = TenantContext(id="", name="eval", tone="lịch sự, rõ ràng, dễ hiểu", disclaimer=None, handoff={},
                           fields=fields, field_status={})
    services = {"settings": settings, "provider": get_provider(settings), "tenant": tenant,
                "embedder": get_embedder(settings), "reranker": get_reranker(settings)}
    with ThreadPoolExecutor(args.workers) as pool:
        rows = list(pool.map(lambda g: run(g, raw=args.raw, **services), gold))

    for kind in ("followup", "topic", "offtopic", "clarify", "complete"):
        group = [r for r in rows if r["kind"] == kind]
        ok = [r for r in group if "error" not in r]
        if not group:
            continue
        line = (f"{kind} ({len(group)} câu): đúng ở vị trí 1 = {sum(r['top1'] for r in ok)}, "
                f"trong top-{settings.retrieval_top_k} = {sum(r['topk'] for r in ok)}, "
                f"đủ căn cứ = {sum(r['basis'] for r in ok)}")
        if kind in ("clarify", "complete"):
            line += f", có hỏi lại = {sum(bool(r['asked']) for r in ok)}"
        elif ok and not args.raw:
            line += f", viết lại trung bình {sum(r['rewrite_s'] for r in ok) / len(ok):.1f}s"
        if kind in ("followup", "offtopic") and not args.raw:
            line += f", trả lời có trích dẫn = {sum(r['status'] == 'answered' for r in ok)}"
        print(line + (f", lỗi LLM = {len(group) - len(ok)}" if len(ok) < len(group) else ""))
    if args.verbose:
        for r in rows:
            print(json.dumps(r, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
