"""Đo AI rà soát văn bản: cài lỗi đã biết vào văn bản sạch rồi xem AI tìm được bao nhiêu, báo nhầm bao nhiêu.

    python -m eval.law_review data/raw/luat_lao_dong_2019.docx --articles 40

Tốn lượt gọi mô hình thật. Lỗi cài vào là lỗi do quét chữ hoặc chép tay; văn bản gốc coi như không có lỗi.
"""

from __future__ import annotations

import argparse
import random
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from app import law_review, laws
from app.config import get_settings
from app.llm import get_provider

_SWAPS = [("ấ", "â"), ("ề", "ê"), ("ộ", "ô"), ("ế", "ê"), ("ử", "ứ"), ("ổ", "ô"), ("ả", "à"), ("ợ", "ơ")]


def damage(text: str, kind: str, rng: random.Random) -> tuple[str, str] | None:
    """Trả về (văn bản có lỗi, chuỗi lỗi để dò), None nếu Điều này không cài được loại lỗi đó."""
    heading, _, body = text.partition("\n")
    if kind == "dau":
        words = [m for m in re.finditer(r"\w+", body) if any(a in m.group() for a, _ in _SWAPS)]
        if not words:
            return None
        m = rng.choice(words)
        a, b = next(p for p in _SWAPS if p[0] in m.group())
        bad = m.group().replace(a, b)
        return f"{heading}\n{body[:m.start()]}{bad}{body[m.end():]}", bad
    if kind == "so":  # chữ và số không khớp
        m = re.search(r"\b(\d{2}) (ngày|tháng|giờ)", body)
        if not m:
            return None
        bad = f"{m.group(1)}0{m.group(1)} {m.group(2)}"
        return f"{heading}\n{body[:m.start()]}{bad}{body[m.end():]}", bad.split()[0]
    lines = body.split("\n")  # "cut": câu bị cụt
    long = [i for i, ln in enumerate(lines) if len(ln.split()) > 14]
    if not long:
        return None
    i = rng.choice(long)
    kept = lines[i].split()[: len(lines[i].split()) // 2]
    lines[i] = " ".join(kept)
    return "\n".join([heading, *lines]), kept[-1]


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("file")
    p.add_argument("--articles", type=int, default=40)
    p.add_argument("--seed", type=int, default=1)
    a = p.parse_args(argv)
    rng = random.Random(a.seed)
    text, _ = laws.read_file(a.file, Path(a.file).read_bytes())
    articles, _ = laws.to_articles(text)
    picked = sorted(rng.sample(range(len(articles)), min(a.articles, len(articles))))
    sample, planted = [], {}
    for n, i in enumerate(picked):
        art = dict(articles[i])
        kind = ("dau", "so", "cut", "")[n % 4]  # một phần tư để nguyên, đo báo nhầm
        hit = damage(art["text"], kind, rng) if kind else None
        if hit:
            art["text"], needle = hit
            planted[art["article"]] = (kind, needle)
        sample.append(art)

    provider = get_provider(get_settings())
    batches = law_review.make_batches(sample)
    with ThreadPoolExecutor(law_review.WORKERS) as pool:
        results = list(pool.map(lambda b: law_review.review_batch(provider.complete, b), batches))
    found = [f for r, _ in results for f in r]
    seen: dict[str, list[int]] = {}
    for article, (kind, needle) in planted.items():
        ok = any(f["article"] == article and needle in f["quote"] for f in found)
        seen.setdefault(kind, []).append(ok)
        if not ok:
            print(f"BỎ SÓT Điều {article} [{kind}] {needle}")
    false = [f for f in found if not (f["article"] in planted and planted[f["article"]][1] in f["quote"])]
    for f in false:
        print(f"BÁO NHẦM Điều {f['article']} [{f['kind']}] {f['quote']} -> {f['suggestion']} ({f['reason']})")
    for kind, oks in seen.items():
        print(f"{kind}: tìm được {sum(oks)}/{len(oks)}")
    print(f"Báo nhầm: {len(false)} trên {len(sample)} Điều | phần đọc trọn: "
          f"{sum(w for _, w in results)}/{len(results)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
