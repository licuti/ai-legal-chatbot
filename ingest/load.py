"""Nạp các đoạn đã tách (JSONL) vào kho luật.

    python -m ingest.load FILE.jsonl --doc-number 45/2019/QH14 --title "Bộ luật Lao động 2019" \
        --effective-from 2021-01-01 --fields lao_dong

Chạy lại với cùng (số hiệu, ngày hiệu lực) sẽ thay toàn bộ đoạn của văn bản đó (idempotent).
Từ chối nạp nếu danh sách Điều có thiếu/trùng/sai thứ tự, trừ khi có --force.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

import psycopg

from app.db import connect
from ingest.splitter import validate_articles


class LoadError(Exception):
    pass


def read_chunks(path: str | Path) -> list[dict]:
    with Path(path).open(encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def load_document(
    conn: psycopg.Connection,
    chunks: list[dict],
    *,
    doc_number: str,
    title: str,
    effective_from: date,
    fields: list[str],
    doc_type: str = "luat",
    hierarchy_level: int = 3,
    source_url: str | None = None,
    source_quality: str = "official_text",
    effective_to: date | None = None,
    force: bool = False,
) -> tuple[int, list[str]]:
    """Ghi văn bản và các đoạn vào DB. Trả về (document_id, cảnh báo)."""
    if not chunks:
        raise LoadError("Không có đoạn nào để nạp.")
    if not fields:
        raise LoadError("Phải gán ít nhất một lĩnh vực cho văn bản.")

    articles: list[str] = []
    for c in chunks:
        if not articles or articles[-1] != c["article"]:
            articles.append(c["article"])
    warnings = validate_articles(articles)
    if warnings and not force:
        detail = " | ".join(warnings[:5])
        raise LoadError(f"Danh sách Điều có vấn đề (dùng --force nếu đã kiểm tra): {detail}")

    known = {r["code"] for r in conn.execute("SELECT code FROM fields")}
    unknown = [f for f in fields if f not in known]
    if unknown:
        raise LoadError(f"Lĩnh vực không tồn tại: {', '.join(unknown)}")

    content_hash = hashlib.sha256("\n".join(c["text"] for c in chunks).encode("utf-8")).hexdigest()
    with conn.transaction():
        row = conn.execute(
            """
            INSERT INTO documents (doc_number, title, doc_type, hierarchy_level, effective_from,
                                   effective_to, source_url, source_quality, content_hash)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (doc_number, effective_from) DO UPDATE SET
                title = EXCLUDED.title, doc_type = EXCLUDED.doc_type,
                hierarchy_level = EXCLUDED.hierarchy_level, effective_to = EXCLUDED.effective_to,
                source_url = EXCLUDED.source_url, source_quality = EXCLUDED.source_quality,
                content_hash = EXCLUDED.content_hash, ingested_at = now()
            RETURNING id
            """,
            (doc_number, title, doc_type, hierarchy_level, effective_from, effective_to,
             source_url, source_quality, content_hash),
        ).fetchone()
        doc_id = row["id"]
        conn.execute("DELETE FROM chunks WHERE document_id = %s", (doc_id,))
        conn.execute("DELETE FROM document_fields WHERE document_id = %s", (doc_id,))
        for f in fields:
            conn.execute("INSERT INTO document_fields (document_id, field_code) VALUES (%s, %s)", (doc_id, f))
        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO chunks (document_id, ordinal, path, article, article_title, clauses,
                                    part_index, part_count, citation, text)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                [
                    (doc_id, c["ordinal"], c["path"], c["article"], c["article_title"], c["clauses"],
                     c["part_index"], c["part_count"], c["citation"], c["text"])
                    for c in chunks
                ],
            )
    return doc_id, warnings


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m ingest.load", description=__doc__)
    p.add_argument("jsonl")
    p.add_argument("--doc-number", required=True)
    p.add_argument("--title", required=True)
    p.add_argument("--effective-from", required=True, type=date.fromisoformat)
    p.add_argument("--effective-to", type=date.fromisoformat)
    p.add_argument("--fields", required=True, help="Mã lĩnh vực, cách nhau bằng dấu phẩy")
    p.add_argument("--doc-type", default="luat")
    p.add_argument("--hierarchy-level", type=int, default=3)
    p.add_argument("--source-url")
    p.add_argument("--source-quality", choices=["official_text", "ocr_unverified"], default="official_text")
    p.add_argument("--force", action="store_true")
    a = p.parse_args(argv)

    chunks = read_chunks(a.jsonl)
    try:
        with connect() as conn:
            doc_id, warnings = load_document(
                conn, chunks, doc_number=a.doc_number, title=a.title, effective_from=a.effective_from,
                fields=[f.strip() for f in a.fields.split(",") if f.strip()], doc_type=a.doc_type,
                hierarchy_level=a.hierarchy_level, source_url=a.source_url,
                source_quality=a.source_quality, effective_to=a.effective_to, force=a.force,
            )
    except LoadError as exc:
        print(f"LỖI: {exc}", file=sys.stderr)
        return 1
    for w in warnings:
        print(f"CẢNH BÁO (đã bỏ qua do --force): {w}")
    print(f"Đã nạp văn bản id={doc_id}: {len(chunks)} đoạn.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
