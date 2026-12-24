from datetime import date

import numpy as np
import pytest

from app.admin import create_key, create_tenant
from app.chat import _has_basis
from app.config import Settings, get_settings
from app.embeddings import EmbeddingError, HashingEmbedder, normalize
from app.main import create_app
from app.retrieval import search
from app.vector import INDEX
from ingest.embed import embed_missing
from ingest.load import load_document

TODAY = date(2026, 12, 21)
F = ["lao_dong"]


@pytest.fixture(autouse=True)
def _fresh_index():
    INDEX.clear()
    yield
    INDEX.clear()


class TargetEmbedder:
    """Trả về đúng vector của một đoạn cho mọi câu hỏi (mô phỏng khớp ngữ nghĩa hoàn hảo)."""

    def __init__(self, base: HashingEmbedder, target_text: str) -> None:
        self.model = base.model
        self._v = base.embed_query(target_text)

    def embed_query(self, text):
        return self._v

    def embed_documents(self, texts):  # không dùng
        raise AssertionError


class BrokenEmbedder:
    model = "hash-512"

    def embed_query(self, text):
        raise EmbeddingError("hỏng")


@pytest.fixture
def embedded(conn, sample_doc):
    emb = HashingEmbedder(512)
    n = embed_missing(conn, emb)
    assert n > 0
    return emb


def test_embed_missing_is_idempotent_and_resumable(conn, sample_doc):
    emb = HashingEmbedder(64)
    total = conn.execute("SELECT count(*) AS n FROM chunks").fetchone()["n"]
    assert embed_missing(conn, emb, batch=3) == total
    assert embed_missing(conn, emb) == 0
    conn.execute("DELETE FROM chunk_embeddings WHERE chunk_id = (SELECT min(chunk_id) FROM chunk_embeddings)")
    assert embed_missing(conn, emb) == 1
    assert embed_missing(conn, emb, rebuild=True) == total


def test_stored_vectors_are_unit_length(conn, embedded):
    row = conn.execute("SELECT embedding, dim FROM chunk_embeddings LIMIT 1").fetchone()
    v = np.frombuffer(bytes(row["embedding"]), dtype="<f4")
    assert len(v) == row["dim"] == 512 and abs(float(np.linalg.norm(v)) - 1.0) < 1e-4


def test_vector_finds_chunk_when_keywords_match_nothing(conn, embedded):
    target = conn.execute("SELECT id, text FROM chunks WHERE article = '5' LIMIT 1").fetchone()
    # câu hỏi không có từ khóa nào trong kho, chỉ vector dẫn tới Điều 5
    q = "zzzz qqqq"
    assert search(conn, q, fields=F, as_of=TODAY) == []
    hits = search(conn, q, fields=F, as_of=TODAY, embedder=TargetEmbedder(embedded, target["text"]))
    assert hits and hits[0].chunk_id == target["id"]
    assert hits[0].similarity > 0.9  # văn bản nhúng có thêm tiêu đề và trích dẫn
    assert hits[0].coverage == 0.0


def test_hybrid_matches_keyword_results_when_vector_agrees(conn, embedded):
    q = "Điều kiện thành lập câu lạc bộ là gì?"
    kw = search(conn, q, fields=F, as_of=TODAY)
    hy = search(conn, q, fields=F, as_of=TODAY, embedder=embedded)
    assert kw[0].article == hy[0].article == "4"
    assert hy[0].similarity is not None


def test_embedding_failure_falls_back_to_keyword(conn, embedded):
    q = "Điều kiện thành lập câu lạc bộ là gì?"
    kw = search(conn, q, fields=F, as_of=TODAY)
    fb = search(conn, q, fields=F, as_of=TODAY, embedder=BrokenEmbedder())
    assert [h.chunk_id for h in fb] == [h.chunk_id for h in kw]
    assert all(h.similarity is None for h in fb)


def test_vector_respects_effective_date_and_fields(conn, embedded):
    target = conn.execute("SELECT text FROM chunks WHERE article = '4' LIMIT 1").fetchone()["text"]
    emb = TargetEmbedder(embedded, target)
    assert search(conn, "zzzz", fields=F, as_of=date(2019, 12, 31), embedder=emb) == []  # chưa có hiệu lực
    assert search(conn, "zzzz", fields=["bao_hiem_xa_hoi"], as_of=TODAY, embedder=emb) == []
    assert search(conn, "zzzz", fields=[], as_of=TODAY, embedder=emb) == []


def test_embeddings_of_other_model_are_ignored(conn, embedded):
    other = HashingEmbedder(256)
    assert search(conn, "Điều kiện thành lập câu lạc bộ", fields=F, as_of=TODAY, embedder=other)[0].similarity is None


