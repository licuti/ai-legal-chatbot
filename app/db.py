from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from psycopg.rows import dict_row

from app.config import get_settings


@contextmanager
def connect(tenant_id: str | None = None) -> Iterator[psycopg.Connection]:
    """Mở kết nối (một giao dịch). Nếu có tenant_id thì bật ngữ cảnh RLS cho giao dịch đó."""
    with psycopg.connect(get_settings().database_url, row_factory=dict_row) as conn:
        if tenant_id:
            conn.execute("SELECT set_config('app.tenant_id', %s, true)", (tenant_id,))
        yield conn


@contextmanager
def connect_admin() -> Iterator[psycopg.Connection]:
    """Kết nối quyền chủ sở hữu, thấy dữ liệu mọi tenant. Chỉ dùng cho trang /admin và lệnh app.admin."""
    settings = get_settings()
    with psycopg.connect(settings.admin_database_url or settings.database_url, row_factory=dict_row) as conn:
        yield conn


def check_database() -> bool:
    """True nếu kết nối được DB và đã chạy migration (có bảng chunks).

    pgvector chưa bắt buộc: tìm theo vector sẽ thêm ở bước sau (migration riêng).
    """
    try:
        with psycopg.connect(get_settings().database_url, connect_timeout=3) as conn:
            row = conn.execute("SELECT to_regclass('public.chunks') AS t").fetchone()
            return row is not None and row[0] is not None
    except psycopg.Error:
        return False
