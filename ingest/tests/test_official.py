import json
import struct
import zipfile
from datetime import date

import pytest

from ingest import official
from ingest.official import (
    Fetcher,
    FetchError,
    amendment_history,
    check_url,
    html_to_text,
    inspect,
    join_issues,
    own_details,
    process,
    read_congbao,
    read_doc,
    read_docx,
    read_vbpl,
)

CONSOLIDATED = """LUẬT
CÂU LẠC BỘ
Luật Câu lạc bộ số 01/2020/QH14 ngày 01 tháng 6 năm 2020 của Quốc hội, có hiệu lực kể từ ngày 01 tháng 01 năm 2021, được sửa đổi, bổ sung bởi:
1. Luật Đọc sách số 09/2025/QH15 ngày 10 tháng 12 năm 2025 của Quốc hội, có hiệu lực kể từ ngày 01 tháng 7 năm 2026.
Quốc hội ban hành Luật Câu lạc bộ[1].
Chương I
QUY ĐỊNH CHUNG
Điều 1. Phạm vi điều chỉnh
Luật này quy định về câu lạc bộ.[2]
Điều 2. Hiệu lực thi hành
1. Luật này có hiệu lực từ ngày 01 tháng 01 năm 2021.
Luật này được Quốc hội khóa XIV thông qua ngày 01 tháng 6 năm 2020.
XÁC THỰC VĂN BẢN HỢP NHẤT
[1] Luật Đọc sách số 09/2025/QH15 có căn cứ ban hành như sau:
Điều 9. Hiệu lực thi hành
"""


def _page(doc: dict, content: str) -> str:
    size = format(len(content.encode()), "x")
    parts = [f"1:x\n26:T{size},", content + '5:{"initialDoc":' + json.dumps(doc, ensure_ascii=False) + "}"]
    return "".join(f"<script>self.__next_f.push({json.dumps([1, p])})</script>" for p in parts)


def test_consolidated_text_drops_notes_and_reads_history():
    r = inspect(CONSOLIDATED, today=date(2026, 12, 24))
    assert (r["articles"], r["issues"]) == (2, [])
    assert [h["doc_number"] for h in r["history"]] == ["01/2020/QH14", "09/2025/QH15"]
    assert r["history"][1]["effective_from"] == "2026-07-01"
    text = "\n".join(c["text"] for c in r["chunks"])
    assert "[2]" not in text and "thông qua" not in text and "Đọc sách" not in text


def test_warns_when_consolidated_text_contains_future_change():
    issues = inspect(CONSOLIDATED, today=date(2026, 3, 1))["issues"]
    assert issues == ["Đã gộp phần sửa đổi chưa có hiệu lực (09/2025/QH15)."]


def test_warns_when_tail_cut_swallows_next_article():
    text = "Điều 1. Một\nNội dung.\n_____\nĐiều 2. Hai\nNội dung."
    assert inspect(text)["issues"] == ["Phần cuối bị cắt vẫn còn Điều 2."]


def test_history_ignores_articles():
    assert amendment_history("Điều 1. A\nLuật B số 1/2020/QH14 có hiệu lực từ ngày 01 tháng 01 năm 2021") == []


def test_read_vbpl_resolves_text_block():
    content = '<html><p class="prov-article">Điều 1. Phạm\n vi</p><p>Đoạn &amp; chữ</p></html>'
    doc, text = read_vbpl(_page({"docNum": "1/2020/QH14", "documentContent": {"content": "$26"}}, content))
    assert doc["docNum"] == "1/2020/QH14"
    assert text == "Điều 1. Phạm vi\nĐoạn & chữ"


def test_read_vbpl_without_data_fails():
    with pytest.raises(FetchError):
        read_vbpl("<html>Đang tải</html>")


def test_html_table_keeps_cells_apart():
    assert html_to_text("<table><tr><td><p>Năm</p></td><td><p>60</p><p>tuổi</p></td></tr></table>") == "Năm | 60 tuổi"


def test_read_docx_tables_and_notes(tmp_path):
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

    def p(t):
        return f"<w:p><w:r><w:t>{t}</w:t></w:r></w:p>"

    path = tmp_path / "a.docx"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(
            "word/document.xml",
            f"<w:document {ns}><w:body>{p('Điều 1. A')}<w:tbl><w:tr><w:tc>{p('Năm')}</w:tc><w:tc>{p('60')}"
            f"</w:tc></w:tr></w:tbl>{p('Hết')}</w:body></w:document>",
        )
        z.writestr("word/footnotes.xml", f"<w:footnotes {ns}><w:footnote>{p('Ghi chú')}</w:footnote></w:footnotes>")
    assert read_docx(path) == ("Điều 1. A\nNăm | 60\nHết", "Ghi chú")