def test_index_reloads_after_reingest(conn, sample_chunks, sample_doc, embedded):
    q = "zzzz"
    target = conn.execute("SELECT text FROM chunks WHERE article = '4' LIMIT 1").fetchone()["text"]
    emb = TargetEmbedder(embedded, target)
    assert search(conn, q, fields=F, as_of=TODAY, embedder=emb)
    # nạp lại luật -> đoạn mới, embedding cũ bị xóa theo (ON DELETE CASCADE)
    load_document(conn, sample_chunks, doc_number="99/2099/QH15", title="Luật Mẫu",
                  effective_from=date(2020, 1, 1), fields=F, force=True)
    assert conn.execute("SELECT count(*) AS n FROM chunk_embeddings").fetchone()["n"] == 0
    assert search(conn, q, fields=F, as_of=TODAY, embedder=emb) == []
    embed_missing(conn, embedded)
    assert search(conn, q, fields=F, as_of=TODAY, embedder=emb)


class ReverseReranker:
    def rerank(self, query, documents):
        return [float(i) for i in range(len(documents))]  # tài liệu cuối điểm cao nhất


class BrokenReranker:
    def rerank(self, query, documents):
        raise EmbeddingError("hỏng")


def test_reranker_reorders_and_sets_scores(conn, embedded):
    q = "Điều kiện thành lập câu lạc bộ là gì?"
    base = search(conn, q, fields=F, as_of=TODAY, embedder=embedded, limit=5)
    rr = search(conn, q, fields=F, as_of=TODAY, embedder=embedded, reranker=ReverseReranker(), limit=5,
                rerank_top=5)
    assert len(base) > 1
    assert [h.chunk_id for h in rr] == [h.chunk_id for h in base][::-1]
    assert rr[0].rerank_score == len(base) - 1


def test_reranker_failure_keeps_order(conn, embedded):
    q = "Điều kiện thành lập câu lạc bộ là gì?"
    base = search(conn, q, fields=F, as_of=TODAY, embedder=embedded)
    rr = search(conn, q, fields=F, as_of=TODAY, embedder=embedded, reranker=BrokenReranker())
    assert [h.chunk_id for h in rr] == [h.chunk_id for h in base]


def test_reranker_works_without_embedder(conn, sample_doc):
    hits = search(conn, "Điều kiện thành lập câu lạc bộ", fields=F, as_of=TODAY, reranker=ReverseReranker())
    assert hits and hits[0].rerank_score is not None


def test_basis_gate_thresholds(conn, embedded):
    target = conn.execute("SELECT text FROM chunks WHERE article = '5' LIMIT 1").fetchone()["text"]
    hit = search(conn, "zzzz", fields=F, as_of=TODAY, embedder=TargetEmbedder(embedded, target))[0]
    assert hit.coverage == 0.0
    assert not _has_basis(hit, Settings())  # mặc định: chỉ xét từ khóa
    assert _has_basis(hit, Settings(retrieval_min_similarity=0.5))
    assert not _has_basis(hit, Settings(retrieval_min_similarity=1.1))
    hit.rerank_score = 0.8
    assert _has_basis(hit, Settings(retrieval_min_rerank_score=0.7))
    assert not _has_basis(hit, Settings(retrieval_min_rerank_score=0.9))


def test_api_uses_hybrid_and_survives_bad_embedding_config(settings_env, conn, sample_doc, monkeypatch):
    from fastapi.testclient import TestClient

    tenant = create_tenant(conn, "T", ["lao_dong"], [], "api")
    key = create_key(conn, tenant, "sk")
    q = {"question": "Điều kiện thành lập câu lạc bộ là gì?"}

    monkeypatch.setenv("EMBEDDING_PROVIDER", "hash")
    get_settings.cache_clear()
    embed_missing(conn, HashingEmbedder(512))
    with TestClient(create_app()) as c:
        r = c.post("/v1/chat", json=q, headers={"Authorization": f"Bearer {key}"})
        assert r.status_code == 200 and r.json()["status"] == "answered"
        assert r.json()["citations"][0]["article"].endswith("Điều 4")

    # cấu hình sai (thiếu khóa) -> vẫn trả lời bằng tìm từ khóa
    monkeypatch.setenv("EMBEDDING_PROVIDER", "voyage")
    monkeypatch.setenv("EMBEDDING_MODEL", "voyage-3.5")
    monkeypatch.setenv("EMBEDDING_API_KEY", "")
    get_settings.cache_clear()
    with TestClient(create_app()) as c:
        r = c.post("/v1/chat", json=q, headers={"Authorization": f"Bearer {key}"})
        assert r.status_code == 200 and r.json()["status"] == "answered"
    get_settings.cache_clear()


def test_normalize_helper_used_by_search():
    assert float(np.linalg.norm(normalize([3.0, 4.0]))) == pytest.approx(1.0)
