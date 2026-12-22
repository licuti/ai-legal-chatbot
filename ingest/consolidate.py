"""Dựng và nạp các phiên bản theo thời gian của một luật đã bị sửa đổi.

    python -m ingest.consolidate GOC.chunks.jsonl --amendments ingest/amendments/45-2019-qh14.json \\
        --fields lao_dong

Đầu vào là các đoạn của bản gốc và một file sửa đổi (chép từ văn bản hợp nhất, đã đối chiếu). Mỗi ngày
hiệu lực trong file sửa đổi sinh ra một phiên bản đầy đủ của luật; phiên bản trước kết thúc đúng ngày phiên
bản sau bắt đầu, nên câu hỏi theo thời điểm (`as_of`) luôn gặp đúng một phiên bản. Toàn bộ các phiên bản được
nạp trong một giao dịch.

Vì sao không nạp thẳng bản OCR của văn bản hợp nhất: xem docs/adr/0009-phien-ban-theo-thoi-gian.md.
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import psycopg

from app.db import connect
from ingest.load import LoadError, load_document, read_chunks


@dataclass
class Version:
    effective_from: date
    effective_to: date | None
    chunks: list[dict]


def _replace_once(chunks: list[dict], change: dict) -> None:
    """Thay đúng một chỗ trong một Điều; không thấy hoặc thấy nhiều chỗ thì báo lỗi, không đoán."""
    found = [c for c in chunks if c["article"] == change["article"] and change["old"] in c["text"]]
    if len(found) != 1 or found[0]["text"].count(change["old"]) != 1:
        raise LoadError(f"Điều {change['article']}: không tìm thấy đúng một chỗ khớp nội dung cũ.")
    found[0]["text"] = found[0]["text"].replace(change["old"], change["new"])
    if "char_count" in found[0]:
        found[0]["char_count"] = len(found[0]["text"])


def build_versions(chunks: list[dict], spec: dict) -> list[Version]:
    current = copy.deepcopy(chunks)
    for c in spec.get("corrections", []):
        _replace_once(current, c)
    start = date.fromisoformat(spec["effective_from"])
    dates = sorted({date.fromisoformat(a["effective_from"]) for a in spec["amendments"]})
    if dates and dates[0] <= start:
        raise LoadError("Ngày hiệu lực của sửa đổi phải sau ngày hiệu lực của luật gốc.")

    versions = [Version(start, None, current)]
    for day in dates:
        versions[-1].effective_to = day
        current = copy.deepcopy(current)
        for a in spec["amendments"]:
            if date.fromisoformat(a["effective_from"]) == day:
                _replace_once(current, a)
        versions.append(Version(day, None, current))
    return versions


def load_versions(conn: psycopg.Connection, versions: list[Version], spec: dict, *, fields: list[str],
                  hierarchy_level: int = 2) -> list[int]:
    with conn.transaction():
        ids = [
            load_document(conn, v.chunks, doc_number=spec["doc_number"], title=spec["title"],
                          effective_from=v.effective_from, effective_to=v.effective_to, fields=fields,
                          hierarchy_level=hierarchy_level)[0]
            for v in versions
        ]
        # Phiên bản không còn trong file sửa đổi (ví dụ đã sửa lại ngày) sẽ chồng thời gian: bỏ đi.
        conn.execute("DELETE FROM documents WHERE doc_number = %s AND NOT (id = ANY(%s))",
                     (spec["doc_number"], ids))
    return ids


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m ingest.consolidate", description=__doc__)
    p.add_argument("jsonl", help="các đoạn của bản gốc")
    p.add_argument("--amendments", required=True)
    p.add_argument("--fields", required=True, help="Mã lĩnh vực, cách nhau bằng dấu phẩy")
    p.add_argument("--hierarchy-level", type=int, default=2)
    a = p.parse_args(argv)
    spec = json.loads(Path(a.amendments).read_text(encoding="utf-8"))
    fields = [f.strip() for f in a.fields.split(",") if f.strip()]
    try:
        versions = build_versions(read_chunks(a.jsonl), spec)
        with connect() as conn:
            ids = load_versions(conn, versions, spec, fields=fields, hierarchy_level=a.hierarchy_level)
    except LoadError as exc:
        print(f"LỖI: {exc}", file=sys.stderr)
        return 1
    for doc_id, v in zip(ids, versions, strict=True):
        print(f"Đã nạp văn bản id={doc_id}: {len(v.chunks)} đoạn, hiệu lực {v.effective_from} đến "
              f"{v.effective_to or 'nay'}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
