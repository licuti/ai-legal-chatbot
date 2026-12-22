from datetime import date

import pytest

from app.lexical import query_units
from app.retrieval import search
from app.text import accented_tokens, has_marks
from ingest.load import load_document

TODAY = date(2026, 12, 22)
F = ["lao_dong"]


def _chunk(n: int, title: str, body: str) -> dict:
    return {"ordinal": n, "path": [], "article": str(n), "article_title": title, "clauses": [], "part_index": 1,
            "part_count": 1, "citation": f"Điều {n}", "text": f"Điều {n}. {title}\n{body}"}


@pytest.fixture
def laws(conn):
    chunks = [
        _chunk(1, "Nghỉ hằng năm", "Người lao động được nghỉ 12 ngày làm việc."),
        _chunk(2, "Pháp luật áp dụng", "Mỗi năm cơ quan nghỉ xét pháp luật theo số ngày quy định, pháp luật khác."),
        _chunk(3, "Trình tự đình công", "Đình công theo trình tự. Đình công phải lấy ý kiến. Đình công có báo trước."),
        _chunk(4, "Đình công", "Đình công là sự ngừng việc tạm thời, tự nguyện và có tổ chức."),
        _chunk(5, "Chăm sóc sức khoẻ", "Khám định kỳ."),
    ]
    load_document(conn, chunks, doc_number="1/1", title="Luật thử", effective_from=date(2020, 1, 1), fields=F)


def _top(conn, q):
    hits = search(conn, q, fields=F, as_of=TODAY)
    return hits[0].article if hits else None


def test_tone_position_does_not_matter():
    assert accented_tokens("khỏe hóa") == accented_tokens("khoẻ hoá")
    assert accented_tokens("phép") != accented_tokens("pháp")


def test_has_marks():
    assert has_marks("nghỉ phép") and has_marks("đi") and not has_marks("nghi phep")


def test_everyday_wording_finds_legal_wording(laws, conn):
    assert _top(conn, "Mỗi năm được nghỉ phép bao nhiêu ngày?") == "1"
    assert _top(conn, "nghi phep bao nhieu ngay") == "1"


def test_accented_question_does_not_match_other_word(laws, conn):
    assert search(conn, "phép", fields=F, as_of=TODAY) == []
    assert _top(conn, "sức khỏe") == "5"


def test_article_named_by_the_question_wins(laws, conn):
    assert _top(conn, "Đình công là gì?") == "4"


def test_unknown_words_lower_coverage(laws, conn):
    full = search(conn, "đình công", fields=F, as_of=TODAY)[0].coverage
    partly = search(conn, "đình công visa Canada", fields=F, as_of=TODAY)[0].coverage
    assert full == pytest.approx(1.0) and partly < 0.6


def test_only_filler_words_gives_nothing(laws, conn):
    assert query_units("Trong trường hợp nào?")[0] == []
    assert search(conn, "Trong trường hợp nào?", fields=F, as_of=TODAY) == []
