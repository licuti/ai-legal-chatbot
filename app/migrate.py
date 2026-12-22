"""Chạy migration: python -m app.migrate [--grants]

Áp dụng tuần tự các file scripts/db/migrations/*.sql chưa chạy, mỗi file trong một giao dịch.
Với --grants: sau đó chạy scripts/db/grants.sql (cấp quyền cho vai trò legal_app; vai trò này phải tồn tại).
Phải chạy bằng vai trò sở hữu bảng, không phải vai trò chạy API.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import psycopg

from app.config import get_settings

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "scripts" / "db" / "migrations"
GRANTS_FILE = Path(__file__).resolve().parent.parent / "scripts" / "db" / "grants.sql"


def apply_migrations(database_url: str | None = None, directory: Path = MIGRATIONS_DIR) -> list[str]:
    """Trả về danh sách migration vừa được áp dụng."""
    url = database_url or get_settings().database_url
    applied_now: list[str] = []
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        done = {r[0] for r in conn.execute("SELECT name FROM schema_migrations")}
        for path in sorted(directory.glob("*.sql")):
            if path.name in done:
                continue
            with conn.transaction():
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
            applied_now.append(path.name)
    return applied_now


def apply_grants(database_url: str | None = None, path: Path = GRANTS_FILE) -> None:
    url = database_url or get_settings().database_url
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(path.read_text(encoding="utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.migrate", description=__doc__)
    parser.add_argument("--grants", action="store_true", help="cấp quyền cho legal_app sau khi migration")
    args = parser.parse_args(argv)
    applied = apply_migrations()
    if applied:
        print("Đã áp dụng:", ", ".join(applied))
    else:
        print("Không có migration mới.")
    if args.grants:
        apply_grants()
        print("Đã cấp quyền cho legal_app.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
