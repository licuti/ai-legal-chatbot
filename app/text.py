"""Chuẩn hóa câu hỏi tiếng Việt cho tìm kiếm từ khóa (không phân biệt dấu)."""

from __future__ import annotations

import re

from ingest.guard import strip_marks

# Từ rất phổ biến, đã bỏ dấu và viết thường; không mang nghĩa pháp lý.
# "dieu/khoan/diem" là từ cấu trúc: xuất hiện ở mọi đoạn luật nên không giúp phân biệt.
STOPWORDS = frozenset(
    """
    va cua la co khong duoc thi cho cac nhung mot toi bi de khi nao gi sao bao nhieu nhu the
    voi nay do thuc ra hay hoac tu den trong ve theo neu thi se da dang rat lam ma ai o tai
    em anh chi minh cong ty ban hoi xin vui long giup
    dieu khoan diem
    """.split()
)

_TOKEN = re.compile(r"[a-z0-9]+")


def query_terms(question: str) -> list[str]:
    """Danh sách từ khóa (bỏ dấu, bỏ từ phổ biến, bỏ trùng, giữ thứ tự)."""
    tokens = _TOKEN.findall(strip_marks(question).lower())
    seen: set[str] = set()
    terms: list[str] = []
    for tok in tokens:
        if tok in STOPWORDS or tok in seen or (len(tok) < 2 and not tok.isdigit()):
            continue
        seen.add(tok)
        terms.append(tok)
    return terms


def token_list(text: str) -> list[str]:
    return _TOKEN.findall(strip_marks(text).lower())


def text_tokens(text: str) -> set[str]:
    return set(token_list(text))
