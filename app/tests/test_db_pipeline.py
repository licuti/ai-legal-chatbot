from datetime import date

import psycopg
import pytest

from app.admin import create_key, create_tenant
from app.chat import _citation, answer_question, load_tenant_context
from app.config import get_settings
from app.llm import AnswerRequest, ExtractiveProvider
from app.migrate import apply_migrations
from app.retrieval import search
from ingest.load import LoadError, load_document

TODAY = date(2026, 12, 21)


def test_migrations_are_idempotent(db_url):
    assert apply_migrations(db_url) == []


def test_loader_is_idempotent_and_replaces_chunks(conn, sample_chunks, sample_doc):
    before = conn.execute("SELECT count(*) AS n FROM chunks").fetchone()["n"]
    doc_id, _ = load_document(conn, sample_chunks, doc_number="99/2099/QH15", title="Tiêu đề mới",
                              effective_from=date(2020, 1, 1), fields=["lao_dong"], force=True)
    assert doc_id == sample_doc
    assert conn.execute("SELECT count(*) AS n FROM chunks").fetchone()["n"] == before
    row = conn.execute("SELECT title FROM documents WHERE id = %s", (doc_id,)).fetchone()
    assert row["title"] == "Tiêu đề mới"


def test_loader_rejects_gaps_without_force(conn, sample_chunks):
    broken = [c for c in sample_chunks if c["article"] != "4"]
    with pytest.raises(LoadError):
        load_document(conn, broken, doc_number="1/1", title="x", effective_from=date(2020, 1, 1),
                      fields=["lao_dong"])


def test_loader_rejects_unknown_field(conn, sample_chunks):
    with pytest.raises(LoadError):
        load_document(conn, sample_chunks, doc_number="1/1", title="x", effective_from=date(2020, 1, 1),
                      fields=["khong_ton_tai"], force=True)


def test_search_finds_relevant_article_without_diacritics(conn, sample_doc):
    hits = search(conn, "dieu kien thanh lap cau lac bo", fields=["lao_dong"], as_of=TODAY)
    assert hits and hits[0].article == "4"
    assert hits[0].coverage >= 0.8


def test_search_respects_field_filter(conn, sample_doc):
    assert search(conn, "điều kiện thành lập câu lạc bộ", fields=["bao_hiem_xa_hoi"], as_of=TODAY) == []


def test_search_respects_effective_dates(conn, sample_doc):
    q = "điều kiện thành lập câu lạc bộ"
    assert search(conn, q, fields=["lao_dong"], as_of=date(2019, 12, 31)) == []
    conn.execute("UPDATE documents SET effective_to = '2025-01-01'")
    assert search(conn, q, fields=["lao_dong"], as_of=date(2024, 6, 1)) != []
    assert search(conn, q, fields=["lao_dong"], as_of=TODAY) == []


def _tenant(conn, fields=("lao_dong",)):
    tid = create_tenant(conn, "Công ty thử", list(fields), [])
    return load_tenant_context(conn, tid)


def test_chat_answers_with_citation_from_retrieved_source(conn, sample_doc):
    tenant = _tenant(conn)
    res = answer_question(conn, ExtractiveProvider(), get_settings(), as_of=TODAY, tenant=tenant,
                          question="Điều kiện thành lập câu lạc bộ là gì?")
    assert res.status == "answered"
    assert res.citations and res.citations[0]["article"] == "Điều 4"
    assert any("thử nghiệm" in w for w in res.warnings)  # lao_dong đang experimental


def test_chat_no_basis_does_not_call_llm(conn, sample_doc):
    class Boom:
        def generate(self, req):
            raise AssertionError("không được gọi LLM khi thiếu căn cứ")

    tenant = _tenant(conn)
    res = answer_question(conn, Boom(), get_settings(), as_of=TODAY, tenant=tenant,
                          question="Thủ tục xin visa du học Canada cần gì?")
    assert res.status == "insufficient_basis" and res.citations == []


def test_chat_rejects_answer_without_valid_citation(conn, sample_doc):
    class NoCite:
        def generate(self, req: AnswerRequest) -> str:
            return "Bạn cứ làm theo ý mình [7]."  # [7] không tồn tại

    tenant = _tenant(conn)
    res = answer_question(conn, NoCite(), get_settings(), as_of=TODAY, tenant=tenant,
                          question="Điều kiện thành lập câu lạc bộ đọc sách?")
    assert res.status == "insufficient_basis" and res.citations == []