def test_read_docx_drops_typed_note_number_but_keeps_square_metre(tmp_path):
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    sup = '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr>{}</w:r>'
    body = (
        "<w:p><w:r><w:t>1.</w:t></w:r>" + sup.format("<w:t>4</w:t>") + sup.format('<w:footnoteReference w:id="4"/>')
        + "<w:r><w:t> Nghỉ 90 m</w:t></w:r>" + sup.format("<w:t>2</w:t>") + "<w:r><w:t>.</w:t></w:r></w:p>"
    )
    path = tmp_path / "a.docx"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", f"<w:document {ns}><w:body>{body}</w:body></w:document>")
    assert read_docx(path)[0] == "1. Nghỉ 90 m2."


def test_read_congbao():
    page = (
        "Ban hành: 21/11/2026\n<span> - Hiệu lực: 01/03/2027</span>"
        '<h1 class="title">\nLu&#x1EAD;t s&#x1ED1; 1</h1>'
        '<a href="https://g7.cdnchinhphu.vn/a?x=1&amp;y=2" data-id="1" title="2026_1.docx" class="b">x</a>'
    )
    assert read_congbao(page) == {
        "title": "Luật số 1",
        "issued": "2026-11-21",
        "effective": "2027-03-01",
        "files": [("https://g7.cdnchinhphu.vn/a?x=1&y=2", "docx")],
    }


def test_read_congbao_document_split_over_issues():
    link = '<a href="https://g7.cdnchinhphu.vn/{0}" title="2025_{0} &#x2B; 9_135-VBHN.doc">x</a>'
    page = link.format(1) + link.format(1) + link.format(2)
    assert read_congbao(page)["files"] == [
        ("https://g7.cdnchinhphu.vn/1", "doc"),
        ("https://g7.cdnchinhphu.vn/2", "doc"),
    ]
    with pytest.raises(FetchError, match="khác nhau"):
        read_congbao(page + '<a href="https://g7.cdnchinhphu.vn/3" title="2025_3_136-VBHN.doc">x</a>')


def test_join_issues_drops_repeated_headers():
    first = "Điều 1. A\nMột.\n(Xem tiếp Công báo số 3 + 4)"
    second = "VĂN BẢN KHÁC\nhợp nhất Luật A\n(Tiếp theo Công báo số 1 + 2)\nHai.\nĐiều 2. B"
    assert join_issues([first, second]) == "Điều 1. A\nMột.\nHai.\nĐiều 2. B"


def test_appendix_is_not_part_of_last_article():
    r = inspect("Điều 1. Một\nTheo Phụ lục I.\nĐiều 2. Hai\nNội dung.\nPhụ lục I\nDANH MỤC\n1 | Chất A")
    assert r["chunks"][-1]["text"] == "Điều 2. Hai\nNội dung."
    assert r["appendix"].endswith("1 | Chất A")
    assert r["issues"] == ["Có phụ lục (3 dòng) để ở file riêng, chưa tách thành đoạn."]


def test_repealed_article_is_listed_but_short_heading_still_warns():
    r = inspect("Điều 1. (được bãi bỏ)\nĐiều 2. Trống\nĐiều 3. Ba\nNội dung.")
    assert r["repealed"] == ["1"]
    assert r["issues"] == ["Điều 2 chỉ có tiêu đề."]


def test_own_number_and_effective_date():
    text = "QUỐC HỘI | CỘNG HÒA\nLuật số: 36/2026/QH16\nĐiều 1. A\n1. Bộ luật này có hiệu lực thi hành từ ngày 01 tháng 3 năm 2027."
    assert own_details(text) == ("36/2026/QH16", "2027-03-01")


def test_history_accepts_effect_without_tu():
    text = "Luật A số 52/2014/QH13 ngày 19 tháng 6 năm 2014 của Quốc hội, có hiệu lực ngày 01 tháng 01 năm 2015, được sửa đổi"
    assert amendment_history(text)[0]["effective_from"] == "2015-01-01"


