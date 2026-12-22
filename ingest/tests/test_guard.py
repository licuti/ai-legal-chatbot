from ingest.guard import check_repair, strip_marks


def test_strip_marks():
    assert strip_marks("chê độ Đình") == "che do Dinh"


def test_accent_only_fix_is_accepted():
    r = check_repair("theo chê độ trách nhiệm vật chât", "theo chế độ trách nhiệm vật chất")
    assert r.verdict == "accept"
    assert len(r.edits) == 2


def test_junk_removal_is_safe():
    r = check_repair("quy định | của __ pháp luật", "quy định của pháp luật")
    assert r.verdict == "accept"


def test_changed_number_is_rejected():
    r = check_repair("thông báo trước 45 ngày", "thông báo trước 30 ngày")
    assert r.verdict == "reject"


def test_changed_letters_need_review():
    r = check_repair("người lao động", "người sử dụng")
    assert r.verdict == "needs_review"


def test_inserted_words_need_review():
    r = check_repair("quy định của luật", "quy định cụ thể của luật")
    assert r.verdict == "needs_review"


def test_dropped_heading_line_needs_review():
    r = check_repair("chống lại bên kia. TRANH CHẤP LAO ĐỘNG CÁ NHÂN", "chống lại bên kia.")
    assert r.verdict == "needs_review"
