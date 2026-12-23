"""Truy xuất đoạn luật liên quan.

1. Từ khóa: BM25 trong bộ nhớ (app/lexical.py), có dấu nếu câu hỏi có dấu, có bảng từ đồng nghĩa.
2. Vector (tùy chọn, khi cấu hình embedding): độ tương đồng cosine trên chunk_embeddings.
3. Trộn hai danh sách bằng Reciprocal Rank Fusion, rồi (tùy chọn) rerank các ứng viên đầu.

Không cấu hình embedding, hoặc dịch vụ embedding/rerank lỗi, thì tự lùi về tìm từ khóa như trước.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date

import numpy as np
import psycopg

from app.embeddings import Embedder, EmbeddingError, Reranker, normalize
from app.lexical import LEXICAL
from app.vector import INDEX

log = logging.getLogger(__name__)


@dataclass
class Hit:
    chunk_id: int
    document_id: int
    document_title: str
    doc_number: str
    effective_from: date
    effective_to: date | None
    source_quality: str
    fields: list[str]
    citation: str
    article: str
    article_title: str
    path: list[str]
    text: str
    coverage: float
    score: float = 0.0
    similarity: float | None = None  # cosine với câu hỏi (nếu có embedding)
    rerank_score: float | None = None
    law_effective_from: date | None = None  # ngày luật gốc có hiệu lực; effective_from là của bản đang dùng


_ELIGIBLE = """
    d.effective_from <= %(as_of)s
    AND (d.effective_to IS NULL OR %(as_of)s < d.effective_to)
    AND EXISTS (SELECT 1 FROM document_fields df
                WHERE df.document_id = d.id AND df.field_code = ANY(%(fields)s))
"""

_BY_IDS_SQL = """
SELECT c.id AS chunk_id, d.id AS document_id, d.title AS document_title, d.doc_number,
       d.effective_from, d.effective_to, d.source_quality,
       (SELECT min(effective_from) FROM documents o WHERE o.doc_number = d.doc_number) AS law_effective_from,
       c.citation, c.article, c.article_title, c.path, c.text,
       ARRAY(SELECT field_code FROM document_fields df2 WHERE df2.document_id = d.id) AS fields
FROM chunks c JOIN documents d ON d.id = c.document_id
WHERE c.id = ANY(%(ids)s)
"""

_ELIGIBLE_IDS_SQL = f"""
SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE {_ELIGIBLE}
"""


def _similarities(conn: psycopg.Connection, embedder: Embedder, question: str,
                  eligible: set[int]) -> list[tuple[int, float]]:
    """Độ tương đồng của mọi đoạn đủ điều kiện có embedding, giảm dần. Lỗi dịch vụ -> danh sách rỗng."""
    try:
        qvec = normalize(embedder.embed_query(question))
    except EmbeddingError as exc:
        log.warning("Embedding câu hỏi lỗi, dùng tìm từ khóa: %s", exc)
        return []
    return INDEX.search(conn, embedder.model, np.asarray(qvec), eligible)


def _rerank(reranker: Reranker, question: str, hits: list[Hit], top_n: int) -> list[Hit]:
    head, tail = hits[:top_n], hits[top_n:]
    docs = [f"{h.document_title} - {h.citation}\n{h.text[:2000]}" for h in head]
    try:
        scores = reranker.rerank(question, docs)
    except EmbeddingError as exc:
        log.warning("Rerank lỗi, giữ thứ tự trộn: %s", exc)
        return hits
    for h, sc in zip(head, scores, strict=True):
        h.rerank_score = sc
    head.sort(key=lambda h: -(h.rerank_score or 0.0))
    return head + tail


def search(
    conn: psycopg.Connection,
    question: str,
    *,
    fields: list[str],
    as_of: date,
    limit: int = 5,
    pool: int = 30,
    embedder: Embedder | None = None,
    reranker: Reranker | None = None,
    rrf_k: int = 60,
    rerank_top: int = 20,
) -> list[Hit]:
    """Trả về tối đa `limit` đoạn.

    Chỉ lấy văn bản còn hiệu lực tại `as_of` và thuộc các lĩnh vực đã bật. Chỉ có từ khóa: xếp theo
    điểm từ khóa. Có embedding: trộn từ khóa và vector (RRF). Có reranker: xếp lại `rerank_top` đoạn đầu.
    """
    if not fields:
        return []
    eligible = {r["id"] for r in conn.execute(_ELIGIBLE_IDS_SQL, {"as_of": as_of, "fields": fields})}
    lexical = LEXICAL.search(conn, question, eligible)
    kw_top = sorted(lexical, key=lambda cid: (-lexical[cid].score, cid))[:pool]
    sims = _similarities(conn, embedder, question, eligible) if embedder else []
    sim_of = dict(sims)
    vec_top = [cid for cid, _ in sims[:pool]]

    if vec_top:
        score: dict[int, float] = {}
        for ranking in (kw_top, vec_top):
            for pos, cid in enumerate(ranking):
                score[cid] = score.get(cid, 0.0) + 1.0 / (rrf_k + pos + 1)
    else:
        score = {cid: lexical[cid].score for cid in kw_top}
    if not score:
        return []

    rows = conn.execute(_BY_IDS_SQL, {"ids": list(score)}).fetchall()
    hits = [Hit(coverage=lexical[r["chunk_id"]].coverage if r["chunk_id"] in lexical else 0.0,
                score=score[r["chunk_id"]], similarity=sim_of.get(r["chunk_id"]), **r)
            for r in rows]
    hits.sort(key=lambda h: (-h.score, -(h.similarity or 0.0), h.chunk_id))

    if reranker and hits:
        hits = _rerank(reranker, question, hits, rerank_top)
    return hits[:limit]
