"""Truy xuất đoạn luật liên quan.

1. Từ khóa: PostgreSQL full-text, không phân biệt dấu, có trọng số idf, thưởng cụm từ và tiêu đề.
2. Vector (tùy chọn, khi cấu hình embedding): độ tương đồng cosine trên chunk_embeddings.
3. Trộn hai danh sách bằng Reciprocal Rank Fusion, rồi (tùy chọn) rerank các ứng viên đầu.

Không cấu hình embedding, hoặc dịch vụ embedding/rerank lỗi, thì tự lùi về tìm từ khóa như trước.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from datetime import date

import numpy as np
import psycopg

from app.embeddings import Embedder, EmbeddingError, Reranker, normalize
from app.text import query_terms, token_list
from app.vector import INDEX

log = logging.getLogger(__name__)

# Điểm thưởng khi từ khóa nằm trong tiêu đề Điều (tiêu đề nói lên chủ đề của Điều).
TITLE_WEIGHT = 0.5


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
    rank: float
    coverage: float
    score: float = 0.0
    similarity: float | None = None  # cosine với câu hỏi (nếu có embedding)
    rerank_score: float | None = None


_ELIGIBLE = """
    d.effective_from <= %(as_of)s
    AND (d.effective_to IS NULL OR %(as_of)s < d.effective_to)
    AND EXISTS (SELECT 1 FROM document_fields df
                WHERE df.document_id = d.id AND df.field_code = ANY(%(fields)s))
"""

# Số đoạn đủ điều kiện chứa từng từ khóa (để tính trọng số hiếm/phổ biến) và tổng số đoạn đủ điều kiện.
_DF_SQL = f"""
SELECT t.term,
       (SELECT count(*) FROM chunks c JOIN documents d ON d.id = c.document_id
         WHERE c.search_tsv @@ to_tsquery('simple', t.term) AND {_ELIGIBLE}) AS df,
       (SELECT count(*) FROM chunks c JOIN documents d ON d.id = c.document_id
         WHERE {_ELIGIBLE}) AS total
FROM unnest(%(terms)s::text[]) AS t(term)
"""

_SQL = """
SELECT c.id AS chunk_id, d.id AS document_id, d.title AS document_title, d.doc_number,
       d.effective_from, d.effective_to, d.source_quality,
       c.citation, c.article, c.article_title, c.path, c.text,
       ARRAY(SELECT field_code FROM document_fields df2 WHERE df2.document_id = d.id) AS fields,
       ts_rank_cd(c.search_tsv, query.q) AS rank
FROM chunks c
JOIN documents d ON d.id = c.document_id,
     to_tsquery('simple', %(tsquery)s) AS query(q)
WHERE c.search_tsv @@ query.q
  AND d.effective_from <= %(as_of)s
  AND (d.effective_to IS NULL OR %(as_of)s < d.effective_to)
  AND EXISTS (SELECT 1 FROM document_fields df
              WHERE df.document_id = d.id AND df.field_code = ANY(%(fields)s))
ORDER BY rank DESC, d.hierarchy_level ASC, c.id
LIMIT %(pool)s
"""


_BY_IDS_SQL = """
SELECT c.id AS chunk_id, d.id AS document_id, d.title AS document_title, d.doc_number,
       d.effective_from, d.effective_to, d.source_quality,
       c.citation, c.article, c.article_title, c.path, c.text,
       ARRAY(SELECT field_code FROM document_fields df2 WHERE df2.document_id = d.id) AS fields,
       0::float8 AS rank
FROM chunks c JOIN documents d ON d.id = c.document_id
WHERE c.id = ANY(%(ids)s)
"""

_ELIGIBLE_IDS_SQL = f"""
SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE {_ELIGIBLE}
"""


def _similarities(conn: psycopg.Connection, embedder: Embedder, question: str, *,
                  fields: list[str], as_of: date) -> list[tuple[int, float]]:
    """Độ tương đồng của mọi đoạn đủ điều kiện có embedding, giảm dần. Lỗi dịch vụ -> danh sách rỗng."""
    try:
        qvec = normalize(embedder.embed_query(question))
    except EmbeddingError as exc:
        log.warning("Embedding câu hỏi lỗi, dùng tìm từ khóa: %s", exc)
        return []
    eligible = {r["id"] for r in conn.execute(_ELIGIBLE_IDS_SQL, {"as_of": as_of, "fields": fields})}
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
    terms = query_terms(question)
    params = {"tsquery": " | ".join(terms), "as_of": as_of, "fields": fields, "pool": pool, "terms": terms}
    kw_rows = conn.execute(_SQL, params).fetchall() if terms else []

    sims = _similarities(conn, embedder, question, fields=fields, as_of=as_of) if embedder else []
    sim_of = dict(sims)
    vec_top = [cid for cid, _ in sims[:pool]]
    if not kw_rows and not vec_top:
        return []

    have = {r["chunk_id"] for r in kw_rows}
    extra = [cid for cid in vec_top if cid not in have]
    rows = list(kw_rows)
    if extra:
        rows += conn.execute(_BY_IDS_SQL, {"ids": extra}).fetchall()

    # Trọng số idf: từ hiếm (hoặc không có trong kho) quan trọng hơn từ phổ biến. Từ khóa vắng hẳn
    # khỏi kho vẫn tính vào mẫu số, nên câu hỏi ngoài phạm vi có độ phủ thấp.
    weight: dict[str, float] = {}
    if terms:
        df_rows = conn.execute(_DF_SQL, params).fetchall()
        total = df_rows[0]["total"] if df_rows else 0
        weight = {r["term"]: math.log((total + 1) / (r["df"] + 1)) + 1.0 for r in df_rows}
    weight_sum = sum(weight.values()) or 1.0

    hits: list[Hit] = []
    for row in rows:
        tokens = token_list(f"{row['article_title']} {row['text']}")
        present = set(tokens)
        coverage = sum(weight[t] for t in terms if t in present) / weight_sum
        title_present = set(token_list(row["article_title"]))
        title_cov = sum(weight[t] for t in terms if t in title_present) / weight_sum
        # Thưởng cho cụm hai từ liền nhau trùng với câu hỏi (ví dụ "thanh lap").
        pairs = set(zip(tokens, tokens[1:], strict=False))
        q_pairs = list(zip(terms, terms[1:], strict=False))
        phrase = sum(1 for p in q_pairs if p in pairs) / len(q_pairs) if q_pairs else 0.0
        hits.append(Hit(coverage=coverage, score=coverage + 0.25 * phrase + TITLE_WEIGHT * title_cov,
                        similarity=sim_of.get(row["chunk_id"]), **{**row, "rank": float(row["rank"])}))

    if vec_top:
        kw_order = sorted((h for h in hits if h.chunk_id in have), key=lambda h: (-h.score, -h.rank))
        fused: dict[int, float] = {}
        for pos, h in enumerate(kw_order):
            fused[h.chunk_id] = fused.get(h.chunk_id, 0.0) + 1.0 / (rrf_k + pos + 1)
        for pos, cid in enumerate(vec_top):
            fused[cid] = fused.get(cid, 0.0) + 1.0 / (rrf_k + pos + 1)
        for h in hits:
            h.score = fused.get(h.chunk_id, 0.0)
        hits.sort(key=lambda h: (-h.score, -(h.similarity or 0.0), h.chunk_id))
    else:
        hits.sort(key=lambda h: (-h.score, -h.rank))

    if reranker and hits:
        hits = _rerank(reranker, question, hits, rerank_top)
    return hits[:limit]
