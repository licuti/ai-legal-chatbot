"""Embedding và rerank: giao diện chung + cài đặt.

- `HttpEmbedder`: gọi API Voyage hoặc API tương thích OpenAI (cần khóa).
- `HashingEmbedder`: băm từ/cụm từ vào vector cố định, không cần khóa. KHÔNG có ngữ nghĩa (không hiểu từ
  đồng nghĩa); chỉ để thử luồng và chạy test, không dùng cho sản phẩm thật.
- `VoyageReranker`: xếp hạng lại các đoạn ứng viên theo câu hỏi.

Mọi lỗi gọi dịch vụ ngoài được gói thành `EmbeddingError`; nơi gọi (retrieval) bắt lỗi này và lùi về
tìm từ khóa, nên sự cố của nhà cung cấp không làm hỏng việc trả lời.
"""

from __future__ import annotations

import hashlib
from functools import lru_cache
from typing import Protocol

import httpx
import numpy as np

from app.config import Settings
from app.text import token_list

VOYAGE_BASE = "https://api.voyageai.com/v1"
OPENAI_BASE = "https://api.openai.com/v1"
BATCH_SIZE = 64


class EmbeddingError(Exception):
    pass


class Embedder(Protocol):
    model: str

    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class Reranker(Protocol):
    def rerank(self, query: str, documents: list[str]) -> list[float]:
        """Trả về điểm liên quan cho từng tài liệu, cùng thứ tự đầu vào (cao hơn = liên quan hơn)."""
        ...


def normalize(vec: list[float] | np.ndarray) -> np.ndarray:
    v = np.asarray(vec, dtype=np.float32)
    n = float(np.linalg.norm(v))
    return v / n if n > 0 else v


class HashingEmbedder:
    """Vector túi-từ băm (từ đơn + cặp từ liền nhau). Chỉ để thử và test."""

    def __init__(self, dim: int = 512) -> None:
        self.dim = dim
        self.model = f"hash-{dim}"

    def _vec(self, text: str) -> list[float]:
        tokens = token_list(text)
        feats = tokens + [f"{a}_{b}" for a, b in zip(tokens, tokens[1:], strict=False)]
        v = np.zeros(self.dim, dtype=np.float32)
        for f in feats:
            h = int.from_bytes(hashlib.blake2b(f.encode("utf-8"), digest_size=8).digest(), "big")
            v[h % self.dim] += 1.0 if (h >> 63) & 1 else -1.0
        return normalize(v).tolist()

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vec(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vec(text)


class HttpEmbedder:
    def __init__(self, provider: str, model: str, api_key: str, *, base_url: str = "",
                 dimension: int | None = None, timeout: float = 15.0,
                 transport: httpx.BaseTransport | None = None) -> None:
        if provider not in ("voyage", "openai"):
            raise EmbeddingError(f"EMBEDDING_PROVIDER không hợp lệ: {provider}")
        if not api_key:
            raise EmbeddingError("Thiếu EMBEDDING_API_KEY.")
        if not model:
            raise EmbeddingError("Thiếu EMBEDDING_MODEL.")
        self.provider, self.model, self._dimension = provider, model, dimension
        base = (base_url or (VOYAGE_BASE if provider == "voyage" else OPENAI_BASE)).rstrip("/")
        self._url = f"{base}/embeddings"
        self._client = httpx.Client(timeout=timeout, transport=transport, headers={
            "Authorization": f"Bearer {api_key}", "Content-Type": "application/json"})

    def _call(self, inputs: list[str], input_type: str) -> list[list[float]]:
        payload: dict = {"model": self.model, "input": inputs}
        if self.provider == "voyage":
            payload["input_type"] = input_type
            if self._dimension:
                payload["output_dimension"] = self._dimension
        elif self._dimension:
            payload["dimensions"] = self._dimension
        try:
            resp = self._client.post(self._url, json=payload)
            resp.raise_for_status()
            body = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise EmbeddingError(f"Gọi embedding thất bại: {exc.__class__.__name__}") from exc
        items = body.get("data") if isinstance(body, dict) else body
        try:
            ordered = sorted(items, key=lambda it: it.get("index", 0))
            vectors = [list(map(float, it["embedding"])) for it in ordered]
        except (TypeError, KeyError, ValueError, AttributeError) as exc:
            raise EmbeddingError("Phản hồi embedding không đúng định dạng.") from exc
        if len(vectors) != len(inputs):
            raise EmbeddingError("Số vector trả về không khớp số đầu vào.")
        return vectors

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), BATCH_SIZE):
            out.extend(self._call(texts[i:i + BATCH_SIZE], "document"))
        return out

    def embed_query(self, text: str) -> list[float]:
        return self._call([text], "query")[0]


class VoyageReranker:
    def __init__(self, model: str, api_key: str, *, base_url: str = "", timeout: float = 15.0,
                 transport: httpx.BaseTransport | None = None) -> None:
        if not api_key:
            raise EmbeddingError("Thiếu khóa API cho rerank.")
        if not model:
            raise EmbeddingError("Thiếu RERANK_MODEL.")
        self._model = model
        self._url = f"{(base_url or VOYAGE_BASE).rstrip('/')}/rerank"
        self._client = httpx.Client(timeout=timeout, transport=transport, headers={
            "Authorization": f"Bearer {api_key}", "Content-Type": "application/json"})

    def rerank(self, query: str, documents: list[str]) -> list[float]:
        if not documents:
            return []
        try:
            resp = self._client.post(self._url, json={
                "model": self._model, "query": query, "documents": documents, "truncation": True})
            resp.raise_for_status()
            body = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise EmbeddingError(f"Gọi rerank thất bại: {exc.__class__.__name__}") from exc
        items = body.get("data") if isinstance(body, dict) else body
        scores: list[float | None] = [None] * len(documents)
        try:
            for it in items:
                scores[int(it["index"])] = float(it["relevance_score"])
        except (TypeError, KeyError, ValueError, IndexError) as exc:
            raise EmbeddingError("Phản hồi rerank không đúng định dạng.") from exc
        if any(s is None for s in scores):
            raise EmbeddingError("Rerank không trả điểm cho mọi tài liệu.")
        return [float(s) for s in scores if s is not None]


@lru_cache(maxsize=4)
def _embedder(provider: str, model: str, key: str, base_url: str, dim: int | None,
              timeout: float) -> Embedder | None:
    if not provider:
        return None
    if provider == "hash":
        return HashingEmbedder(dim or 512)
    return HttpEmbedder(provider, model, key, base_url=base_url, dimension=dim, timeout=timeout)


def get_embedder(settings: Settings) -> Embedder | None:
    """None nếu chưa cấu hình embedding. Cấu hình sai thì ném EmbeddingError."""
    return _embedder(settings.embedding_provider, settings.embedding_model, settings.embedding_api_key,
                     settings.embedding_base_url, settings.embedding_dimension,
                     settings.embedding_timeout_seconds)


@lru_cache(maxsize=4)
def _reranker(provider: str, model: str, key: str, timeout: float) -> Reranker | None:
    if not provider:
        return None
    if provider != "voyage":
        raise EmbeddingError(f"RERANK_PROVIDER không hợp lệ: {provider}")
    return VoyageReranker(model, key, timeout=timeout)


def get_reranker(settings: Settings) -> Reranker | None:
    return _reranker(settings.rerank_provider, settings.rerank_model,
                     settings.rerank_api_key or settings.embedding_api_key,
                     settings.embedding_timeout_seconds)
