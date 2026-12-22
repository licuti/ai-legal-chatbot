import json
from datetime import date
from pathlib import Path

import pytest

from ingest.consolidate import build_versions, load_versions
from ingest.load import LoadError

SPEC_FILE = Path(__file__).resolve().parents[2] / "ingest" / "amendments" / "45-2019-qh14.json"


def _chunk(n: int, text: str) -> dict:
    return {"ordinal": n, "path": [], "article": str(n), "article_title": "T", "clauses": [], "part_index": 1,
            "part_count": 1, "citation": f"Điều {n}", "text": text}


CHUNKS = [_chunk(1, "nghỉ 06 tháng"), _chunk(2, "nộp học phí")]
SPEC = {
    "doc_number": "1/1", "title": "Luật thử", "effective_from": "2021-01-01",
    "amendments": [
        {"effective_from": "2026-07-01", "article": "1", "old": "06 tháng", "new": "07 tháng"},
        {"effective_from": "2026-01-01", "article": "2", "old": "nộp học phí", "new": "miễn học phí"},
    ],
}


def test_versions_are_contiguous_and_cumulative():
    v = build_versions(CHUNKS, SPEC)
    assert [(x.effective_from, x.effective_to) for x in v] == [
        (date(2021, 1, 1), date(2026, 1, 1)), (date(2026, 1, 1), date(2026, 7, 1)), (date(2026, 7, 1), None)]
    assert [[c["text"] for c in x.chunks] for x in v] == [
        ["nghỉ 06 tháng", "nộp học phí"], ["nghỉ 06 tháng", "miễn học phí"], ["nghỉ 07 tháng", "miễn học phí"]]
    assert CHUNKS[0]["text"] == "nghỉ 06 tháng"  # không sửa dữ liệu đầu vào


@pytest.mark.parametrize("old", ["không có", "h"])  # không thấy / thấy nhiều chỗ
def test_ambiguous_or_missing_text_is_rejected(old):
    bad = {**SPEC, "amendments": [{"effective_from": "2026-01-01", "article": "1", "old": old, "new": "x"}]}
    with pytest.raises(LoadError):
        build_versions(CHUNKS, bad)


def test_exactly_one_version_applies_on_any_day(conn):
    load_versions(conn, build_versions(CHUNKS, SPEC), SPEC, fields=["lao_dong"])
    ids = load_versions(conn, build_versions(CHUNKS, SPEC), SPEC, fields=["lao_dong"])  # chạy lại được
    assert len(ids) == conn.execute("SELECT count(*) AS n FROM documents").fetchone()["n"] == 3
    for day, expected in ((date(2025, 12, 31), "06"), (date(2026, 6, 30), "06"), (date(2026, 7, 1), "07")):
        rows = conn.execute(
            "SELECT c.text FROM chunks c JOIN documents d ON d.id = c.document_id WHERE c.article = '1' "
            "AND d.effective_from <= %(d)s AND (d.effective_to IS NULL OR %(d)s < d.effective_to)",
            {"d": day}).fetchall()
        assert len(rows) == 1 and expected in rows[0]["text"]


def test_labour_code_amendments_name_their_legal_basis():
    spec = json.loads(SPEC_FILE.read_text(encoding="utf-8"))
    assert {(a["article"], a["effective_from"]) for a in spec["amendments"]} == {
        ("59", "2026-01-01"), ("61", "2026-01-01"), ("154", "2026-01-01"), ("139", "2026-07-01")}
    assert all(a["by"] and a["old"] != a["new"] for a in spec["amendments"])
