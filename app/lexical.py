"""Chỉ mục từ khóa trong bộ nhớ tiến trình: BM25 trên từ, cặp từ liền nhau và cụm đồng nghĩa.

Dùng chung cách làm với `app/vector.py`: nạp từ bảng `chunks`, tự nạp lại khi số đoạn hoặc id lớn nhất đổi.
Lý do không xếp hạng bằng full-text của PostgreSQL: xem docs/adr/0010-tim-tu-khoa-bm25.md.
"""

from __future__ import annotations

import math
import threading
from collections import Counter
from dataclasses import dataclass, field

import psycopg

from app.synonyms import SYNONYMS
from app.text import FILLER_PHRASES, STOPWORDS, STOPWORDS_ACCENTED, accented_tokens, has_marks, token_list

K1 = 1.2
B = 0.75
TITLE_BOOST = 3.0  # một lần xuất hiện ở tiêu đề Điều tính như ba lần trong nội dung
PAIR_WEIGHT = 0.6  # cặp từ liền nhau: thưởng thêm ngoài điểm từng từ
PAIR_COVERAGE = 0.3  # phần đóng góp của cặp từ vào độ phủ
SYNONYM_WEIGHT = 2.0  # cụm đồng nghĩa thay cho cả cụm người dùng gõ
TITLE_FIT = 0.4  # thưởng tối đa (theo tỷ lệ điểm) khi mọi từ của tiêu đề Điều đều được câu hỏi nhắc tới

Phrase = tuple[str, ...]


@dataclass
class Unit:
    """Một ý cần tìm: khớp nếu đoạn luật có ít nhất một trong các cụm `options`."""

    options: list[Phrase]
    weight: float = 1.0
    cover: float = 1.0  # trọng số khi tính độ phủ


@dataclass
class _Field:
    postings: dict[Phrase, dict[int, float]] = field(default_factory=dict)
    length: dict[int, float] = field(default_factory=dict)
    title: dict[int, set[str]] = field(default_factory=dict)

    def add(self, cid: int, title: list[str], body: list[str]) -> None:
        tf: Counter[Phrase] = Counter()
        for tokens, boost in ((title, TITLE_BOOST), (body, 1.0)):
            for t in tokens:
                tf[(t,)] += boost
            for pair in zip(tokens, tokens[1:], strict=False):
                tf[pair] += boost
        for key, n in tf.items():
            self.postings.setdefault(key, {})[cid] = n
        self.title[cid] = set(title)
        self.length[cid] = len(title) * TITLE_BOOST + len(body)

    def phrase(self, phrase: Phrase) -> dict[int, float]:
        """Cụm dài hơn hai từ được coi là có mặt khi mọi cặp liền nhau của nó đều có mặt."""
        if len(phrase) <= 2:
            return self.postings.get(phrase, {})
        parts = [self.postings.get(p, {}) for p in zip(phrase, phrase[1:], strict=False)]
        smallest = min(parts, key=len)
        return {cid: min(p[cid] for p in parts) for cid in smallest if all(cid in p for p in parts)}


@dataclass
class LexicalHit:
    chunk_id: int
    score: float
    coverage: float


def _rules(tokenize) -> list[tuple[Phrase, list[Phrase]]]:
    rules = [(tuple(tokenize(said)), [tuple(tokenize(x)) for x in (said, *legal)])
             for said_all, legal in SYNONYMS for said in said_all]
    rules += [(tuple(tokenize(p)), []) for p in FILLER_PHRASES]  # không có cụm tương ứng: bỏ qua
    return sorted(rules, key=lambda r: -len(r[0]))  # cụm dài khớp trước


_RULES_ACCENTED = _rules(accented_tokens)
# Bỏ dấu thì cụm một từ dễ trùng nghĩa khác ("đẻ" = "để"), nên câu không dấu chỉ dùng cụm từ hai từ trở lên.
_RULES_PLAIN = [r for r in _rules(token_list) if len(r[0]) > 1]


