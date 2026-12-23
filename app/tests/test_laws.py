"""Văn bản luật trong /admin: tải lên, tự kiểm tra, AI rà soát, duyệt, đưa vào sử dụng và gỡ xuống."""

import io
import zipfile
from datetime import date

import pytest

from app import law_review, laws
from app.api import laws as api
from app.retrieval import search
from app.tests.test_owner_admin import _client, app_env, owner  # noqa: F401 - fixture dùng chung

API = api.API
LAW = """QUỐC HỘI
Luật số: 12/2030/QH17
LUẬT
THƯ VIỆN CỘNG ĐỒNG
Căn cứ Hiến pháp;
Chương I
QUY ĐỊNH CHUNG
Điều 1. Phạm vi điều chỉnh
Luật này quy định về thư viện công đồng và quyền của người đọc.
Điều 2. Thời hạn mượn sách
1. Người đọc được mượn sách tối đa 30 ngày.
2. Việc gia hạn theo Điều 3 của Luật này.
Điều 3. Hiệu lực thi hành
Luật này có hiệu lực thi hành từ ngày 01 tháng 7 năm 2030.
"""
META = {"doc_number": "12/2030/QH17", "title": "Luật Thư viện cộng đồng 2030", "doc_type": "luat",
        "effective_from": "2030-07-01", "fields": ["lao_dong"]}


def _upload(client, text=LAW, name="luat.txt"):
    return client.post(f"{API}/uploads", params={"filename": name}, content=text.encode())


def _new(client, text=LAW, **meta):
    r = _upload(client, text)
    assert r.status_code == 201, r.text
    uid = r.json()["id"]
    r = client.put(f"{API}/uploads/{uid}", json={**META, **meta})
    assert r.status_code == 200, r.text
    return uid


def _publish(client, uid, accept_open=False):
    return client.post(f"{API}/uploads/{uid}/publish", json={"accept_open": accept_open})


def _get(client, uid):
    return client.get(f"{API}/uploads/{uid}").json()


# ---------------------------------------------------------------- Đọc file và tự kiểm tra

def test_upload_fills_in_details_and_stays_out_of_answers(conn, owner):  # noqa: F811
    uid = _upload(owner).json()["id"]
    d = _get(owner, uid)
    assert (d["doc_number"], d["title"], d["doc_type"], d["effective_from"]) == (
        "12/2030/QH17", "Luật Thư viện cộng đồng 2030", "luat", "2030-07-01")
    assert [a["article"] for a in d["articles"]] == ["1", "2", "3"] and d["findings"] == []
    assert conn.execute("SELECT count(*) AS n FROM chunks").fetchone()["n"] == 0
    assert _upload(owner).status_code == 409  # cùng file
    f = owner.get(f"{API}/uploads/{uid}/file")
    assert f.content == LAW.encode() and f.headers["content-disposition"].startswith("attachment")


@pytest.mark.parametrize(("name", "data", "hint"), [
    ("a.exe", b"x", "Chỉ nhận"), ("a.txt", b"", "trống"), ("a.txt", b"khong co dieu nao", "Không tìm thấy Điều"),
    ("a.docx", b"khong phai zip", "hỏng"), ("a.pdf", b"%PDF-1.4 hong", "Không đọc được"),
    ("a.txt", "Điều 1. Á".encode("utf-16"), "UTF-8")])
def test_bad_files_are_explained(owner, name, data, hint):  # noqa: F811
    r = owner.post(f"{API}/uploads", params={"filename": name}, content=data)
    assert r.status_code == 409 and hint in r.json()["error"]["message"]


def test_size_limits(owner, monkeypatch):  # noqa: F811
    monkeypatch.setattr(laws, "MAX_FILE_BYTES", 10)
    assert _upload(owner).status_code == 413
    monkeypatch.setattr(laws, "MAX_UNZIPPED_BYTES", 10)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", "a" * 1000)
    with pytest.raises(ValueError, match="giải nén"):
        laws.read_file("a.docx", buf.getvalue())


