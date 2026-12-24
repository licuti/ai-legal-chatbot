"""Quản trị bằng dòng lệnh. Việc hằng ngày làm được ở trang /admin; tài khoản /admin chỉ tạo ở đây:

    python -m app.admin create-admin --username ten --role owner     # hỏi mật khẩu; role: owner | viewer
    python -m app.admin reset-admin-password --username ten
    python -m app.admin remove-admin --username ten

    python -m app.admin create-tenant --name "Công ty A" --fields lao_dong,bao_hiem_xa_hoi [--plan api]
    python -m app.admin create-key --tenant <uuid> --kind sk --label "máy chủ chính"
    python -m app.admin list-tenants
    python -m app.admin list-signups
    python -m app.admin approve-signup --id <uuid>          # tạo tenant và hai khóa
    python -m app.admin reject-signup --id <uuid>
    python -m app.admin set-plan --tenant <uuid> --plan widget
    python -m app.admin create-invoice --tenant <uuid> --plan widget --amount 1000000 --due 2027-01-15
    python -m app.admin void-invoice --code HD-XXXXXXXX     # hủy hóa đơn chưa thanh toán
    python -m app.admin mark-paid --code HD-XXXXXXXX        # xác nhận đã nhận tiền, chuyển tenant sang gói đó
"""

from __future__ import annotations

import argparse
import getpass
import secrets
import sys
from datetime import date

from app.auth import generate_key, hash_key
from app.db import connect_admin
from app.owner_auth import ROLES, create_admin, remove_admin, reset_password
from app.plans import DEFAULT_PLAN, PAID_CODES, PLAN_CODES


def create_tenant(conn, name: str, fields: list[str], origins: list[str], plan: str = DEFAULT_PLAN) -> str:
    if plan not in PLAN_CODES:
        raise ValueError(f"Gói không tồn tại: {plan}")
    rows = conn.execute("SELECT code, status FROM fields WHERE code = ANY(%s)", (fields,)).fetchall()
    status = {r["code"]: r["status"] for r in rows}
    for f in fields:
        if f not in status:
            raise ValueError(f"Lĩnh vực không tồn tại: {f}")
        if status[f] == "not_available":
            raise ValueError(f"Lĩnh vực '{f}' chưa mở (not_available).")
    tid = str(conn.execute("INSERT INTO tenants (name, plan) VALUES (%s, %s) RETURNING id",
                           (name, plan)).fetchone()["id"])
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


def approve_signup(conn, signup_id: str) -> dict:
    """Tạo tenant từ yêu cầu đăng ký. Trả về tenant_id, email và hai khóa (chỉ hiện một lần)."""
    r = conn.execute("SELECT * FROM signup_requests WHERE id = %s AND status = 'pending' FOR UPDATE",
                     (signup_id,)).fetchone()
    if r is None:
        raise ValueError("Không có yêu cầu đang chờ với mã này.")
    tid = create_tenant(conn, r["org_name"], r["fields"], [r["website"]] if r["website"] else [])
    keys = {kind: create_key(conn, tid, kind, "khóa đầu tiên") for kind in ("sk", "pk")}
    conn.execute("UPDATE signup_requests SET status = 'approved', tenant_id = %s WHERE id = %s",
                 (tid, signup_id))
    return {"tenant_id": tid, "email": r["email"], **keys}


def reject_signup(conn, signup_id: str) -> None:
    if not conn.execute("UPDATE signup_requests SET status = 'rejected' WHERE id = %s AND status = 'pending'",
                        (signup_id,)).rowcount:
        raise ValueError("Không có yêu cầu đang chờ với mã này.")


def set_plan(conn, tenant_id: str, plan: str) -> None:
    if plan not in PLAN_CODES:
        raise ValueError(f"Gói không tồn tại: {plan}")
    if not conn.execute("UPDATE tenants SET plan = %s WHERE id = %s", (plan, tenant_id)).rowcount:
        raise ValueError("Không tìm thấy khách hàng.")
    conn.execute("UPDATE plan_requests SET status = 'done' WHERE tenant_id = %s AND status = 'pending'",
                 (tenant_id,))


def create_invoice(conn, tenant_id: str, plan: str, amount_vnd: int, due_on: date) -> str:
    if plan not in PAID_CODES:
        raise ValueError(f"Gói không lập hóa đơn được: {plan}")
    code = "HD-" + "".join(secrets.choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8))
    conn.execute("INSERT INTO invoices (tenant_id, code, plan, amount_vnd, due_on) "
                 "VALUES (%s, %s, %s, %s, %s)",
                 (tenant_id, code, plan, amount_vnd, due_on))
    return code


def mark_paid(conn, code: str) -> None:
    row = conn.execute(
        "UPDATE invoices SET status = 'paid', paid_at = now() WHERE code = %s AND status = 'unpaid' "
        "RETURNING tenant_id::text AS tenant_id, plan", (code,)).fetchone()
    if row is None:
        raise ValueError("Không có hóa đơn chưa thanh toán với mã này.")
    set_plan(conn, row["tenant_id"], row["plan"])


