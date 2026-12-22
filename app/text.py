"""Chuẩn hóa văn bản và câu hỏi tiếng Việt cho tìm kiếm từ khóa.

Câu hỏi có dấu được so khớp có dấu ("phép" khác "pháp", "bạc" khác "bậc"); câu gõ không dấu được so khớp
không dấu. Vị trí đặt dấu thanh không quan trọng ("khỏe" = "khoẻ").
"""

from __future__ import annotations

import re
import unicodedata

from ingest.guard import strip_marks

# Từ rất phổ biến, không mang nghĩa pháp lý. "điều/khoản/điểm" là từ cấu trúc: có ở mọi đoạn luật.
_STOPWORDS_ACCENTED = """
    và của là có không được thì cho các những một tôi bị để khi nào gì sao bao nhiêu như thế với này đó
    ra hay hoặc từ đến trong về theo nếu sẽ đã đang rất làm mà mấy ai ở tại em anh chị mình bạn hỏi xin
    vui lòng giúp lâu cần phải muốn thuộc vậy ạ nhé à ơi thể công ty
    điều khoản điểm
"""
# Bản không dấu giữ riêng: bỏ dấu làm nhiều từ có nghĩa trùng với từ phổ biến nên danh sách ngắn hơn.
STOPWORDS = frozenset(
    """
    va cua la co khong duoc thi cho cac nhung mot toi bi de khi nao gi sao bao nhieu nhu the
    voi nay do thuc ra hay hoac tu den trong ve theo neu thi se da dang rat lam ma ai o tai
    em anh chi minh cong ty ban hoi xin vui long giup may can phai muon vay lau
    dieu khoan diem
    """.split()
)

# Cụm hỏi chung chung ("... trong trường hợp nào?"). Bỏ theo cụm vì từng từ riêng lẻ vẫn có nghĩa
# ("hợp" trong "hợp đồng"). Lời chào đi kèm câu hỏi cũng bỏ: "chào" trùng "chào bán dịch vụ" ở Điều 154.
FILLER_PHRASES = ("trường hợp", "xin chào", "chào bạn", "chào", "cảm ơn", "cám ơn")

_WORD = re.compile(r"[^\W_]+")
_TONES = "\u0300\u0301\u0303\u0309\u0323"  # huyền, sắc, ngã, hỏi, nặng


def fold_tone(word: str) -> str:
    """Đưa dấu thanh về cuối từ để "khỏe" và "khoẻ" giống nhau; giữ nguyên ă â ê ô ơ ư đ."""
    decomposed = unicodedata.normalize("NFD", word.lower())
    tones = "".join(ch for ch in decomposed if ch in _TONES)
    return "".join(ch for ch in decomposed if ch not in _TONES) + tones


STOPWORDS_ACCENTED = frozenset(fold_tone(w) for w in _STOPWORDS_ACCENTED.split())


def _percent(text: str) -> str:
    return text.replace("%", " phần trăm ")


def has_marks(text: str) -> bool:
    return strip_marks(text) != unicodedata.normalize("NFD", text)


def accented_tokens(text: str) -> list[str]:
    return [fold_tone(w) for w in _WORD.findall(unicodedata.normalize("NFC", _percent(text)))]


def token_list(text: str) -> list[str]:
    """Các từ đã bỏ dấu, viết thường."""
    return _WORD.findall(strip_marks(_percent(text)).lower())
