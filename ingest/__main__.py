"""Dòng lệnh: python -m ingest FILE [--max-chars N] [--out FILE.jsonl]

Tách một văn bản luật thành các đoạn theo Điều/Khoản, in tóm tắt và cảnh báo,
tùy chọn ghi ra JSON Lines (mỗi dòng một đoạn).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from ingest.loaders import load_text
from ingest.splitter import DEFAULT_MAX_CHARS, split_text


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m ingest", description=__doc__)
    parser.add_argument("file", help="Đường dẫn file văn bản (txt, md, html, docx, pdf)")
    parser.add_argument("--max-chars", type=int, default=DEFAULT_MAX_CHARS)
    parser.add_argument("--out", help="Ghi kết quả ra file .jsonl")
    args = parser.parse_args(argv)

    result = split_text(load_text(args.file), max_chars=args.max_chars)

    print(f"File: {args.file}")
    print(f"Số Điều: {result.article_count} | Số đoạn: {len(result.chunks)}")
    print(f"Dòng trước Điều 1 (phần mở đầu, không nạp): {result.preamble_lines}")
    for w in result.warnings:
        print(f"CẢNH BÁO: {w}")

    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open("w", encoding="utf-8") as fh:
            for chunk in result.chunks:
                fh.write(json.dumps(chunk.to_dict(), ensure_ascii=False) + "\n")
        print(f"Đã ghi {len(result.chunks)} đoạn vào {out}")

    return 1 if result.warnings else 0


if __name__ == "__main__":
    sys.exit(main())
