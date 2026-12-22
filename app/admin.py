"""Quản trị tối thiểu (trước khi có dashboard):

    python -m app.admin create-tenant --name "Công ty A" --fields lao_dong,bao_hiem_xa_hoi
    python -m app.admin create-key --tenant <uuid> --kind sk --label "máy chủ chính"
    python -m app.admin list-tenants
"""

from __future__ import annotations

import argparse
import sys

from app.auth import generate_key, hash_key
from app.db import connect


def create_tenant(conn, name: str, fields: list[str], origins: list[str]) -> str:
    rows = conn.execute("SELECT code, status FROM fields WHERE code = ANY(%s)", (fields,)).fetchall()
    status = {r["code"]: r["status"] for r in rows}
    for f in fields:
        if f not in status:
            raise ValueError(f"Lĩnh vực không tồn tại: {f}")
        if status[f] == "not_available":
            raise ValueError(f"Lĩnh vực '{f}' chưa mở (not_available).")
    tid = str(conn.execute("INSERT INTO tenants (name) VALUES (%s) RETURNING id", (name,)).fetchone()["id"])
    conn.execute("INSERT INTO tenant_configs (tenant_id) VALUES (%s)", (tid,))
    for f in fields:
        conn.execute("INSERT INTO tenant_fields (tenant_id, field_code) VALUES (%s, %s)", (tid, f))
    for o in origins:
        conn.execute("INSERT INTO tenant_origins (tenant_id, origin) VALUES (%s, %s)", (tid, o))
    return tid


def create_key(conn, tenant_id: str, kind: str, label: str = "") -> str:
    """Trả về khóa đầy đủ (chỉ hiện một lần)."""
    key, prefix = generate_key(kind)
    conn.execute(
        "INSERT INTO api_keys (tenant_id, kind, prefix, key_hash, label) VALUES (%s, %s, %s, %s, %s)",
        (tenant_id, kind, prefix, hash_key(key), label),
    )
    return key


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.admin", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("create-tenant")
    t.add_argument("--name", required=True)
    t.add_argument("--fields", required=True)
    t.add_argument("--origins", default="")
    k = sub.add_parser("create-key")
    k.add_argument("--tenant", required=True)
    k.add_argument("--kind", choices=["pk", "sk"], default="sk")
    k.add_argument("--label", default="")
    sub.add_parser("list-tenants")
    a = p.parse_args(argv)

    with connect() as conn:
        if a.cmd == "create-tenant":
            tid = create_tenant(conn, a.name, [f for f in a.fields.split(",") if f],
                                [o for o in a.origins.split(",") if o])
            print(f"Đã tạo tenant: {tid}")
        elif a.cmd == "create-key":
            print("Khóa API (chỉ hiện một lần, hãy lưu ngay):")
            print(create_key(conn, a.tenant, a.kind, a.label))
        else:
            for r in conn.execute("SELECT id, name, status FROM tenants ORDER BY created_at"):
                print(r["id"], r["status"], r["name"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