def test_own_checks():
    arts = [{"path": [], "article": n, "text": t} for n, t in (
        ("1", "Điều 1. A\nTheo Điều 2 và Điều 9 của Luật này, và Điều 77 của Bộ luật Dân sự."),
        ("3", "Điều 3. B\nchế |độ"), ("4", "Điều 4. Cụt"))]
    got = {(f["level"], f["kind"], f["article"]) for f in laws.check_articles(arts)}
    assert got == {("must", "structure", ""), ("check", "reference", "1"), ("check", "junk", "3"),
                   ("must", "missing", "4")}
    ref = next(f for f in laws.check_articles(arts) if f["kind"] == "reference")
    assert "Điều 2, 9," in ref["reason"] and "77" not in ref["reason"]


def test_splitting_by_article_first_gives_the_same_chunks(sample_chunks):
    from app.tests.conftest import FIXTURE

    articles, _ = laws.to_articles(FIXTURE.read_text(encoding="utf-8"))
    assert laws.to_chunks(articles) == sample_chunks


# ---------------------------------------------------------------- Sửa và xử lý mục rà soát

def test_missing_article_blocks_until_fixed_by_hand(owner):  # noqa: F811
    uid = _new(owner, LAW.replace("Điều 2. Thời hạn", "Điêu thứ hai, Thời hạn"))
    d = _get(owner, uid)
    assert [f["level"] for f in d["findings"]][:1] == ["must"] and _publish(owner, uid, True).status_code == 409
    fixed = d["articles"][0]["text"].replace(" Điêu thứ hai, Thời hạn", "\nĐiều 2. Thời hạn")
    r = owner.put(f"{API}/uploads/{uid}/articles/0", json={"article": "1", "text": fixed})
    assert [a["article"] for a in r.json()["articles"]] == ["1", "2", "3"] and r.json()["findings"] == []
    assert r.json()["articles"][1]["path"] == ["Chương I - QUY ĐỊNH CHUNG"]
    stale = owner.put(f"{API}/uploads/{uid}/articles/1", json={"article": "3", "text": "Điều 3. X"})
    assert stale.status_code == 409
    bad = owner.put(f"{API}/uploads/{uid}/articles/1", json={"article": "2", "text": "không có tiêu đề"})
    assert bad.status_code == 409
    r = owner.put(f"{API}/uploads/{uid}/articles/2", json={"article": "3", "text": " "})
    assert [a["article"] for a in r.json()["articles"]] == ["1", "2"]
    assert any(f["kind"] == "reference" for f in r.json()["findings"])


def _ai(conn, uid, article, quote, suggestion):
    batch = [{"article": a["article"], "text": a["text"]} for a in laws.get_upload(conn, uid)["articles"]]
    line = f'{{"article":"{article}","kind":"typo","quote":"{quote}","suggestion":"{suggestion}","reason":"r"}}'
    found, whole = law_review.parse(line + "\nHẾT", batch)
    laws.save_findings(conn, uid, "ai", found)
    return found, whole


def test_accept_rules(conn, owner):  # noqa: F811
    uid = _new(owner)
    assert _ai(conn, uid, "1", "công đồng", "cộng đồng")[0][0]["level"] == "safe"
    assert _ai(conn, uid, "2", "tối đa", "tối thiểu")[0][0]["level"] == "check"
    assert _ai(conn, uid, "2", "30 ngày", "60 ngày")[0][0]["kind"] == "number"
    assert _ai(conn, uid, "2", "câu AI bịa ra", "x")[0] == []  # không có nguyên văn thì bỏ
    by = {f["quote"]: f for f in _get(owner, uid)["findings"]}
    assert [by[q]["can_accept"] for q in ("công đồng", "tối đa", "30 ngày")] == [True, True, False]
    assert owner.post(f"{API}/findings/{by['30 ngày']['id']}/accept").status_code == 409

    d = owner.post(f"{API}/uploads/{uid}/accept-safe").json()
    assert d["accepted"] == 1 and "cộng đồng" in d["articles"][0]["text"]
    d = owner.post(f"{API}/findings/{by['tối đa']['id']}/accept").json()
    assert "tối thiểu 30 ngày" in d["articles"][1]["text"]
    assert owner.post(f"{API}/findings/{by['tối đa']['id']}/accept").status_code == 409  # bấm hai lần
    d = owner.post(f"{API}/findings/{by['30 ngày']['id']}/dismiss").json()
    assert d["findings"] == []
    _ai(conn, uid, "2", "30 ngày", "90 ngày")
    assert _get(owner, uid)["findings"] == []  # đã bỏ qua thì không hỏi lại


