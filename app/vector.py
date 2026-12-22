"""Chỉ mục vector trong bộ nhớ tiến trình (numpy), nạp từ bảng chunk_embeddings.

Vì sao không dùng pgvector ngay: chạy trên mọi PostgreSQL (kể cả bản Windows của Laragon), không cần cài
extension, kiểm thử được đầy đủ. Với vài nghìn đến vài chục nghìn đoạn, nhân ma trận chỉ tốn vài mili giây.
Xem docs/adr/0008-tim-kiem-lai.md về lúc nào cần chuyển sang pgvector.

Chỉ mục tự nạp lại khi số lượng hoặc id lớn nhất của embedding thay đổi (ví dụ sau khi nạp lại luật).
"""

from __future__ import annotations

import logging
import threading

import numpy as np
import psycopg

log = logging.getLogger(__name__)


class VectorIndex:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._state: dict[str, tuple[tuple[int, int], np.ndarray, np.ndarray]] = {}

    def _signature(self, conn: psycopg.Connection, model: str) -> tuple[int, int]:
        row = conn.execute(
            "SELECT count(*) AS n, coalesce(max(chunk_id), 0) AS m FROM chunk_embeddings WHERE model = %s",
            (model,)).fetchone()
        return int(row["n"]), int(row["m"])

    def _load(self, conn: psycopg.Connection, model: str, sig: tuple[int, int]):
        rows = conn.execute(
            "SELECT chunk_id, dim, embedding FROM chunk_embeddings WHERE model = %s ORDER BY chunk_id",
            (model,)).fetchall()
        if not rows:
            return sig, np.zeros(0, dtype=np.int64), np.zeros((0, 0), dtype=np.float32)
        dim = rows[0]["dim"]
        good = [r for r in rows if r["dim"] == dim]
        if len(good) != len(rows):
            log.warning("Embedding mô hình %s có nhiều số chiều khác nhau; chỉ dùng %d/%d dòng.",
                        model, len(good), len(rows))
        ids = np.fromiter((r["chunk_id"] for r in good), dtype=np.int64, count=len(good))
        mat = np.empty((len(good), dim), dtype=np.float32)
        for i, r in enumerate(good):
            mat[i] = np.frombuffer(bytes(r["embedding"]), dtype="<f4")
        return sig, ids, mat

    def search(self, conn: psycopg.Connection, model: str, query: np.ndarray,
               eligible_ids: set[int], limit: int | None = None) -> list[tuple[int, float]]:
        """Trả về [(chunk_id, độ tương đồng cosine)] giảm dần, chỉ trong `eligible_ids`."""
        sig = self._signature(conn, model)
        with self._lock:
            cached = self._state.get(model)
            if cached is None or cached[0] != sig:
                cached = self._load(conn, model, sig)
                self._state[model] = cached
            _, ids, mat = cached
        if len(ids) == 0 or not eligible_ids:
            return []
        if mat.shape[1] != query.shape[0]:
            log.warning("Số chiều vector câu hỏi (%d) khác chỉ mục (%d); bỏ qua tìm vector.",
                        query.shape[0], mat.shape[1])
            return []
        mask = np.isin(ids, np.fromiter(eligible_ids, dtype=np.int64, count=len(eligible_ids)))
        if not mask.any():
            return []
        sel_ids, sims = ids[mask], mat[mask] @ query.astype(np.float32)
        k = len(sims) if limit is None else min(limit, len(sims))
        if k >= len(sims):
            top = np.argsort(-sims)
        else:
            top = np.argpartition(-sims, k - 1)[:k]
            top = top[np.argsort(-sims[top])]
        return [(int(sel_ids[i]), float(sims[i])) for i in top]

    def clear(self) -> None:
        with self._lock:
            self._state.clear()


INDEX = VectorIndex()


def to_bytes(vec: np.ndarray) -> bytes:
    return np.asarray(vec, dtype="<f4").tobytes()