def query_units(question: str) -> tuple[list[Unit], bool]:
    """Phân tích câu hỏi thành các ý cần tìm. Trả về (các ý, câu hỏi có dấu hay không)."""
    accented = has_marks(question)
    tokens = accented_tokens(question) if accented else token_list(question)
    stop = STOPWORDS_ACCENTED if accented else STOPWORDS
    rules = _RULES_ACCENTED if accented else _RULES_PLAIN

    units: list[Unit] = []
    seen: set[Phrase] = set()
    prev: str | None = None  # từ có nghĩa ngay trước, để tạo cặp từ
    i = 0
    while i < len(tokens):
        rule = next((r for r in rules if tuple(tokens[i:i + len(r[0])]) == r[0]), None)
        if rule:
            if rule[1] and rule[0] not in seen:
                seen.add(rule[0])
                units.append(Unit(rule[1], SYNONYM_WEIGHT, SYNONYM_WEIGHT))
            i += len(rule[0])
            prev = None
            continue
        tok = tokens[i]
        i += 1
        if tok in stop or (len(tok) < 2 and not tok.isdigit()):
            prev = None
            continue
        if (tok,) not in seen:
            seen.add((tok,))
            units.append(Unit([(tok,)]))
        if prev is not None and (prev, tok) not in seen:
            seen.add((prev, tok))
            units.append(Unit([(prev, tok)], PAIR_WEIGHT, PAIR_COVERAGE))
        prev = tok
    return units, accented


class LexicalIndex:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._state: tuple[tuple[int, int], _Field, _Field] | None = None

    def _get(self, conn: psycopg.Connection) -> tuple[_Field, _Field]:
        row = conn.execute("SELECT count(*) AS n, coalesce(max(id), 0) AS m FROM chunks").fetchone()
        sig = (int(row["n"]), int(row["m"]))
        with self._lock:
            if self._state is None or self._state[0] != sig:
                accented, plain = _Field(), _Field()
                for r in conn.execute("SELECT id, article_title, text FROM chunks"):
                    # Dòng đầu của đoạn lặp lại tiêu đề Điều, đã tính ở phần tiêu đề.
                    body = r["text"].split("\n", 1)[1] if "\n" in r["text"] else r["text"]
                    accented.add(r["id"], accented_tokens(r["article_title"]), accented_tokens(body))
                    plain.add(r["id"], token_list(r["article_title"]), token_list(body))
                self._state = (sig, accented, plain)
            return self._state[1], self._state[2]

    def search(self, conn: psycopg.Connection, question: str, eligible: set[int]) -> dict[int, LexicalHit]:
        """Điểm của mọi đoạn đủ điều kiện có ít nhất một ý khớp."""
        units, accented = query_units(question)
        if not units or not eligible:
            return {}
        fields = self._get(conn)
        index = fields[0] if accented else fields[1]
        total = len(eligible)
        avg = sum(index.length.get(c, 0.0) for c in eligible) / total or 1.0

        score: dict[int, float] = {}
        covered: dict[int, float] = {}
        cover_total = 0.0
        for u in units:
            tf: dict[int, float] = {}
            for option in u.options:
                for cid, n in index.phrase(option).items():
                    if cid in eligible:
                        tf[cid] = max(tf.get(cid, 0.0), n)
            # Ý không có trong kho vẫn nằm trong mẫu số của độ phủ: câu ngoài phạm vi có độ phủ thấp.
            idf = math.log(1 + (total - len(tf) + 0.5) / (len(tf) + 0.5))
            # Độ phủ dùng idf có sàn: từ có ở hầu hết các đoạn vẫn được tính, dù không giúp xếp hạng.
            cover = u.cover * (math.log((total + 1) / (len(tf) + 1)) + 1.0)
            cover_total += cover
            for cid, n in tf.items():
                norm = n + K1 * (1 - B + B * index.length[cid] / avg)
                score[cid] = score.get(cid, 0.0) + u.weight * idf * n * (K1 + 1) / norm
                covered[cid] = covered.get(cid, 0.0) + cover
        asked = {w for u in units for option in u.options for w in option}
        stop = STOPWORDS_ACCENTED if accented else STOPWORDS
        for cid in score:
            title = index.title[cid] - stop
            if title:  # "Đình công là gì?" hợp với Điều "Đình công" hơn là "Trình tự đình công"
                score[cid] *= 1 + TITLE_FIT * len(title & asked) / len(title)
        return {cid: LexicalHit(cid, s, covered.get(cid, 0.0) / cover_total if cover_total else 0.0)
                for cid, s in score.items()}

    def clear(self) -> None:
        with self._lock:
            self._state = None


LEXICAL = LexicalIndex()
