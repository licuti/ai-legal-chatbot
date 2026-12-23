"""Fixture dùng chung. Các test cần PostgreSQL chỉ chạy khi đặt biến môi trường:

    TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres

(cần quyền tạo/xóa database; mỗi phiên test tạo một database tạm riêng rồi xóa).
Không đặt biến này thì các test đó được bỏ qua, phần còn lại vẫn chạy.
"""

from __future__ import annotations

import os
import uuid
from datetime import date
from pathlib import Path

import psycopg
import pytest
from psycopg.conninfo import make_conninfo

from app.config import get_settings
from app.migrate import apply_migrations
from app.ratelimit import get_rate_limiter
from ingest.load import load_document
from ingest.splitter import split_text

FIXTURE = Path(__file__).resolve().parents[2] / "ingest" / "tests" / "fixtures" / "sample_law.txt"


def _replace_db(url: str, name: str) -> str:
    return make_conninfo(url, dbname=name)


@pytest.fixture(scope="session")
def db_url():
    admin = os.environ.get("TEST_DATABASE_URL")
    if not admin:
        pytest.skip("Chưa đặt TEST_DATABASE_URL; bỏ qua test cần PostgreSQL.")
    name = f"legal_test_{uuid.uuid4().hex[:8]}"
    try:
        with psycopg.connect(admin, autocommit=True, connect_timeout=3) as conn:
            conn.execute(f'CREATE DATABASE "{name}"')
    except psycopg.Error as exc:
        pytest.skip(f"Không kết nối được PostgreSQL để test: {exc}")
    url = _replace_db(admin, name)
    apply_migrations(url)
    yield url
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE "{name}" WITH (FORCE)')


@pytest.fixture
def settings_env(db_url, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("ADMIN_DATABASE_URL", "")
    monkeypatch.setenv("APP_SECRET_KEY", "test-secret")
    monkeypatch.setenv("LLM_PROVIDER", "extractive")
    get_settings.cache_clear()
    get_rate_limiter.cache_clear()
    yield db_url
    get_settings.cache_clear()
    get_rate_limiter.cache_clear()


@pytest.fixture
def conn(settings_env):
    """Kết nối tới DB test; dọn dữ liệu sau mỗi test."""
    with psycopg.connect(settings_env, row_factory=psycopg.rows.dict_row, autocommit=True) as c:
        yield c
        c.execute("TRUNCATE tenants, documents, request_log, law_uploads, ai_configs, ai_usage CASCADE")
        c.execute("UPDATE ai_settings SET active = 'env', previous = NULL, backup = NULL, monthly_limit_usd = NULL")


@pytest.fixture
def sample_chunks() -> list[dict]:
    result = split_text(FIXTURE.read_text(encoding="utf-8"))
    return [c.to_dict() for c in result.chunks]


@pytest.fixture
def sample_doc(conn, sample_chunks):
    doc_id, _ = load_document(
        conn, sample_chunks, doc_number="99/2099/QH15", title="Luật Mẫu về câu lạc bộ đọc sách",
        effective_from=date(2020, 1, 1), fields=["lao_dong"], force=True,
    )
    return doc_id
