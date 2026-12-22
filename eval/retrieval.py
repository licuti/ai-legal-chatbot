"""Đo chất lượng truy xuất trên bộ câu hỏi chuẩn (JSONL).

    python -m eval.retrieval [--gold eval/golden/retrieval_seed.jsonl] [--verbose]

Mỗi dòng: {"question", "in_scope", "doc_number", "expected_articles"} (câu ngoài phạm vi: in_scope=false).
Chỉ đo bước truy xuất + ngưỡng "đủ căn cứ" (chưa gồm LLM). Cần DB đã nạp luật và tenant bật các lĩnh vực.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date

from app.chat import _has_basis
from app.config import get_settings
from app.db import connect
from app.embeddings import get_embedder, get_reranker
from app.retrieval import search

DEFAULT_GOLD = "eval/golden/retrieval_seed.jsonl"


def evaluate(gold: list[dict], fields: list[str], *, top_k: int, min_coverage: float,
             as_of: date | None = None, verbose: bool = False,
             embedder=None, reranker=None, settings=None) -> dict:
    as_of = as_of or date.today()
    stats = {"in_scope": 0, "hit1": 0, "hit_k": 0, "answered_in": 0, "out_scope": 0, "rejected_out": 0,
             "sim_in": [], "sim_out": [], "rerank_in": [], "rerank_out": []}
    extra = {}
    if settings is not None:
        extra = {"pool": settings.retrieval_pool, "rrf_k": settings.retrieval_rrf_k,
                 "rerank_top": settings.rerank_top_n}
    with connect() as conn:
        for item in gold:
            hits = search(conn, item["question"], fields=fields, as_of=as_of, limit=top_k,
                          embedder=embedder, reranker=reranker, **extra)
            if hits and settings is not None:
                answered = _has_basis(hits[0], settings)
            else:
                answered = bool(hits) and hits[0].coverage >= min_coverage
            side = "in" if item.get("in_scope", True) else "out"
            if hits and hits[0].similarity is not None:
                stats[f"sim_{side}"].append(hits[0].similarity)
            if hits and hits[0].rerank_score is not None:
                stats[f"rerank_{side}"].append(hits[0].rerank_score)
            shown = [f"{h.doc_number.split('/')[0]}:{h.article}({h.coverage:.2f})" for h in hits[:3]]
            if item.get("in_scope", True):
                stats["in_scope"] += 1
                exp = set(item["expected_articles"])
                doc = item.get("doc_number")  # cùng số Điều ở văn bản khác không được tính là đúng

                def right(h, exp=exp, doc=doc) -> bool:
                    return h.article in exp and (doc is None or h.doc_number == doc)

                ok1 = answered and right(hits[0])
                okk = answered and any(right(h) for h in hits)
                stats["hit1"] += ok1
                stats["hit_k"] += okk
                stats["answered_in"] += answered
                if verbose or not ok1:
                    print(f"{'OK ' if ok1 else ('~k ' if okk else 'SAI')} {item['question'][:70]} "
                          f"| mong đợi {sorted(exp)} | được {shown}")
            else:
                stats["out_scope"] += 1
                stats["rejected_out"] += not answered
                if verbose or answered:
                    tag = "OK " if not answered else "LỌT"
                    print(f"{tag} [ngoài phạm vi] {item['question'][:60]} | {shown}")
    return stats


def _print_calibration(st: dict) -> None:
    for name in ("sim", "rerank"):
        inside, outside = sorted(st[f"{name}_in"]), sorted(st[f"{name}_out"])
        if not inside and not outside:
            continue
        print(f"\nĐiểm {name} của đoạn đứng đầu:")
        if inside:
            print(f"  trong phạm vi : min {inside[0]:.3f}, trung vị {inside[len(inside) // 2]:.3f}")
        if outside:
            print(f"  ngoài phạm vi : max {outside[-1]:.3f}, trung vị {outside[len(outside) // 2]:.3f}")
        print("  Ngưỡng nên nằm giữa max(ngoài phạm vi) và min(trong phạm vi); nếu hai khoảng chồng lên nhau "
              "thì không nên dùng điểm này làm cổng.")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m eval.retrieval", description=__doc__)
    p.add_argument("--gold", default=DEFAULT_GOLD)
    p.add_argument("--fields", default="lao_dong,bao_hiem_xa_hoi")
    p.add_argument("--verbose", action="store_true")
    p.add_argument("--keyword-only", action="store_true", help="bỏ qua embedding/rerank (để so sánh)")
    p.add_argument("--calibrate", action="store_true",
                   help="in phân bố điểm đứng đầu của câu trong/ngoài phạm vi để chọn ngưỡng")
    a = p.parse_args(argv)
    s = get_settings()
    embedder = reranker = None
    if not a.keyword_only:
        embedder, reranker = get_embedder(s), get_reranker(s)
    mode = "chỉ từ khóa"
    if embedder:
        mode = "lai (từ khóa + vector" + (" + rerank)" if reranker else ")")
    print(f"Chế độ: {mode}")
    with open(a.gold, encoding="utf-8") as fh:
        gold = [json.loads(line) for line in fh if line.strip()]
    st = evaluate(gold, [f for f in a.fields.split(",") if f], top_k=s.retrieval_top_k,
                  min_coverage=s.retrieval_min_coverage, verbose=a.verbose,
                  embedder=embedder, reranker=reranker, settings=s)
    n_in, n_out = st["in_scope"], st["out_scope"]
    print(f"\nTrong phạm vi ({n_in} câu): đúng ở vị trí 1 = {st['hit1']}/{n_in}, "
          f"có trong top-{s.retrieval_top_k} = {st['hit_k']}/{n_in}, "
          f"được trả lời = {st['answered_in']}/{n_in}")
    print(f"Ngoài phạm vi ({n_out} câu): từ chối đúng = {st['rejected_out']}/{n_out}")
    if a.calibrate:
        _print_calibration(st)
    return 0


if __name__ == "__main__":
    sys.exit(main())
