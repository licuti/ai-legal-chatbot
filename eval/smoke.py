"""Kiểm tra nhanh một hệ thống đang chạy qua HTTP (chỉ dùng thư viện chuẩn, không in khóa).

    SK=sk_... python -m eval.smoke --base http://localhost:8000
    docker compose run --rm -e SK="$SK" tools python -m eval.smoke --base http://api:8000

Làm: /healthz, /readyz, từ chối khi thiếu khóa, từng câu hỏi trong bộ câu hỏi chuẩn (đúng Điều chưa, độ trễ),
và một lượt hỏi dạng luồng. Kết quả in gọn để dán vào docs/12-huong-dan-setup.md.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

DEFAULT_GOLD = "eval/golden/retrieval_seed.jsonl"


def call(base: str, path: str, *, key: str | None = None, body: dict | None = None, timeout: float = 90.0):
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base.rstrip("/") + path, data=data, headers=headers,
                                 method="POST" if body is not None else "GET")
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            code = resp.status
    except urllib.error.HTTPError as exc:
        raw, code = exc.read(), exc.code
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return 0, {"error": str(exc.__class__.__name__)}, int((time.perf_counter() - started) * 1000), b""
    ms = int((time.perf_counter() - started) * 1000)
    try:
        return code, json.loads(raw), ms, raw
    except ValueError:
        return code, None, ms, raw


def article_number(citation: str) -> str:
    """'Điều 105' hoặc 'Điều 105, khoản 2' -> '105'."""
    parts = citation.replace(",", " ").split()
    for i, p in enumerate(parts):
        if p == "Điều" and i + 1 < len(parts):
            return parts[i + 1]
    return citation


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m eval.smoke", description=__doc__)
    p.add_argument("--base", default="http://localhost:8000")
    p.add_argument("--key-env", default="SK", help="tên biến môi trường chứa khóa sk_ (mặc định SK)")
    p.add_argument("--gold", default=DEFAULT_GOLD)
    p.add_argument("--limit", type=int, default=0, help="chỉ chạy N câu đầu (0 = tất cả)")
    a = p.parse_args(argv)
    key = os.environ.get(a.key_env, "")
    if not key.startswith("sk_"):
        print(f"LỖI: đặt biến môi trường {a.key_env} bằng khóa sk_ (không dán khóa vào lệnh hay chat).",
              file=sys.stderr)
        return 2

    print(f"== Kiểm tra {a.base}")
    for path in ("/healthz", "/readyz"):
        code, body, ms, _ = call(a.base, path)
        print(f"{path}: HTTP {code} {json.dumps(body, ensure_ascii=False)} ({ms} ms)")
    code, *_ = call(a.base, "/v1/chat", body={"question": "x"})
    print(f"thiếu khóa: HTTP {code} (mong đợi 401)")

    with open(a.gold, encoding="utf-8") as fh:
        gold = [json.loads(line) for line in fh if line.strip()]
    if a.limit:
        gold = gold[:a.limit]
    print("\n== Hỏi đáp (đúng = Điều đầu tiên được trích dẫn nằm trong danh sách mong đợi)")
    tally = {"in": 0, "ok": 0, "answered": 0, "out": 0, "refused": 0, "err": 0}
    times: list[int] = []
    for item in gold:
        code, body, ms, _ = call(a.base, "/v1/chat", key=key, body={"question": item["question"]})
        times.append(ms)
        q = item["question"][:58]
        if code != 200 or not isinstance(body, dict):
            tally["err"] += 1
            err = (body or {}).get("error", {}) if isinstance(body, dict) else {}
            print(f"LỖI  HTTP {code} {err.get('code', '')} | {q} | {ms} ms")
            continue
        status = body.get("status")
        art = article_number(body["citations"][0]["article"]) if body.get("citations") else "-"
        if item.get("in_scope", True):
            tally["in"] += 1
            tally["answered"] += status != "insufficient_basis"
            ok = art in item["expected_articles"]
            tally["ok"] += ok
            mark = "ĐÚNG" if ok else "SAI "
            print(f"{mark} {status:20} Điều {art:>4} (mong đợi {item['expected_articles']}) | {q} | {ms} ms")
        else:
            tally["out"] += 1
            refused = status in ("insufficient_basis", "handoff_recommended") and not body.get("citations")
            tally["refused"] += refused
            mark = "TỪ CHỐI" if refused else "LỌT   "
            print(f"{mark} {status:20} Điều {art:>4} | [ngoài phạm vi] {q} | {ms} ms")

    print("\n== Luồng (stream)")
    code, _, ms, raw = call(a.base, "/v1/chat/stream", key=key, body={"question": gold[0]["question"]})
    lines = raw.decode("utf-8", "replace").splitlines()
    events = [line[6:].strip() for line in lines if line.startswith("event:")]
    print(f"HTTP {code}, {len(events)} sự kiện, đầu {events[:1]}, cuối {events[-1:]} ({ms} ms)")
    print("(mong đợi: sự kiện cuối là 'final')")

    print("\n== Tổng kết")
    print(f"Trong phạm vi: đúng {tally['ok']}/{tally['in']}, được trả lời {tally['answered']}/{tally['in']}")
    print(f"Ngoài phạm vi: từ chối đúng {tally['refused']}/{tally['out']}")
    if times:
        s = sorted(times)
        print(f"Độ trễ: trung vị {s[len(s) // 2]} ms, lớn nhất {s[-1]} ms; lỗi HTTP: {tally['err']}")
    return 0 if tally["err"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
