from pathlib import Path

from ingest.loaders import load_text
from ingest.splitter import _to_roman, normalize_text, split_text, validate_articles

FIXTURE = Path(__file__).parent / "fixtures" / "sample_law.txt"


def _sample():
    return split_text(load_text(FIXTURE))


def test_finds_all_articles_and_ignores_preamble():
    result = _sample()
    articles = [c.article for c in result.chunks]
    assert articles == ["1", "2", "3", "3a", "4", "5", "6"]
    assert result.preamble_lines > 0
    assert result.warnings == []


def test_hierarchy_path_chapter_and_section():
    chunks = {c.article: c for c in _sample().chunks}
    assert chunks["1"].path == ["Chương I - QUY ĐỊNH CHUNG"]
    assert chunks["4"].path == ["Chương II - THÀNH LẬP CÂU LẠC BỘ", "Mục 1 - Điều kiện thành lập"]


def test_wrapped_lines_are_joined_but_clauses_kept_separate():
    text = {c.article: c.text for c in _sample().chunks}["2"]
    assert "tổ chức tự nguyện của những người có chung sở thích đọc sách." in text
    assert "\n2. Thành viên" in text
    assert "\n3. Buổi sinh hoạt" in text


def test_page_number_lines_removed():
    assert "12" not in normalize_text("Điều 1. A\nnội dung\n12\n- 13 -\ncòn lại")


def test_article_with_letter_suffix_does_not_break_sequence():
    assert validate_articles(["1", "2", "3", "3a", "4"]) == []


def test_reference_at_line_start_is_not_a_new_article():
    # Dòng "Điều 6 của Luật này." do ngắt dòng không có dấu chấm sau số => không phải tiêu đề.
    text = {c.article: c.text for c in _sample().chunks}["5"]
    assert "theo quy định tại Điều 6 của Luật này." in text
    assert [c.article for c in _sample().chunks].count("6") == 1


def test_detects_missing_and_duplicate_and_out_of_order_articles():
    warnings = validate_articles(["1", "2", "4", "4", "3"])
    joined = " ".join(warnings)
    assert "Thiếu số Điều: 3" in joined
    assert "nhiều hơn một lần" in joined
    assert "Thứ tự bất thường" in joined


def test_no_articles_returns_warning():
    result = split_text("Đây chỉ là một đoạn văn bình thường.\nKhông có điều luật nào.")
    assert result.chunks == []
    assert any("Không tìm thấy" in w for w in result.warnings)


def test_long_article_split_by_clause_keeps_heading_and_path():
    clauses = "\n".join(f"{n}. " + ("nội dung rất dài " * 20) for n in range(1, 9))
    raw = f"CHƯƠNG I\nQUY ĐỊNH\nĐiều 1. Điều dài\n{clauses}\n"
    result = split_text(raw, max_chars=600)
    assert len(result.chunks) > 1
    for chunk in result.chunks:
        assert chunk.text.startswith("Điều 1. Điều dài")
        assert chunk.path == ["Chương I - QUY ĐỊNH"]
        assert chunk.part_count == len(result.chunks)
    all_clauses = [n for c in result.chunks for n in c.clauses]
    assert all_clauses == [str(n) for n in range(1, 9)]


def test_citation_label():
    chunks = {c.article: c for c in _sample().chunks}
    assert chunks["1"].citation == "Điều 1"


def test_unicode_is_normalized_to_nfc():
    decomposed = "Điều 1. Tiêu đề\nNội dung có dấu tổ hợp: Việt Nam"  # có thể ở dạng NFD
    import unicodedata

    nfd = unicodedata.normalize("NFD", decomposed)
    result = split_text(nfd)
    assert result.chunks and result.chunks[0].article == "1"
    assert "Việt Nam" in result.chunks[0].text


def test_ocr_noise_prefix_and_digit_confusion():
    raw = (
        "Điều 20. Một\nnội dung\n"
        "Điều 2I. Hai mốt\nnội dung\n"
        "Điều 22. Hai hai\nnội dung\n"
        "- Điều 23. Hai ba\nnội dung\n"
        "„ Điều 24. Hai bốn\nnội dung\n"
    )
    result = split_text(raw)
    assert [c.article for c in result.chunks] == ["20", "21", "22", "23", "24"]
    assert any("2I" in w and "21" in w for w in result.warnings)


def test_accent_loss_in_dieu_heading():
    result = split_text("Điêu 1. Tiêu đề\nnội dung\nĐiêu 2. Tiếp\nnội dung\n")
    assert [c.article for c in result.chunks] == ["1", "2"]


def test_sequence_repair_for_extra_digit():
    raw = "".join(f"Điều {n}. T{n}\nnội dung\n" for n in (65, 66, 617, 68, 69))
    result = split_text(raw)
    assert [c.article for c in result.chunks] == ["65", "66", "67", "68", "69"]
    assert any("617" in w and "67" in w for w in result.warnings)


def test_sequence_repair_does_not_touch_real_gaps():
    result = split_text("Điều 1. A\nx\nĐiều 5. B\nx\nĐiều 6. C\nx\n")
    assert [c.article for c in result.chunks] == ["1", "5", "6"]
    assert any("Thiếu số Điều" in w for w in result.warnings)


def test_quoted_article_inside_amendment_is_not_a_heading():
    raw = (
        "Điều 107. Sửa đổi luật khác\n"
        "Sửa đổi, bổ sung Điều 3 như sau:\n"
        "“Điều 3. Giao dịch phải công chứng\n"
        "1. Nội dung được trích.”.\n"
        "Điều 108. Hiệu lực\nnội dung\n"
    )
    result = split_text(raw)
    assert [c.article for c in result.chunks] == ["107", "108"]
    assert "“Điều 3. Giao dịch phải công chứng" in result.chunks[0].text


