"""Kiểm tra an toàn cho văn bản đã được AI (hoặc người) sửa lỗi OCR.

Nguyên tắc (xem ADR về dùng AI trong nạp dữ liệu): AI chỉ được *đề xuất* sửa. Bản sửa chỉ được
nhận tự động nếu mọi thay đổi so với bản gốc đều thuộc loại an toàn; còn lại chuyển cho người duyệt.

Loại thay đổi:
- an toàn  : chỉ khác nhau ở dấu tiếng Việt (ví dụ "chê độ" -> "chế độ"), hoặc bỏ ký tự rác
              rời rạc ("|", "__", "_").
- cần duyệt: đổi chữ cái gốc (không chỉ dấu), thêm/bớt từ, bỏ cả dòng, đổi dấu câu.
- bị chặn  : làm thay đổi bất kỳ chữ số nào (số ngày, số tiền, số Điều, tỷ lệ...).
"""

from __future__ import annotations

import difflib
import re
import unicodedata
from dataclasses import dataclass, field

_JUNK = re.compile(r"^[|_\-–—~`´¬‹›*.,;:]+$")


def strip_marks(text: str) -> str:
    """Bỏ dấu tiếng Việt, giữ nguyên chữ cái gốc (đ -> d)."""
    t = unicodedata.normalize("NFD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in t if not unicodedata.combining(ch))


def _digits(text: str) -> list[str]:
    return re.findall(r"\d+", text)


@dataclass
class Edit:
    before: str
    after: str
    kind: str  # "safe" | "review" | "blocked"
    reason: str


@dataclass
class GuardResult:
    edits: list[Edit] = field(default_factory=list)

    @property
    def blocked(self) -> list[Edit]:
        return [e for e in self.edits if e.kind == "blocked"]

    @property
    def review(self) -> list[Edit]:
        return [e for e in self.edits if e.kind == "review"]

    @property
    def verdict(self) -> str:
        if self.blocked:
            return "reject"
        if self.review:
            return "needs_review"
        return "accept"


def check_repair(original: str, repaired: str) -> GuardResult:
    """So sánh theo từ giữa bản gốc (OCR) và bản đã sửa, phân loại từng thay đổi."""
    result = GuardResult()
    a, b = original.split(), repaired.split()

    if _digits(original) != _digits(repaired):
        result.edits.append(
            Edit(" ".join(_digits(original)), " ".join(_digits(repaired)), "blocked",
                 "Dãy chữ số thay đổi")
        )

    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op == "equal":
            continue
        before, after = " ".join(a[i1:i2]), " ".join(b[j1:j2])
        if op == "delete" and all(_JUNK.match(w) for w in a[i1:i2]):
            result.edits.append(Edit(before, after, "safe", "Bỏ ký tự rác"))
        elif op == "replace" and i2 - i1 == j2 - j1:
            for x, y in zip(a[i1:i2], b[j1:j2], strict=True):
                if strip_marks(x).lower() == strip_marks(y).lower():
                    result.edits.append(Edit(x, y, "safe", "Chỉ sửa dấu"))
                elif re.sub(r"\W", "", x) == re.sub(r"\W", "", y):
                    result.edits.append(Edit(x, y, "review", "Đổi dấu câu"))
                else:
                    result.edits.append(Edit(x, y, "review", "Đổi chữ cái gốc"))
        else:
            result.edits.append(Edit(before, after, "review", f"Thêm/bớt/thay đổi cấu trúc ({op})"))
    return result