def test_word_change_needs_exactly_one_place(conn, owner):  # noqa: F811
    uid = _new(owner, LAW.replace("tối đa 30 ngày.", "tối đa 30 ngày, tối đa ba cuốn."))
    _ai(conn, uid, "2", "tối đa", "tối thiểu")
    fid = _get(owner, uid)["findings"][0]["id"]
    assert owner.post(f"{API}/findings/{fid}/accept").status_code == 409


def test_open_checks_need_confirmation(conn, owner):  # noqa: F811
    uid = _new(owner)
    _ai(conn, uid, "2", "tối đa", "tối thiểu")
    assert _publish(owner, uid).status_code == 409
    assert _publish(owner, uid, True).status_code == 200


# ---------------------------------------------------------------- AI rà soát

class FakeAI:
    def __init__(self, reply):
        self.reply, self.calls = reply, 0

    def complete(self, system, user):
        self.calls += 1
        return self.reply(user)


def _run_review(client, uid, monkeypatch, reply):
    ai = FakeAI(reply)
    monkeypatch.setattr(law_review, "current_provider", lambda s: ai)
    monkeypatch.setattr(law_review, "launch", law_review.run)  # chạy ngay thay vì chạy nền
    assert client.post(f"{API}/uploads/{uid}/review").status_code == 202
    return ai, _get(client, uid)


def test_review_saves_findings_and_reports_gaps(owner, monkeypatch):  # noqa: F811
    uid = _new(owner)
    good = '{"article":"Điều 1","kind":"typo","quote":"công đồng","suggestion":"cộng đồng","reason":"sai dấu"}'
    ai, d = _run_review(owner, uid, monkeypatch, lambda u: good)  # thiếu dòng HẾT: trả lời bị cắt
    assert d["review_status"] == "partial" and len(d["findings"]) == 1 and ai.calls > 1
    _, d = _run_review(owner, uid, monkeypatch, lambda u: "không phải JSON\n[1]\n" + good + "\nHẾT")
    assert (d["review_status"], d["review_done"], len(d["findings"])) == ("done", d["review_total"], 1)


def test_review_failure_and_interruption(conn, owner, monkeypatch):  # noqa: F811
    from app.llm import LLMError

    uid = _new(owner)

    def fail(_):
        raise LLMError("hỏng")
    assert _run_review(owner, uid, monkeypatch, fail)[1]["review_status"] == "partial"
    conn.execute("UPDATE law_uploads SET review_status = 'running', review_beat = now()")
    assert owner.post(f"{API}/uploads/{uid}/review").status_code == 409
    assert _publish(owner, uid).status_code == 409
    conn.execute("UPDATE law_uploads SET review_beat = now() - interval '1 hour'")  # máy chủ khởi động lại
    assert _get(owner, uid)["review_status"] == "partial" and _publish(owner, uid).status_code == 200


def test_review_needs_a_model(owner):  # noqa: F811
    r = owner.post(f"{API}/uploads/{_new(owner)}/review")
    assert r.status_code == 409 and "mô hình AI" in r.json()["error"]["message"]


# ---------------------------------------------------------------- Đưa vào sử dụng, gỡ xuống

def _find(conn, day):
    return [(h.doc_number, h.effective_from) for h in
            search(conn, "thời hạn mượn sách thư viện", fields=["lao_dong"], as_of=day)]


def _periods(conn, number="12/2030/QH17"):
    return [(r["effective_from"].year, r["effective_to"] and r["effective_to"].year) for r in conn.execute(
        "SELECT effective_from, effective_to FROM documents WHERE doc_number = %s ORDER BY 1", (number,))]