def test_chat_strips_invalid_markers_but_keeps_valid(conn, sample_doc):
    class Mixed:
        def generate(self, req: AnswerRequest) -> str:
            return "Cần năm thành viên [1] và điều lệ [9]."

    tenant = _tenant(conn)
    res = answer_question(conn, Mixed(), get_settings(), as_of=TODAY, tenant=tenant,
                          question="Điều kiện thành lập câu lạc bộ đọc sách?")
    assert "[9]" not in res.answer and "[1]" in res.answer
    assert len(res.citations) == 1


def test_chat_recommends_handoff_for_high_risk(conn, sample_doc):
    tenant = _tenant(conn)
    res = answer_question(conn, ExtractiveProvider(), get_settings(), as_of=TODAY, tenant=tenant,
                          question="Tôi muốn khởi kiện ra tòa án về điều kiện thành lập câu lạc bộ đọc sách")
    assert res.status == "handoff_recommended" and res.handoff["recommended"]


def test_admin_blocks_not_available_field(conn):
    with pytest.raises(ValueError):
        create_tenant(conn, "X", ["thue_tncn"], [])


def test_api_keys_are_stored_hashed(conn):
    tid = create_tenant(conn, "Công ty", ["lao_dong"], [])
    key = create_key(conn, tid, "sk")
    row = conn.execute("SELECT key_hash, prefix FROM api_keys").fetchone()
    assert key.startswith("sk_live_") and key not in row["key_hash"] and row["prefix"] == key[:12]


def test_row_level_security_isolates_tenants(conn, settings_env):
    a = create_tenant(conn, "A", ["lao_dong"], [])
    b = create_tenant(conn, "B", ["bao_hiem_xa_hoi"], [])
    conn.execute("DROP ROLE IF EXISTS app_user")
    conn.execute("CREATE ROLE app_user NOLOGIN")
    conn.execute("GRANT SELECT ON tenant_fields TO app_user")
    with psycopg.connect(settings_env, row_factory=psycopg.rows.dict_row) as c2:
        c2.execute("SET ROLE app_user")
        c2.execute("SELECT set_config('app.tenant_id', %s, true)", (a,))
        rows = c2.execute("SELECT tenant_id::text AS t, field_code FROM tenant_fields").fetchall()
        assert {r["t"] for r in rows} == {a} and b not in {r["t"] for r in rows}
        c2.rollback()
        c2.execute("SET ROLE app_user")
        assert c2.execute("SELECT count(*) AS n FROM tenant_fields").fetchone()["n"] == 0  # chưa đặt tenant


def test_chat_no_basis_and_high_risk_still_hands_off(conn, sample_doc):
    tenant = _tenant(conn)
    res = answer_question(conn, ExtractiveProvider(), get_settings(), as_of=TODAY, tenant=tenant,
                          question="Tôi bị bắt giữ trái luật và muốn khởi kiện, phải làm sao?")
    assert res.citations == [] and res.status == "handoff_recommended"


def test_check_database_true_after_migration(settings_env):
    from app.db import check_database

    assert check_database() is True


def test_apply_grants_runs_when_app_role_exists(db_url):
    """`python -m app.migrate --grants` (dùng trong Docker) chạy được bằng vai trò sở hữu bảng."""
    from app.migrate import apply_grants

    with psycopg.connect(db_url) as c:
        if c.execute("SELECT 1 FROM pg_roles WHERE rolname = 'legal_app'").fetchone() is None:
            pytest.skip("Cụm PostgreSQL này chưa có vai trò legal_app.")
    apply_grants(db_url)
    apply_grants(db_url)  # chạy lại không lỗi


def test_citation_shows_the_law_date_not_the_amended_version_date(conn, sample_chunks, sample_doc):
    conn.execute("UPDATE documents SET effective_to = '2026-07-01' WHERE id = %s", (sample_doc,))
    number = conn.execute("SELECT doc_number FROM documents WHERE id = %s", (sample_doc,)).fetchone()["doc_number"]
    load_document(conn, sample_chunks, doc_number=number, title="Luật mẫu", effective_from=date(2026, 7, 1),
                  fields=["lao_dong"], force=True)
    hit = search(conn, "điều kiện thành lập câu lạc bộ", fields=["lao_dong"], as_of=TODAY)[0]
    cite = _citation(hit, TODAY)
    assert (cite["effective_from"], cite["version_from"]) == ("2020-01-01", "2026-07-01")
