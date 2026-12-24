import json
import struct
import zipfile
from datetime import date

import pytest

from ingest import official
from ingest.official import (
    Fetcher,
    FetchError,
    _DocLists,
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
    read_word,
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


def test_read_docx_applies_all_caps_formatting(tmp_path):
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    path = tmp_path / "a.docx"
    runs = "".join(
        f"<w:r><w:rPr>{caps}</w:rPr><w:t>{t}</w:t></w:r>"
        for caps, t in [("<w:caps/>", "điỀu tra "), ('<w:caps w:val="0"/>', "cơ bản")]
    )
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", f"<w:document {ns}><w:body><w:p>{runs}</w:p></w:body></w:document>")
    assert read_docx(path)[0] == "ĐIỀU TRA cơ bản"


def test_read_docx_computes_numbers_that_word_adds(tmp_path):
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

    def p(text, num="", level=0, style=""):
        ref = f'<w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{num}"/></w:numPr>' if num else ""
        style = f'<w:pStyle w:val="{style}"/>' if style else ""
        return f"<w:p><w:pPr>{style}{ref}</w:pPr><w:r><w:t>{text}</w:t></w:r></w:p>"

    def lvl(i, kind, text):
        return f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="{kind}"/><w:lvlText w:val="{text}"/></w:lvl>'

    path = tmp_path / "a.docx"
    body = [
        p("Tên", style="Dieu"), p("một", "2"), p("ý", "2", 1), p("ý", "2", 1), p("hai", "2"), p("ý", "2", 1),
        p("Khác", style="DieuCon"), p("lại từ đầu", "3"), p("tiếp", "3"), p("không số", "0", style="Dieu"),
        p("", "3"), f"<w:tbl><w:tr><w:tc>{p('', '3')}</w:tc><w:tc>{p('Ngành')}</w:tc></w:tr></w:tbl>",
    ]  # fmt: skip
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", f"<w:document {ns}><w:body>{''.join(body)}</w:body></w:document>")
        z.writestr(
            "word/numbering.xml",
            f'<w:numbering {ns}><w:abstractNum w:abstractNumId="0">{lvl(0, "decimal", "Điều %1.")}</w:abstractNum>'
            f'<w:abstractNum w:abstractNumId="1">{lvl(0, "decimal", "%1.")}{lvl(1, "lowerLetter", "%2)")}</w:abstractNum>'
            '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>'
            '<w:num w:numId="3"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/>'
            "</w:lvlOverride></w:num></w:numbering>",
        )
        z.writestr(
            "word/styles.xml",
            f'<w:styles {ns}><w:style w:styleId="Dieu"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>'
            '<w:style w:styleId="DieuCon"><w:basedOn w:val="Dieu"/></w:style></w:styles>',
        )
    assert read_docx(path)[0].split("\n") == [
        "Điều 1. Tên", "1. một", "a) ý", "b) ý", "2. hai", "a) ý",
        "Điều 2. Khác", "1. lại từ đầu", "2. tiếp", "không số", "", "4. | Ngành",
    ]  # fmt: skip


def test_doc_lists_number_paragraphs():
    """Bảng danh sách .doc tối giản: hai mức ("%1." và "%2)"), đoạn thứ ba lấy số từ kiểu đoạn."""

    def level(kind, text):
        raw = text.encode("utf-16-le")
        return struct.pack("<iB23x", 1, kind) + struct.pack("<H", len(text)) + raw

    levels = level(0, "\x00.") + level(4, "\x01)") + level(0, "") * 7
    plf_lst = struct.pack("<H", 1) + struct.pack("<i22xBx", 77, 0)
    plf_lfo = struct.pack("<I", 1) + struct.pack("<i8xB3x", 77, 0) + b"\xff" * 4
    numbered = struct.pack("<HH", 0x460B, 1)
    style = struct.pack("<HHHHH", 0, 1 | 0xFFF << 4, 1, 0, 0) + struct.pack("<HH", 0, 0)
    style += struct.pack("<HH", 2 + len(numbered), 0) + numbered
    stsh = struct.pack("<HHH", 4, 1, 10) + struct.pack("<H", len(style)) + style
    table, places = b"", {}
    for index, data in ((73, plf_lst), (0, levels), (74, plf_lfo), (1, stsh), (13, struct.pack("<3I", 0, 999, 2))):
        places[index] = (len(table), len(data))
        table += data
    word = bytearray(1536)
    for index in (73, 74, 1, 13):
        struct.pack_into("<II", word, 0x9A + 8 * index, *places[index])
    page = bytearray(512)
    page[511] = 4
    struct.pack_into("<5I", page, 0, 0, 10, 20, 30, 40)
    second = numbered + struct.pack("<HB", 0x260A, 1)
    off = struct.pack("<HH", 0x460B, 0)
    for i, (at, props) in enumerate([(200, numbered), (240, second), (280, b""), (320, off)]):
        page[20 + 13 * i] = at // 2
        size = 2 + len(props)
        head = bytes([(size + 1) // 2]) if size % 2 else bytes([0, size // 2])
        page[at : at + len(head) + size] = head + struct.pack("<H", 0) + props
    word[1024:] = page
    lists = _DocLists(bytes(word), table)
    assert [lists.label(x) for x in (9, 19, 29, 39, 50)] == ["1.", "a)", "2.", "", ""]


def test_read_word_goes_by_content_not_extension(tmp_path):
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    path = tmp_path / "a.doc"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", f"<w:document {ns}><w:body><w:p><w:r><w:t>Chữ</w:t></w:r></w:p></w:body></w:document>")
    assert read_word(path) == "Chữ"
    path.write_bytes(_doc("Điều 1. GHI CHÚ"))
    assert read_word(path) == "Điều 1. "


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
    assert join_issues([first, second.replace("Tiếp theo", "Xem tiếp")]) == "Điều 1. A\nMột.\nHai.\nĐiều 2. B"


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


def test_history_keeps_amending_law_with_long_title():
    others = ", ".join(f"Luật Tên dài số {n}/2020/QH14" for n in range(1, 15))
    line = f"4. Luật số 90/2025/QH15 ngày 25 tháng 6 năm 2025 của Quốc hội sửa đổi {others}, có hiệu lực kể từ ngày 01 tháng 7 năm 2025;"
    assert [(h["doc_number"], h["effective_from"]) for h in amendment_history(line)] == [("90/2025/QH15", "2025-07-01")]


def test_repealed_chapter_is_named_in_the_gap_warning():
    r = inspect(
        "Chương I\nTÊN\nĐiều 1. A\nNội dung.\nChương II (được bãi bỏ)\nChương III\nTÊN\nĐiều 4. (Được bãi bỏ)\n"
        "Điều 5.43(được bãi bỏ)\nĐiều 6. B\nNội dung.\nĐiều 8. C\nNội dung."
    )
    assert r["repealed"] == ["4", "5"]
    assert r["issues"] == [
        "Thiếu số Điều: 2, 3 (giữa Điều 1 và Điều 4). Nguồn ghi ở đoạn này: Chương II (được bãi bỏ).",
        "Thiếu số Điều: 7 (giữa Điều 6 và Điều 8).",
    ]


def test_appendix_after_signature_is_kept():
    r = inspect("Điều 1. A\nNội dung.\nCHỦ TỊCH QUỐC HỘI\nTên\nPhụ lục I\nCÁC CHẤT CẤM\n1 | X\n[1] Chú thích")
    assert r["appendix"] == "Phụ lục I\nCÁC CHẤT CẤM\n1 | X"
    assert r["issues"] == ["Có phụ lục (3 dòng) để ở file riêng, chưa tách thành đoạn."]


def test_articles_written_as_bare_lines():
    r = inspect("Chương I\nTÊN\nĐiều 1\n1. Một.\n2. Hai.\nĐiều 2\nBa theo Điều 1\nĐiều 3\nBốn.")
    assert (r["articles"], r["issues"]) == (3, [])
    assert r["chunks"][1]["text"].split("\n")[1:] == ["Ba theo Điều 1"]


def test_history_keeps_base_law_without_effective_date():
    text = (
        "Luật A số 21-LCT/HĐNN8 ngày 30 tháng 6 năm 1989 của Quốc hội được sửa đổi, bổ sung bởi:\n"
        "Luật B số 113/2025/QH15 của Quốc hội, có hiệu lực kể từ ngày 01 tháng 7 năm 2026."
    )
    assert [(h["doc_number"], h["effective_from"]) for h in amendment_history(text)] == [
        ("21-LCT/HĐNN8", ""),
        ("113/2025/QH15", "2026-07-01"),
    ]


def test_history_reads_source_typos_and_reports_unread_lines():
    text = (
        "Luật A số 53 /2024/QH15 của Quốc hội, có hiệu lực kể từ ngày ngày 01 tháng 02 năm 2025, được sửa đổi, bổ sung bởi:\n"
        "1. Luật B số 89/2025/QH15 của Quốc hội, có hiệu lực kể từ năm ngân sách 2026;\n"
        "2. Luật E số 42/2013/QH13 của Quốc hội, có hiệu lực kể tử ngày 01 tháng 7 năm 2014;\n"
        "2. Luật C số 90/2025/QH15 của Quốc hội.\n"
        "Căn cứ Luật D số 1/2020/QH14;\nĐiều 1. A\nNội dung."
    )
    assert [(h["doc_number"], h["effective_from"]) for h in amendment_history(text)] == [
        ("53/2024/QH15", "2025-02-01"),
        ("89/2025/QH15", "2026-01-01"),
        ("42/2013/QH13", "2014-07-01"),
    ]
    assert inspect(text)["issues"] == [
        "Không đọc được dòng lịch sử sửa đổi: 2. Luật C số 90/2025/QH15 của Quốc hội."
    ]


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


def test_decree_and_circular_details():
    decree = "CHÍNH PHỦ\nSố: 374/2025/NĐ-CP\nĐiều 1. A\nMột.\nĐiều 2. Hiệu lực\n"
    dated = "1. Nghị định này có hiệu lực thi hành từ ngày 01 tháng 01 năm 2026."
    assert own_details(decree + dated) == ("374/2025/NĐ-CP", "2026-01-01")
    signed = "Số: 97/2026/TT-BTC\nĐiều 1. Hiệu lực\n1. Thông tư này có hiệu lực thi hành kể từ ngày ký ban hành."
    assert own_details(signed, "2026-08-05") == ("97/2026/TT-BTC", "2026-08-05")
    assert own_details(signed) == ("97/2026/TT-BTC", None)


def test_signature_block_ends_a_decree_but_a_heading_does_not():
    text = "Điều 1. A\nBỘ TRƯỞNG, THỦ TRƯỞNG CƠ QUAN NGANG BỘ;\nHai.\nTM. CHÍNH PHỦ\nThủ tướng"
    r = inspect(text)
    assert r["chunks"][-1]["text"].endswith("Hai.")


def test_consolidated_decree_history():
    text = (
        "Nghị định số 126/2020/NĐ-CP ngày 19 tháng 10 năm 2020 của Chính phủ quy định chi tiết một số điều của "
        "Luật Quản lý thuế, có hiệu lực kể từ ngày 05 tháng 12 năm 2020, được sửa đổi, bổ sung bởi:\n"
        "Nghị định số 91/2022/NĐ-CP ngày 30 tháng 10 năm 2022 của Chính phủ, có hiệu lực kể từ ngày 30 tháng 10 "
        "năm 2022.\nĐiều 1. A\nMột."
    )
    got = [(h["doc_number"], h["effective_from"]) for h in inspect(text)["history"]]
    assert got == [("126/2020/NĐ-CP", "2020-12-05"), ("91/2022/NĐ-CP", "2022-10-30")]


def test_issue_files_follow_issue_numbers():
    names = ["2024_1001 + 1002_A.doc", "2024_997 + 998_A.doc", "2024_999 + 1000_A.doc"]
    page = "".join(f'<a href="https://g7.cdnchinhphu.vn/{n[5:9]}" title="{n}">x</a>' for n in names)
    assert [u[-4:].strip("/ ") for u, _ in read_congbao(page)["files"]] == ["997", "999", "1001"]


def test_join_issues_drops_cover_contents_and_repeated_chapter():
    first = "Chương XI\nGIẢI QUYẾT\nĐiều 1. A\nMột.\n(Xem tiếp theo Công báo số 3 + 4)"
    second = (
        "Số 3 + 4 Ngày 28 tháng 12 năm 2020\nMỤC LỤC\nTrang\nNghị định số 1/2020/NĐ-CP ngày 1\n"
        "Chương XI\nGIẢI QUYẾT\nMục 2\nHÒA GIẢI\nĐiều 2. B"
    )
    expected = "Chương XI\nGIẢI QUYẾT\nĐiều 1. A\nMột.\nMục 2\nHÒA GIẢI\nĐiều 2. B"
    assert join_issues([first, second]) == expected


def test_signature_sample_inside_an_article_is_kept():
    r = inspect("Điều 1. Ký\nGhi như sau:\nTM. ỦY BAN NHÂN DÂN\nCHỦ TỊCH\nĐiều 2. Hai\nHết.\nKT. BỘ TRƯỞNG\nA")
    assert [c["article"] for c in r["chunks"]] == ["1", "2"]
    assert "ỦY BAN" in r["chunks"][0]["text"]
    assert r["chunks"][-1]["text"].endswith("Hết.")


def test_sample_decision_in_appendix_is_not_an_article():
    r = inspect("Điều 1. Một\nHết một.\nĐiều 2. Hai\nHết.\nPHỤ LỤC II\nQUYẾT ĐỊNH\nĐiều 1: Ông, bà\nĐiều 2: Các ông")
    assert [c["article"] for c in r["chunks"]] == ["1", "2"]
    assert "Ông, bà" in r["appendix"]


def test_page_with_two_copies_keeps_the_second():
    body = "Điều 1. Một\nNội dung một.\nĐiều 2. Hai\nNội dung hai.\nĐiều 3. Ba\nNội dung ba."
    r = inspect(body.replace("một.\n", "một. ") .replace("một. Điều", "một.\nĐiều") + "\n" + body)
    assert [c["article"] for c in r["chunks"]] == ["1", "2", "3"]
    assert r["issues"] == ["Nguồn đăng toàn văn hai lần, đã giữ bản sau."]


def test_article_without_space_after_word():
    assert [c["article"] for c in inspect("Điều1. A\nMột.\nĐiều 2. B\nHai.")["chunks"]] == ["1", "2"]


def test_picture_formula_is_marked_not_dropped():
    text = html_to_text("<p>Điều 1. Lương</p><p>Tính như sau:</p><p><img src='x'></p><p>Hết.</p>")
    r = inspect(text)
    assert "[hình trong bản gốc]" in r["chunks"][0]["text"]
    assert r["issues"] == ["Có công thức hoặc hình dạng ảnh, chưa đọc được: Điều 1."]


def test_signature_in_the_same_table_row_is_cut():
    r = inspect("Điều 1. Một\nThi hành Nghị định này./. | TM. CHÍNH PHỦ THỦ TƯỚNG A")
    assert r["chunks"][0]["text"].endswith("Nghị định này./.")


def test_denominator_on_its_own_line_is_kept():
    r = inspect("Điều 1. Tính\nThuế = số thuế năm\n12\nGhi chú. Hết./.\n| KT. BỘ TRƯỞNG THỨ TRƯỞNG A\n70")
    assert r["chunks"][0]["text"] == "Điều 1. Tính\nThuế = số thuế năm | 12\nGhi chú. Hết./."


def test_note_number_glued_to_article_heading():
    assert inspect("Điều 1. Phạm vi điều chỉnh2\nMột.")["chunks"][0]["text"] == "Điều 1. Phạm vi điều chỉnh\nMột."
