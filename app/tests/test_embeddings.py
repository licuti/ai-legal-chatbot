import json

import httpx
import numpy as np
import pytest

from app.config import Settings
from app.embeddings import (
    EmbeddingError,
    HashingEmbedder,
    HttpEmbedder,
    VoyageReranker,
    get_embedder,
    get_reranker,
    normalize,
)


def _transport(handler):
    return httpx.MockTransport(handler)


def test_hashing_embedder_is_deterministic_and_unit_length():
    e = HashingEmbedder(128)
    a, b = e.embed_query("Điều kiện thành lập câu lạc bộ"), e.embed_query("điều kiện thành lập câu lạc bộ")
    assert a == b
    assert abs(np.linalg.norm(a) - 1.0) < 1e-5
    similar = float(np.dot(a, e.embed_query("thành lập câu lạc bộ cần điều kiện gì")))
    unrelated = float(np.dot(a, e.embed_query("mức lương tối thiểu vùng")))
    assert similar > unrelated


def test_normalize_zero_vector_is_safe():
    assert float(np.linalg.norm(normalize([0.0, 0.0]))) == 0.0


def test_voyage_embedder_request_and_response_order():
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content)
        seen.append((str(req.url), req.headers["authorization"], body))
        # trả về đảo thứ tự để kiểm tra việc sắp theo index
        data = [{"index": i, "embedding": [float(i), 1.0]} for i in range(len(body["input"]))][::-1]
        return httpx.Response(200, json={"data": data})

    e = HttpEmbedder("voyage", "voyage-3.5", "k", dimension=512, transport=_transport(handler))
    vecs = e.embed_documents(["a", "b", "c"])
    assert vecs == [[0.0, 1.0], [1.0, 1.0], [2.0, 1.0]]
    url, auth, body = seen[0]
    assert url == "https://api.voyageai.com/v1/embeddings" and auth == "Bearer k"
    assert body["input_type"] == "document" and body["output_dimension"] == 512
    e.embed_query("q")
    assert seen[1][2]["input_type"] == "query"


def test_embedder_batches_large_inputs():
    calls = []

    def handler(req):
        n = len(json.loads(req.content)["input"])
        calls.append(n)
        return httpx.Response(200, json={"data": [{"index": i, "embedding": [1.0]} for i in range(n)]})

    e = HttpEmbedder("voyage", "m", "k", transport=_transport(handler))
    assert len(e.embed_documents(["x"] * 150)) == 150
    assert calls == [64, 64, 22]


def test_openai_compatible_embedder_has_no_input_type():
    seen = {}

    def handler(req):
        seen["url"], seen["body"] = str(req.url), json.loads(req.content)
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.5, 0.5]}]})

    e = HttpEmbedder("openai", "text-embedding-3-small", "k", base_url="https://gw.example/v1/",
                     dimension=256, transport=_transport(handler))
    e.embed_query("q")
    assert seen["url"] == "https://gw.example/v1/embeddings"
    assert "input_type" not in seen["body"] and seen["body"]["dimensions"] == 256


@pytest.mark.parametrize("response", [
    httpx.Response(500, json={}),
    httpx.Response(200, text="không phải json"),
    httpx.Response(200, json={"data": [{"index": 0}]}),
    httpx.Response(200, json={"data": []}),
])
def test_embedder_errors_become_embedding_error(response):
    e = HttpEmbedder("voyage", "m", "k", transport=_transport(lambda req: response))
    with pytest.raises(EmbeddingError):
        e.embed_query("q")


def test_embedder_network_error_becomes_embedding_error():
    def boom(req):
        raise httpx.ConnectError("down")

    with pytest.raises(EmbeddingError):
        HttpEmbedder("voyage", "m", "k", transport=_transport(boom)).embed_query("q")


def test_embedder_requires_config():
    with pytest.raises(EmbeddingError):
        HttpEmbedder("voyage", "m", "")
    with pytest.raises(EmbeddingError):
        HttpEmbedder("voyage", "", "k")
    with pytest.raises(EmbeddingError):
        HttpEmbedder("khac", "m", "k")


def test_reranker_maps_scores_back_to_input_order():
    def handler(req):
        body = json.loads(req.content)
        assert body["query"] == "q" and body["documents"] == ["a", "b", "c"]
        return httpx.Response(200, json={"data": [
            {"index": 2, "relevance_score": 0.9}, {"index": 0, "relevance_score": 0.1},
            {"index": 1, "relevance_score": 0.5}]})

    r = VoyageReranker("rerank-2.5", "k", transport=_transport(handler))
    assert r.rerank("q", ["a", "b", "c"]) == [0.1, 0.5, 0.9]
    assert r.rerank("q", []) == []


def test_reranker_missing_scores_is_error():
    def handler(req):
        return httpx.Response(200, json={"data": [{"index": 0, "relevance_score": 0.3}]})

    with pytest.raises(EmbeddingError):
        VoyageReranker("m", "k", transport=_transport(handler)).rerank("q", ["a", "b"])


def test_factories():
    assert get_embedder(Settings(embedding_provider="")) is None
    assert get_reranker(Settings(rerank_provider="")) is None
    assert get_embedder(Settings(embedding_provider="hash")).model == "hash-512"
    with pytest.raises(EmbeddingError):
        get_embedder(Settings(embedding_provider="voyage", embedding_model="m", embedding_api_key=""))