def void_invoice(conn, code: str) -> None:
    if not conn.execute("UPDATE invoices SET status = 'void' WHERE code = %s AND status = 'unpaid'",
                        (code,)).rowcount:
        raise ValueError("Không có hóa đơn chưa thanh toán với mã này.")


def _ask_password() -> str:
    if not sys.stdin.isatty():  # python -m app.admin ... < tệp mật khẩu
        return sys.stdin.readline().rstrip("\r\n")
    password = getpass.getpass("Mật khẩu (ít nhất 12 ký tự): ")
    if getpass.getpass("Nhập lại: ") != password:
        raise ValueError("Hai lần nhập không khớp.")
    return password


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.admin", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("create-tenant")
    t.add_argument("--name", required=True)
    t.add_argument("--fields", required=True)
    t.add_argument("--origins", default="")
    t.add_argument("--plan", choices=sorted(PLAN_CODES), default=DEFAULT_PLAN)
    k = sub.add_parser("create-key")
    k.add_argument("--tenant", required=True)
    k.add_argument("--kind", choices=["pk", "sk"], default="sk")
    k.add_argument("--label", default="")
    sub.add_parser("list-tenants")
    sub.add_parser("list-signups")
    for name in ("approve-signup", "reject-signup"):
        sub.add_parser(name).add_argument("--id", required=True)
    sp = sub.add_parser("set-plan")
    iv = sub.add_parser("create-invoice")
    for cmd in (sp, iv):
        cmd.add_argument("--tenant", required=True)
        cmd.add_argument("--plan", required=True)
    iv.add_argument("--amount", type=int, required=True, help="số tiền, đồng")
    iv.add_argument("--due", type=date.fromisoformat, required=True, help="hạn thanh toán, YYYY-MM-DD")
    for name in ("mark-paid", "void-invoice"):
        sub.add_parser(name).add_argument("--code", required=True)
    for name in ("create-admin", "reset-admin-password", "remove-admin"):
        ad = sub.add_parser(name)
        ad.add_argument("--username", required=True)
        if name == "create-admin":
            ad.add_argument("--role", choices=ROLES, default="owner")
    a = p.parse_args(argv)

    with connect_admin() as conn:
        if a.cmd == "create-admin":
            create_admin(conn, a.username, _ask_password(), a.role)
            print("Đã tạo tài khoản. Đăng nhập ở /admin.")
        elif a.cmd == "reset-admin-password":
            reset_password(conn, a.username, _ask_password())
            print("Đã đổi mật khẩu và đăng xuất mọi phiên.")
        elif a.cmd == "remove-admin":
            remove_admin(conn, a.username)
            print("Đã xóa tài khoản.")
        elif a.cmd == "void-invoice":
            void_invoice(conn, a.code)
            print("Đã hủy hóa đơn.")
        elif a.cmd == "create-tenant":
            tid = create_tenant(conn, a.name, [f for f in a.fields.split(",") if f],
                                [o for o in a.origins.split(",") if o], a.plan)
            print(f"Đã tạo tenant: {tid}")
        elif a.cmd == "create-key":
            print("Khóa API (chỉ hiện một lần, hãy lưu ngay):")
            print(create_key(conn, a.tenant, a.kind, a.label))
        elif a.cmd == "list-signups":
            for r in conn.execute(
                    "SELECT * FROM signup_requests WHERE status = 'pending' ORDER BY created_at"):
                print(r["id"], f"{r['created_at']:%Y-%m-%d}", r["org_name"], "|", r["contact_name"],
                      r["email"], r["phone"], "|", r["website"], ",".join(r["fields"]), "|", r["note"])
        elif a.cmd == "approve-signup":
            out = approve_signup(conn, a.id)
            print(f"Đã tạo tenant: {out['tenant_id']}\nGửi cho {out['email']} (khóa chỉ hiện một lần):")
            print(f"  sk (đăng nhập /dashboard): {out['sk']}\n  pk (gắn vào trang web):     {out['pk']}")
        elif a.cmd == "reject-signup":
            reject_signup(conn, a.id)
            print("Đã từ chối.")
        elif a.cmd == "set-plan":
            set_plan(conn, a.tenant, a.plan)
            print("Đã đổi gói.")
        elif a.cmd == "create-invoice":
            print("Đã lập hóa đơn:", create_invoice(conn, a.tenant, a.plan, a.amount, a.due))
        elif a.cmd == "mark-paid":
            mark_paid(conn, a.code)
            print("Đã xác nhận thanh toán.")
        else:
            for r in conn.execute("SELECT id, name, status, plan FROM tenants ORDER BY created_at"):
                print(r["id"], r["status"], r["plan"], r["name"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
