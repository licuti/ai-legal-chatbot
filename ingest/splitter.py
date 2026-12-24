"""Tách văn bản pháp luật tiếng Việt theo cấu trúc Phần / Chương / Mục / Điều / Khoản.

Đơn vị lưu mặc định là một Điều (kèm các Khoản). Điều quá dài được tách theo Khoản,
mỗi đoạn luôn mang tiêu đề Điều và đường dẫn cấu trúc để truy xuất không mất ngữ cảnh.

Chỉ xử lý văn bản thuần (đã trích từ PDF/Word/HTML). Xem `ingest/loaders.py`.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import asdict, dataclass, field

DEFAULT_MAX_CHARS = 3000

_FLAGS = re.IGNORECASE

# Chỉ nhận "Phần thứ ..." để tránh nhầm với câu bắt đầu bằng chữ "Phần".
RE_PART = re.compile(r"^phần\s+thứ\s+(\S+)\s*[.:\-–]?\s*(.*)$", _FLAGS)
# Số La Mã của Chương chịu được lỗi OCR: H đọc thay cho II, Ị/l/1 thay cho I (xem _parse_roman).
RE_CHAPTER = re.compile(r"^chương\s+([ivxcdmhịl1]+|\d+)\b\s*[.:\-–]?\s*(.*)$", _FLAGS)
RE_SUBSECTION = re.compile(r"^tiểu\s+mục\s+(\d+|[ivxlc]+)\b\s*[.:\-–]?\s*(.*)$", _FLAGS)
RE_SECTION = re.compile(r"^mục\s+(\d+|[ivxlc]+)\b\s*[.:\-–]?\s*(.*)$", _FLAGS)
# Điều phải có dấu chấm hoặc hai chấm sau số, để không nhầm với câu dẫn chiếu
# như "Điều 5 của Luật này ..." nằm đầu dòng do ngắt dòng của PDF.
_VN_UPPER = "ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ"

# Số Điều chịu được lỗi OCR phổ biến: I/l/| đọc thay cho 1, O thay cho 0 (chỉ nhận chữ hoa I, O;
# chữ thường l chỉ nhận ở giữa/cuối chuỗi số). Hậu tố là chữ thường (3a, 9đ).
RE_ARTICLE = re.compile(
    r"^đi[eêềéèẻể]u\s+((?-i:[0-9][0-9IlO|]*))((?-i:[a-zđ]?))\s*"
    rf"(?:[.:]|,(?=\s+(?-i:[A-Z{_VN_UPPER}])(?!iều|hoản|ộ |uật)))\s*(.*)$",
    _FLAGS,
)
_OCR_DIGITS = str.maketrans({"I": "1", "l": "1", "|": "1", "O": "0"})
# Dấu nháy mở kiểu “ hoặc " KHÔNG coi là rác: dòng bắt đầu bằng dấu nháy là trích dẫn nội dung
# điều luật khác (thường trong điều sửa đổi, bổ sung), không phải tiêu đề Điều của văn bản này.
# Dấu * đầu dòng là ghi chú cuối trang (trích văn bản khác), không coi là rác.
_NOISE_PREFIX = re.compile(r"^[\s\-–—•·„_|~>»«.,:;\\/`´¬‹›]+")
RE_CLAUSE = re.compile(r"^(\d+)\.\s+(.*)$")
RE_POINT = re.compile(r"^([a-zđ])\)\s+(.*)$")

_PAGE_NUMBER = re.compile(r"^(?:[-–—]\s*)?\d{1,4}(?:\s*[-–—])?$")
_ARTICLE_NUM = re.compile(r"^(\d+)([a-zđ]?)$", re.IGNORECASE)


@dataclass
class Chunk:
    ordinal: int
    path: list[str]  # ví dụ ["Chương III", "Mục 1"]
    article: str  # "36", "3a"
    article_title: str
    clauses: list[str]  # các số Khoản có trong đoạn; rỗng nếu là cả Điều
    part_index: int  # thứ tự đoạn nếu Điều bị tách, bắt đầu từ 1
    part_count: int
    text: str
    char_count: int = 0
    citation: str = ""

    def __post_init__(self) -> None:
        self.char_count = len(self.text)
        if not self.citation:
            base = f"Điều {self.article}"
            if self.clauses:
                base += f" Khoản {', '.join(self.clauses)}"
            self.citation = base

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class SplitResult:
    chunks: list[Chunk] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    preamble_lines: int = 0

    @property
    def article_count(self) -> int:
        return len({c.article for c in self.chunks})


def normalize_text(raw: str) -> list[str]:
    """Chuẩn hóa Unicode (NFC), khoảng trắng, bỏ dòng chỉ là số trang. Trả về danh sách dòng."""
    text = unicodedata.normalize("NFC", raw)
    text = text.replace("\u00a0", " ").replace("\ufeff", "")
    text = text.replace("Ð", "Đ").replace("ð", "đ")  # chữ eth (U+00D0, U+00F0) gõ thay cho Đ, nhìn giống hệt
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines: list[str] = []
    for line in text.split("\n"):
        line = re.sub(r"[ \t]+", " ", line).strip()
        if not line:
            continue
        if _PAGE_NUMBER.match(line):
            continue
        lines.append(line)
    return lines


def _strip_noise(line: str) -> str:
    """Bỏ ký tự rác đầu dòng do OCR (gạch đầu dòng, dấu nháy, dấu gạch đứng...)."""
    return _NOISE_PREFIX.sub("", line)


_ROMAN = {"I": 1, "V": 5, "X": 10, "C": 100, "D": 500, "M": 1000}


def _parse_roman(token: str) -> int | None:
    """Đọc số La Mã đã qua sửa lỗi OCR (H→II, Ị/l/1→I); None nếu không đọc được."""
    if token.isdigit() and not set(token) <= {"1"}:
        return int(token)
    t = token.upper().replace("H", "II").replace("Ị", "I").replace("L", "I").replace("1", "I")
    if not t or any(ch not in _ROMAN for ch in t):
        return None
    total = 0
    for a, b in zip(t, t[1:] + " ", strict=True):
        v = _ROMAN[a]
        total += -v if b in _ROMAN and _ROMAN[b] > v else v
    return total


def _to_roman(n: int) -> str:
    out = ""
    for v, sym in ((1000, "M"), (500, "D"), (100, "C"), (90, "XC"), (50, "L"), (40, "XL"),
                   (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")):
        while n >= v:
            out += sym
            n -= v
    return out


def _resolve_chapter(token: str, prev: int, result: SplitResult) -> tuple[str, int]:
    """Trả về (chuỗi số hiệu Chương, giá trị). Dùng thứ tự để sửa lỗi OCR kiểu XI↔XII, VII↔VI."""
    expected = prev + 1
    if token.upper() == _to_roman(expected):  # đúng thứ tự, kể cả XL trở lên (L không phải lỗi OCR)
        return token.upper(), expected
    value = _parse_roman(token)
    if value is None:
        result.warnings.append(f"Không đọc được số Chương '{token}'; tạm gán Chương {_to_roman(expected)}.")
        return _to_roman(expected), expected
    if value != expected:
        # Sửa khi số đọc được không tăng (trùng/lùi) hoặc chỉ khác số lượng chữ I so với số kỳ vọng.
        same_skeleton = _to_roman(value).replace("I", "") == _to_roman(expected).replace("I", "")
        if value <= prev or same_skeleton:
            result.warnings.append(
                f"Chương '{token}' có thể là Chương {_to_roman(expected)} (nghi lỗi OCR, đã sửa theo thứ tự)."
            )
            return _to_roman(expected), expected
        result.warnings.append(f"Số Chương nhảy từ {prev} lên {value}: có thể thiếu trang hoặc thiếu Chương.")
    return _to_roman(value), value


def _clean_title(title: str) -> str:
    """Bỏ ký tự rác ở hai đầu tiêu đề; nếu gần như không còn chữ cái thì coi là rỗng."""
    cleaned = re.sub(r"^[^\wĐđ]+|[^\wĐđ.)]+$", "", title.strip())
    cleaned = re.sub(r"\s+[^\wĐđ]{1,3}(?=\s|$)", "", cleaned).strip()
    return cleaned if sum(ch.isalpha() for ch in cleaned) >= 4 else ""


def _heading_title(inline: str, lines: list[str], i: int) -> tuple[str, int]:
    """Tiêu đề Phần/Chương/Mục: phần cùng dòng và các dòng viết hoa liền sau (thường ngắt thành 2-3 dòng).

    Trả về (tiêu đề, số dòng đã dùng). Không lấy hết thì dòng còn lại sẽ dính vào Điều liền trước.
    """
    title = _clean_title(inline)
    used = 0
    if title and title.upper() != title:
        return title, 0
    for nxt in lines[i + 1 :]:
        if _is_structural(nxt) or RE_CLAUSE.match(nxt) or RE_POINT.match(nxt) or nxt.upper() != nxt:
            break
        # Dòng đầu phải ra chữ; dòng nối tiếp có thể rất ngắn ("VÀ").
        candidate = _clean_title(nxt) or (nxt if title and any(ch.isalpha() for ch in nxt) else "")
        if not candidate:
            break
        title = f"{title} {candidate}".strip()
        used += 1
    return title, used


def _is_structural(line: str) -> bool:
    head = _strip_noise(line)
    return bool(
        RE_PART.match(head)
        or RE_CHAPTER.match(head)
        or RE_SECTION.match(head)
        or RE_SUBSECTION.match(head)
        or RE_ARTICLE.match(head)
    )


def _merge_wrapped(lines: list[str]) -> list[str]:
    """Nối các dòng bị ngắt giữa câu; giữ nguyên dòng mở đầu Khoản, Điểm và hàng của bảng (" | ")."""
    merged: list[str] = []
    for line in lines:
        starts_item = bool(RE_CLAUSE.match(line) or RE_POINT.match(line))
        in_table = " | " in line or (bool(merged) and " | " in merged[-1])
        if merged and not starts_item and not in_table:
            merged[-1] = f"{merged[-1]} {line}"
        else:
            merged.append(line)
    return merged


def _pack(lines: list[str], max_chars: int) -> list[list[str]]:
    """Gom các dòng thành nhóm không vượt max_chars (một dòng quá dài vẫn giữ nguyên)."""
    groups: list[list[str]] = []
    current: list[str] = []
    size = 0
    for line in lines:
        add = len(line) + 1
        if current and size + add > max_chars:
            groups.append(current)
            current, size = [], 0
        current.append(line)
        size += add
    if current:
        groups.append(current)
    return groups


def split_text(raw: str, max_chars: int = DEFAULT_MAX_CHARS) -> SplitResult:
    lines = normalize_text(raw)
    result = SplitResult()

    part: str | None = None
    chapter_no = 0
    new_part = False
    chapter: str | None = None
    section: str | None = None
    subsection: str | None = None

    articles: list[dict] = []
    current: dict | None = None

    i = 0
    while i < len(lines):
        raw_line = lines[i]
        line = _strip_noise(raw_line) or raw_line

        m = RE_PART.match(line)
        if m:
            title, used = _heading_title(m.group(2), lines, i)
            part = f"Phần thứ {m.group(1)}" + (f" - {title}" if title else "")
            chapter = section = subsection = None
            new_part = True
            i += 1 + used
            continue

        m = RE_CHAPTER.match(line)
        if m:
            title, used = _heading_title(m.group(2), lines, i)
            i += used
            if new_part and m.group(1).upper() == "I":  # có luật đánh số Chương lại từ đầu ở mỗi Phần
                chapter_no = 0
            new_part = False
            if m.group(1).isdigit() and m.group(1) != "1" * len(m.group(1)):
                chap_str, chapter_no = m.group(1), int(m.group(1))
            else:
                chap_str, chapter_no = _resolve_chapter(m.group(1), chapter_no, result)
            chapter = f"Chương {chap_str}" + (f" - {title}" if title else "")
            section = subsection = None
            i += 1
            continue

        m = RE_SECTION.match(line)
        if m:
            title, used = _heading_title(m.group(2), lines, i)
            i += used
            section = f"Mục {m.group(1).upper()}" + (f" - {title}" if title else "")
            subsection = None
            i += 1
            continue

        m = RE_SUBSECTION.match(line)
        if m:
            title, used = _heading_title(m.group(2), lines, i)
            subsection = f"Tiểu mục {m.group(1).upper()}" + (f" - {title}" if title else "")
            i += 1 + used
            continue

        m = RE_ARTICLE.match(line)
        if m:
            digits = m.group(1)
            number = digits.translate(_OCR_DIGITS) + m.group(2)
            if number != digits + m.group(2):
                result.warnings.append(f"Điều {digits}{m.group(2)} đọc là Điều {number} (lỗi OCR, đã sửa).")
            current = {
                "path": [p for p in (part, chapter, section, subsection) if p],
                "number": number,
                "title": m.group(3).strip(),
                "body": [],
            }
            articles.append(current)
            i += 1
            continue

        if current is None:
            result.preamble_lines += 1
        else:
            current["body"].append(raw_line)
        i += 1

    _repair_sequence(articles, result)

    ordinal = 0
    for art in articles:
        body = _merge_wrapped(art["body"])
        heading = f"Điều {art['number']}. {art['title']}".rstrip()
        full = "\n".join([heading, *body])

        if len(full) <= max_chars:
            ordinal += 1
            result.chunks.append(
                Chunk(ordinal, art["path"], art["number"], art["title"], [], 1, 1, full)
            )
            continue

        intro, clauses = _split_clauses(body)
        pieces: list[tuple[list[str], list[str]]] = []  # (số khoản, dòng)
        for num, clause_lines in clauses:
            for group in _pack(clause_lines, max_chars - len(heading) - 1):
                pieces.append(([num] if num else [], group))
        if intro:
            if pieces:
                pieces[0] = (pieces[0][0], [*intro, *pieces[0][1]])
            else:
                pieces = [([], intro)]

        # gộp các đoạn liền nhau nếu còn chỗ, để tránh quá nhiều đoạn nhỏ
        packed: list[tuple[list[str], list[str]]] = []
        for nums, group in pieces:
            if packed:
                prev_nums, prev_lines = packed[-1]
                size = sum(len(x) + 1 for x in prev_lines) + sum(len(x) + 1 for x in group)
                if size + len(heading) + 1 <= max_chars:
                    merged_nums = [*prev_nums, *[n for n in nums if n not in prev_nums]]
                    packed[-1] = (merged_nums, [*prev_lines, *group])
                    continue
            packed.append((nums, group))

        total = len(packed)
        for idx, (nums, group) in enumerate(packed, start=1):
            ordinal += 1
            text = "\n".join([heading, *group])
            result.chunks.append(
                Chunk(ordinal, art["path"], art["number"], art["title"], nums, idx, total, text)
            )

    result.warnings.extend(validate_articles([a["number"] for a in articles]))
    if not articles:
        result.warnings.append("Không tìm thấy dòng 'Điều N.' nào; kiểm tra lại định dạng văn bản.")
    return result


def _is_subsequence(small: str, big: str) -> bool:
    it = iter(big)
    return all(ch in it for ch in small)


def _repair_sequence(articles: list[dict], result: SplitResult) -> None:
    """Sửa lỗi OCR dư/thừa chữ số trong số Điều dựa vào thứ tự (ví dụ 617 → 67).

    Chỉ sửa khi số hiện tại làm đứt thứ tự, số kế tiếp đúng bằng số kỳ vọng + 1, và số kỳ vọng
    là dãy con của số đọc được. Mỗi lần sửa đều ghi cảnh báo để người kiểm tra lại.
    """
    plain = [(idx, a["number"]) for idx, a in enumerate(articles) if a["number"].isdigit()]
    for pos in range(1, len(plain) - 1):
        idx, num = plain[pos]
        prev_val = int(plain[pos - 1][1])
        next_val = int(plain[pos + 1][1])
        expected = prev_val + 1
        if int(num) == expected or next_val != expected + 1:
            continue
        if _is_subsequence(str(expected), num):
            articles[idx]["number"] = str(expected)
            plain[pos] = (idx, str(expected))
            result.warnings.append(
                f"Điều {num} có thể là Điều {expected} "
                "(nghi lỗi OCR, đã sửa theo thứ tự; cần đối chiếu bản gốc)."
            )


def _split_clauses(body: list[str]) -> tuple[list[str], list[tuple[str | None, list[str]]]]:
    """Tách thân Điều thành phần dẫn (trước Khoản 1) và danh sách (số Khoản, các dòng)."""
    intro: list[str] = []
    clauses: list[tuple[str | None, list[str]]] = []
    for line in body:
        m = RE_CLAUSE.match(line)
        if m:
            clauses.append((m.group(1), [line]))
        elif clauses:
            clauses[-1][1].append(line)
        else:
            intro.append(line)
    return intro, clauses


def validate_articles(numbers: list[str]) -> list[str]:
    """Kiểm tra số Điều: trùng, thiếu số, thứ tự bất thường. Điều có hậu tố (3a) không tính khoảng trống."""
    warnings: list[str] = []
    seen: set[str] = set()
    last_plain: int | None = None
    for num in numbers:
        if num in seen:
            warnings.append(f"Điều {num} xuất hiện nhiều hơn một lần.")
        seen.add(num)
        m = _ARTICLE_NUM.match(num)
        if not m:
            warnings.append(f"Số Điều không nhận dạng được: {num!r}.")
            continue
        value, suffix = int(m.group(1)), m.group(2)
        if suffix:
            continue
        if last_plain is not None:
            if value == last_plain:
                pass
            elif value < last_plain:
                warnings.append(f"Thứ tự bất thường: Điều {value} đứng sau Điều {last_plain}.")
            elif value > last_plain + 1:
                missing = ", ".join(str(n) for n in range(last_plain + 1, value))
                warnings.append(f"Thiếu số Điều: {missing} (giữa Điều {last_plain} và Điều {value}).")
        last_plain = value
    return warnings
