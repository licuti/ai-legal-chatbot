"""Nhận ra câu xã giao (chào, cảm ơn, hỏi bot là ai) để trả lời ngay, không tra luật và không gọi LLM.

Chỉ nhận khi CẢ câu là xã giao. "Chào bạn, nghỉ phép năm mấy ngày?" vẫn là câu hỏi luật.
"""

from __future__ import annotations

from app.suggestions import suggestions_for
from app.text import token_list

# So khớp không dấu, cụm dài trước.
_PHRASES = {
    "greeting": """xin chao|kinh chao|chao|hello|helo|hi|hey|alo|good morning|chao buoi sang|chao buoi chieu
        |chao buoi toi|ban khoe khong|khoe khong|co ai o do khong|co ai khong|test|bat dau""",
    "thanks": "cam on|xin cam on|thank you|thanks|thank|tks|cam on rat nhieu",
    "goodbye": "tam biet|bye|bye bye|goodbye|hen gap lai|chuc ngu ngon|chuc mot ngay tot lanh",
    "about": """ban la ai|ban la gi|ban ten gi|ban ten la gi|ban la bot
        |ban co phai la nguoi|day la gi
        |ban giup duoc gi|ban giup gi duoc|ban giup duoc nhung gi|ban lam duoc gi|ban co the giup gi
        |ban co the lam gi
        |ban co the giup duoc gi|ban biet gi|ban tra loi duoc gi|giup toi voi|giup minh voi""",
    "ack": "ok|oke|okay|okie|duoc roi|hieu roi|da hieu|toi hieu roi|minh hieu roi|ro roi"
           "|tot qua|hay qua|tuyet voi",
}
_KIND_OF = {tuple(p.split()): kind for kind, text in _PHRASES.items()
            for p in " ".join(text.split()).replace(" |", "|").split("|")}
_LONGEST = max(map(len, _KIND_OF))
# Từ đệm đi kèm câu xã giao; tự chúng không phải câu xã giao.
_FILLER = frozenset("""
    ban anh chi em ad admin bot shop luat su toi minh moi nguoi cac tro ly nhe nha a ah oi roi
    nhieu rat lam vay da vang cho hoi the xin duoc khong va""".split())
_ORDER = ("about", "goodbye", "thanks", "greeting", "ack")


def small_talk(question: str) -> str | None:
    """Loại câu xã giao, hoặc None nếu câu có nội dung khác."""
    words = token_list(question)
    found: set[str] = set()
    i = 0
    while i < len(words):
        for n in range(min(_LONGEST, len(words) - i), 0, -1):
            kind = _KIND_OF.get(tuple(words[i:i + n]))
            if kind:
                found.add(kind)
                i += n
                break
        else:
            if words[i] not in _FILLER:
                return None
            i += 1
    return next((k for k in _ORDER if k in found), None)


def small_talk_reply(kind: str, fields: list[str], field_names: dict[str, str]) -> str:
    names = [field_names.get(f, f).lower() for f in fields]
    scope = " và ".join(filter(None, [", ".join(names[:-1]), names[-1] if names else ""]))
    example = next(iter(suggestions_for(fields)), "")
    ask = f"Bạn muốn hỏi việc gì? Ví dụ: “{example}”" if example else "Bạn muốn hỏi việc gì?"
    about = (f"Mình là trợ lý tự động tra cứu quy định pháp luật về {scope}, "
             "trả lời kèm điều luật để bạn kiểm tra.")
    return {
        "greeting": f"Chào bạn! {about}\n\n{ask}",
        "about": f"{about} Mình không phải luật sư và không thay thế tư vấn của luật sư.\n\n{ask}",
        "thanks": "Không có gì! Khi cần hỏi thêm, bạn cứ nhắn ở đây.",
        "goodbye": "Tạm biệt bạn! Khi cần tra cứu quy định, bạn cứ quay lại.",
        "ack": "Bạn cần hỏi thêm điều gì thì cứ nhắn tiếp nhé.",
    }[kind]