def _doc(text: str, *, flags: int = 0) -> bytes:
    """File .doc tối giản: đủ vỏ OLE và bảng đoạn chữ để thử bộ đọc."""
    body = text.encode("utf-16-le")
    word = bytearray(8192)
    struct.pack_into("<H8xH", word, 0, 0xA5EC, flags)
    struct.pack_into("<I", word, 0x4C, len(text) - len("GHI CHÚ"))
    word[1024 : 1024 + len(body)] = body
    clx = b"\x02" + struct.pack("<I", 16) + struct.pack("<II", 0, len(text)) + struct.pack("<HIH", 0, 1024, 0)
    struct.pack_into("<II", word, 0x1A2, 0, len(clx))
    table = clx.ljust(4096, b"\0")

    def entry(name, kind, start, size):
        raw = (name + "\0").encode("utf-16-le")
        return raw.ljust(64, b"\0") + struct.pack("<HB", len(raw), kind) + bytes(49) + struct.pack("<IQ", start, size)[:12]

    end, free = 0xFFFFFFFE, 0xFFFFFFFF
    fat = [0xFFFFFFFD, end, *range(3, 18), end, *range(19, 26), end]
    head = bytearray(512)
    head[:8] = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
    struct.pack_into("<HH", head, 30, 9, 6)
    struct.pack_into("<7I", head, 48, 1, 0, 4096, end, 0, end, 0)
    struct.pack_into("<109I", head, 76, 0, *[free] * 108)
    directory = entry("Root Entry", 5, end, 0) + entry("WordDocument", 2, 2, 8192) + entry("0Table", 2, 18, 4096)
    return bytes(head) + struct.pack("<128I", *fat, *[free] * (128 - len(fat))) + directory.ljust(512, b"\0") + bytes(word) + table


def test_read_doc(tmp_path):
    path = tmp_path / "a.doc"
    path.write_bytes(_doc('Điều 1. A\r\x13 HYPERLINK "x" \x14Chữ\x15 b\x02\rNăm\x0760\x07\x07Hết\rGHI CHÚ'))
    assert read_doc(path) == "Điều 1. A\nChữ b\nNăm | 60\nHết\n"
    path.write_bytes(_doc("Điều 1. GHI CHÚ", flags=0x0100))
    with pytest.raises(FetchError, match="mật khẩu"):
        read_doc(path)
    path.write_bytes(b"\xd0\xcf" + bytes(600))
    with pytest.raises(FetchError):
        read_doc(path)


@pytest.mark.parametrize("url", ["http://vbpl.vn/a", "https://vbpl.vn.example.com/a", "https://example.com/", "file:///etc/passwd"])
def test_only_official_hosts(url):
    with pytest.raises(FetchError):
        check_url(url)


def test_robots_rules_are_respected(monkeypatch):
    seen = []

    def fake(self, url):
        seen.append(url)
        return b"\xef\xbb\xbfUser-Agent: *\nAllow: /\nDisallow: /api/\n"

    monkeypatch.setattr(Fetcher, "_open", fake)
    f = Fetcher(delay=0)
    f.get("https://vbpl.vn/van-ban/chi-tiet/a")
    with pytest.raises(FetchError, match="robots"):
        f.get("https://vbpl.vn/api/doc")
    assert not any("/api/" in u for u in seen)


def test_process_flags_wrong_number_and_reuses_raw_file(tmp_path):
    calls = []

    class Fake:
        def get(self, url):
            calls.append(url)
            doc = {"docNum": "2/2020/QH14", "title": "Luật A", "effFrom": "2021-01-01T00:00:00", "documentContent": {"content": "$26"}}
            return _page(doc, "<p>Điều 1. A</p><p>Nội dung.</p>").encode()

    entry = {"key": "a", "name": "A", "doc_number": "1/2020/QH14", "url": "https://vbpl.vn/x", "fields": []}
    r = process(entry, Fake(), tmp_path / "raw", tmp_path / "out")
    process(entry, Fake(), tmp_path / "raw", tmp_path / "out")
    assert len(calls) == 1
    assert r["effective_from"] == "2021-01-01"
    assert r["issues"] == ["Số hiệu trong danh mục là 1/2020/QH14, nguồn ghi: 2/2020/QH14."]
    assert json.loads((tmp_path / "out" / "a.jsonl").read_text(encoding="utf-8"))["article"] == "1"
    assert official.USER_AGENT.startswith("ai-legal-chatbot")