def test_publish_is_used_at_once_and_unpublish_removes_it(conn, owner):  # noqa: F811
    uid = _new(owner)
    assert _publish(owner, uid).status_code == 200 and _publish(owner, uid).status_code == 409
    assert _find(conn, date(2031, 1, 1)) and not _find(conn, date(2030, 6, 30))
    item = owner.get(API).json()["documents"][0]
    assert (item["upload_id"], item["articles"]) == (uid, 3)
    assert owner.put(f"{API}/uploads/{uid}/articles/0", json={"article": "1", "text": ""}).status_code == 409
    assert owner.delete(f"{API}/uploads/{uid}").status_code == 409
    assert owner.post(f"{API}/uploads/{uid}/unpublish").status_code == 200
    assert not _find(conn, date(2031, 1, 1)) and owner.post(f"{API}/uploads/{uid}/unpublish").status_code == 409
    assert owner.delete(f"{API}/uploads/{uid}").status_code == 200 and owner.get(API).json()["drafts"] == []


def test_versions_never_overlap(conn, owner):  # noqa: F811
    first, last = _new(owner), _new(owner, LAW + "\n", effective_from="2036-01-01")
    middle = _new(owner, LAW + "\n\n", effective_from="2033-01-01")
    for uid in (first, last, middle):
        assert _publish(owner, uid).status_code == 200
    assert _periods(conn) == [(2030, 2033), (2033, 2036), (2036, None)]
    same = _new(owner, LAW + "\n\n\n", effective_from="2033-01-01")
    assert _publish(owner, same).status_code == 409
    owner.post(f"{API}/uploads/{middle}/unpublish")
    assert _periods(conn) == [(2030, 2036), (2036, None)]
    owner.post(f"{API}/uploads/{last}/unpublish")
    assert _periods(conn) == [(2030, None)]


def test_replaced_law_must_be_ended_first(conn, owner, sample_doc):  # noqa: F811
    text = LAW + "Luật Mẫu số 99/2099/QH15 hết hiệu lực kể từ ngày Luật này có hiệu lực.\n"
    uid = _new(owner, text)
    kinds = [(f["level"], f["kind"]) for f in _get(owner, uid)["findings"]]
    assert ("must", "replaced") in kinds and _publish(owner, uid, True).status_code == 409
    end = f"{API}/documents/{sample_doc}/end"
    assert owner.put(end, json={"effective_to": "2019-01-01"}).status_code == 409
    assert owner.put(end, json={"effective_to": "2030-07-01"}).status_code == 200
    owner.put(f"{API}/uploads/{uid}", json=META)
    assert _publish(owner, uid).status_code == 200
    assert owner.put(end, json={"effective_to": None}).status_code == 200


def test_amending_law_is_stopped_and_metadata_is_validated(owner):  # noqa: F811
    uid = _new(owner, title="Luật sửa đổi, bổ sung một số điều của Luật Thư viện")
    assert _get(owner, uid)["findings"][0]["kind"] == "amendment"
    for bad in ({"doc_number": "abc"}, {"fields": ["khong_co"]}, {"doc_type": "x"}, {"source_url": "javascript:1"}):
        assert owner.put(f"{API}/uploads/{uid}", json={**META, **bad}).status_code == 409
    owner.put(f"{API}/uploads/{uid}", json={**META, "fields": [], "effective_from": None})
    r = _publish(owner, uid)
    assert r.status_code == 409 and "ngày hiệu lực, lĩnh vực" in r.json()["error"]["message"]


def test_public_role_cannot_read_drafts():
    from pathlib import Path

    grants = (Path(__file__).resolve().parents[2] / "scripts" / "db" / "grants.sql").read_text(encoding="utf-8")
    assert "REVOKE ALL ON law_uploads, law_findings FROM legal_app" in grants


def test_actions_are_logged(owner):  # noqa: F811
    uid = _new(owner)
    _publish(owner, uid)
    assert [r["action"] for r in owner.get("/v1/admin/log").json()["log"]] == [
        "publish_law", "edit_law", "upload_law", "login"]
