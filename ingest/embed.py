"""Tạo embedding cho các đoạn luật chưa có (theo mô hình đang cấu hình).

    python -m ingest.embed            # chỉ làm các đoạn còn thiếu
    python -m ingest.embed --rebuild  # xóa embedding của mô hình này rồi làm lại tất cả

Cần EMBEDDING_PROVIDER / EMBEDDING_MODEL / EMBEDDING_API_KEY trong .env và DATABASE_URL trỏ tới vai trò
chủ sở hữu (vai trò chạy API không có quyền ghi). Chạy lại sau mỗi lần nạp luật mới hoặc đổi mô hình.
"""

from __future__ import annotations

import argparse
import sys

import numpy as np
import psycopg

from app.config import get_settings
from app.db import connect
from app.embeddings import Embedder, EmbeddingError, get_embedder
from app.vector import to_bytes

BATCH = 64
MAX_CHARS = 6000


def chunk_text(row: dict) -> str:
    return f"{row['document_title']} - {row['citation']}\n{row['text']}"[:MAX_CHARS]


def embed_missing(conn: psycopg.Connection, embedder: Embedder, *, batch: int = BATCH,
                  rebuild: bool = False, progress=None) -> int:
    """Trả về số đoạn vừa được tạo embedding."""
    if rebuild:
        conn.execute("DELETE FROM chunk_embeddings WHERE model = %s", (embedder.model,))
        conn.commit()
    rows = conn.execute(
        """
        SELECT c.id, c.citation, c.text, d.title AS document_title
        FROM chunks c JOIN documents d ON d.id = c.document_id
        WHERE NOT EXISTS (SELECT 1 FROM chunk_embeddings e WHERE e.chunk_id = c.id AND e.model = %s)
        ORDER BY c.id
        """, (embedder.model,)).fetchall()
    done = 0
    for i in range(0, len(rows), batch):
        part = rows[i:i + batch]
        vectors = embedder.embed_documents([chunk_text(r) for r in part])
        with conn.transaction(), conn.cursor() as cur:
            for r, v in zip(part, vectors, strict=True):
                arr = np.asarray(v, dtype=np.float32)
                n = float(np.linalg.norm(arr))
                if n == 0:
                    raise EmbeddingError(f"Vector rỗng cho đoạn {r['id']}.")
                cur.execute(
                    "INSERT INTO chunk_embeddings (chunk_id, model, dim, embedding) VALUES (%s, %s, %s, %s) "
                    "ON CONFLICT (chunk_id, model) DO UPDATE SET dim = EXCLUDED.dim, "
                    "embedding = EXCLUDED.embedding, created_at = now()",
                    (r["id"], embedder.model, arr.shape[0], to_bytes(arr / n)))
        conn.commit()  # lưu từng lô: lỗi giữa chừng thì chạy lại sẽ tiếp tục từ đoạn còn thiếu
        done += len(part)
        if progress:
            progress(done, len(rows))
    return done


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m ingest.embed", description=__doc__)
    p.add_argument("--rebuild", action="store_true")
    p.add_argument("--batch", type=int, default=BATCH)
    a = p.parse_args(argv)
    try:
        embedder = get_embedder(get_settings())
    except EmbeddingError as exc:
        print(f"LỖI: {exc}", file=sys.stderr)
        return 1
    if embedder is None:
        print("LỖI: chưa đặt EMBEDDING_PROVIDER trong .env.", file=sys.stderr)
        return 1
    try:
        with connect() as conn:
            n = embed_missing(conn, embedder, batch=a.batch, rebuild=a.rebuild,
                              progress=lambda d, t: print(f"  {d}/{t}", flush=True))
    except EmbeddingError as exc:
        print(f"LỖI: {exc}", file=sys.stderr)
        return 1
    print(f"Đã tạo embedding cho {n} đoạn (mô hình {embedder.model}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