def test_section_title_on_next_line_and_noise_in_titles():
    raw = (
        "Chương I\nQUY ĐỊNH CHUNG\n"
        "Mục 2\nGIẢI QUYẾT TRANH CHẤP\n"
        "Điều 1. A\nnội dung\n"
        "- ‹ Chương II „ : „\nPHẦN KHÁC\n"
        "Điều 2. B\nnội dung\n"
    )
    result = split_text(raw)
    chunks = {c.article: c for c in result.chunks}
    assert chunks["1"].path == ["Chương I - QUY ĐỊNH CHUNG", "Mục 2 - GIẢI QUYẾT TRANH CHẤP"]
    assert chunks["2"].path == ["Chương II - PHẦN KHÁC"]


def test_comma_after_article_number_is_ocr_period():
    result = split_text("Điều 28. A\nx\nĐiều 29, Chuyển người lao động\nx\nĐiều 30. C\nx\n")
    assert [c.article for c in result.chunks] == ["28", "29", "30"]


def test_cross_reference_with_comma_is_not_a_heading():
    raw = "Điều 28. A\nthực hiện theo\nĐiều 29, khoản 2 của Luật này.\nĐiều 29. B\nx\n"
    result = split_text(raw)
    assert [c.article for c in result.chunks] == ["28", "29"]


def test_footnote_star_article_is_not_a_heading():
    raw = "Điều 43. A\nx\n*Điều 44. Hiệu lực thi hành của luật khác\nĐiều 44. B\nx\n"
    result = split_text(raw)
    assert [c.article for c in result.chunks] == ["43", "44"]


def test_chapter_numerals_with_ocr_errors():
    names = ["I", "II", "III", "IV", "V", "VỊ", "VH", "VHI", "IX", "X", "XI", "XI"]
    raw = "".join(f"Chương {n}\nTIÊU ĐỀ {k}\nĐiều {k}. a\nx\n" for k, n in enumerate(names, 1))
    chunks = {c.article: c.path[0] for c in split_text(raw).chunks}
    assert chunks["6"].startswith("Chương VI - ")
    assert chunks["7"].startswith("Chương VII - ")
    assert chunks["8"].startswith("Chương VIII - ")
    assert chunks["11"].startswith("Chương XI - ")
    assert chunks["12"].startswith("Chương XII - ")  # XI lặp lại -> sửa theo thứ tự


def test_chapter_gap_is_kept_but_warned():
    raw = "Chương I\nA\nĐiều 1. a\nx\nChương IV\nB\nĐiều 2. b\nx\n"
    result = split_text(raw)
    assert result.chunks[1].path[0].startswith("Chương IV")
    assert any("nhảy" in w for w in result.warnings)


def test_comma_followed_by_lowercase_vietnamese_is_reference():
    raw = "Điều 106. A\nx\nthực hiện theo\nĐiều 107, điểm a khoản 2 Điều 112 của Luật này\nĐiều 107. B\nx\n"
    assert [c.article for c in split_text(raw).chunks] == ["106", "107"]


def test_heading_over_several_lines_stays_out_of_previous_article():
    r = split_text(
        "Phần thứ nhất\nQUY ĐỊNH CHUNG\nChương I\nMỞ ĐẦU\nĐiều 1. A\nMột.\n"
        "Phần thứ hai\nXỬ PHẠT\nChương I\nHÌNH THỨC XỬ PHẠT\nVÀ\nKHẮC PHỤC HẬU QUẢ\nĐiều 2. B\nHai."
    )
    assert [c.text for c in r.chunks] == ["Điều 1. A\nMột.", "Điều 2. B\nHai."]
    assert r.chunks[1].path == ["Phần thứ hai - XỬ PHẠT", "Chương I - HÌNH THỨC XỬ PHẠT VÀ KHẮC PHỤC HẬU QUẢ"]
    assert r.warnings == []


def test_chapter_forty_is_not_an_ocr_error():
    text = "\n".join(f"Chương {_to_roman(n)}\nTIÊU ĐỀ\nĐiều {n}. A\nNội dung." for n in range(1, 43))
    r = split_text(text)
    assert r.warnings == []
    assert r.chunks[-1].path == ["Chương XLII - TIÊU ĐỀ"]


def test_subsection_and_eth_letter():
    r = split_text(
        "Mục 1\nQUYỀN KHÁC\nĐiều 1. A\nMột.\nTiểu mục 1\nCHIẾM HỮU\n\u00d0iều 2. B\nHai.\nMục 2\nBỀ MẶT\nĐiều 3. C\nBa."
    )
    assert [c.text for c in r.chunks] == ["Điều 1. A\nMột.", "Điều 2. B\nHai.", "Điều 3. C\nBa."]
    assert r.chunks[1].path == ["Mục 1 - QUYỀN KHÁC", "Tiểu mục 1 - CHIẾM HỮU"]
    assert r.chunks[2].path == ["Mục 2 - BỀ MẶT"]


def test_table_rows_stay_on_their_own_lines():
    text = "Điều 9. Biểu thuế\nBiểu thuế như sau:\nBậc | Thuế suất\n1 | 5\n2 | 10\nPhần còn lại\ntheo quy định."
    assert split_text(text).chunks[0].text == (
        "Điều 9. Biểu thuế\nBiểu thuế như sau:\nBậc | Thuế suất\n1 | 5\n2 | 10\nPhần còn lại theo quy định."
    )
