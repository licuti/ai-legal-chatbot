"""Văn bản luật tải lên từ trang /admin: đọc file, tự kiểm tra, rồi đưa vào kho luật sau khi người duyệt.

Đơn vị sửa là một Điều. Bản nháp nằm trong law_uploads; bot chỉ đọc documents/chunks nên không thấy bản nháp.
AI rà soát nằm ở app/law_review.py. Lý do thiết kế: docs/adr/0012-tai-len-va-ra-soat-van-ban.md.
"""

from __future__ import annotations

import hashlib
import io
import re
import tempfile
import zipfile
from datetime import date, timedelta
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from ingest.guard import check_repair
from ingest.load import LoadError, load_document
from ingest.loaders import load_text
from ingest.splitter import RE_ARTICLE, normalize_text, split_text, validate_articles

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_UNZIPPED_BYTES = 200 * 1024 * 1024
MAX_ARTICLE_CHARS = 200_000
SUFFIXES = (".docx", ".pdf", ".txt", ".md", ".html", ".htm")
REVIEW_STALE = timedelta(minutes=6)  # không có tiến triển lâu hơn thế thì coi như đã bị ngắt
WHOLE = 10**9  # tách không giới hạn độ dài: mỗi Điều đúng một phần

# Cấp văn bản: số nhỏ hơn thì giá trị pháp lý cao hơn (docs/02 mục 3.2).
DOC_TYPES = {
    "bo_luat": ("Bộ luật", 2),
    "luat": ("Luật", 2),
    "nghi_quyet": ("Nghị quyết", 3),
    "nghi_dinh": ("Nghị định", 4),
    "thong_tu": ("Thông tư", 6),
}
_TYPE_BY_HEADING = {name.upper(): code for code, (name, _) in DOC_TYPES.items()}

DOC_NUMBER = re.compile(r"\b\d{1,4}/\d{4}/[A-ZĐ][A-ZĐ0-9\-]*[A-ZĐ0-9]")
_EFFECTIVE = re.compile(
    r"có hiệu lực(?: thi hành)?(?: kể)? từ ngày (\d{1,2}) tháng (\d{1,2}) năm (\d{4})", re.I
)
_OWN_REFERENCE = re.compile(
    r"((?:Điều \d+[a-zđ]?(?:\s*(?:,|và|hoặc)\s*)?)+)\s*(?:của\s+)?(?:Bộ luật|Luật|Nghị định|Thông tư|Nghị "
    "quyết) này"
)
_JUNK = re.compile(r"[|_~¬`´¢£¥§©®¤\\]|\ufffd")


# ---------------------------------------------------------------- Đọc file


def _table_count(name: str, data: bytes) -> int:
    if not name.endswith(".docx"):
        return 0
    import docx  # noqa: PLC0415 - chỉ cần khi có file Word

    return len(docx.Document(io.BytesIO(data)).tables)


def read_file(filename: str, data: bytes) -> tuple[str, int]:
    """Trả về (văn bản thuần, số bảng không đọc được). File không dùng được thì ném ValueError dễ hiểu."""
    name = filename.lower()
    suffix = Path(name).suffix
    if suffix not in SUFFIXES:
        raise ValueError("Chỉ nhận file Word (.docx), PDF có chữ, .txt, .md hoặc .html.")
    if not data:
        raise ValueError("File trống.")
    if suffix == ".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED_BYTES:
                    raise ValueError("File Word quá lớn sau khi giải nén.")
        except zipfile.BadZipFile as exc:
            raise ValueError("File Word bị hỏng hoặc không đúng định dạng .docx.") from exc
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"upload{suffix}"
        path.write_bytes(data)
        try:
            text = load_text(path)
            tables = _table_count(name, data)
        except RuntimeError as exc:
            if "lớp văn bản" in str(exc):
                raise ValueError(
                    "PDF này là bản scan, chưa có chữ để đọc. Hãy dùng bản Word hoặc PDF có "
                    "chữ, "
                    "hoặc nhận dạng chữ (OCR) trước."
                ) from exc
            raise
        except UnicodeDecodeError as exc:
            raise ValueError("File chữ phải lưu ở bảng mã UTF-8.") from exc
        except Exception as exc:  # thư viện đọc Word/PDF ném nhiều loại lỗi khác nhau với file hỏng
            raise ValueError("Không đọc được file. File có thể bị hỏng hoặc bị khóa bằng mật khẩu.") from exc
    return text.replace("\x00", ""), tables


def guess_metadata(text: str, articles: list[dict]) -> dict:
    """Điền sẵn số hiệu, tên, loại, ngày hiệu lực. Chỉ là gợi ý: người duyệt phải xác nhận."""
    head: list[str] = []
    for line in normalize_text(text)[:80]:
        if RE_ARTICLE.match(line):
            break
        head.append(line)
    out: dict = {"doc_number": "", "title": "", "doc_type": "luat", "effective_from": None}
    m = DOC_NUMBER.search(" ".join(h for h in head if re.search(r"\bsố\s*:", h, re.I)))
    if m:
        out["doc_number"] = m.group(0)
    for i, line in enumerate(head):
        code = _TYPE_BY_HEADING.get(line.rstrip(" :.").upper())
        words = []
        if code:
            for nxt in head[i + 1 :]:
                if nxt.upper() != nxt or not any(ch.isalpha() for ch in nxt):
                    break
                words.append(nxt)
        else:
            for heading, c in _TYPE_BY_HEADING.items():
                if line.upper() == line and line.startswith(heading + " "):
                    code, words = c, [line[len(heading) + 1 :]]
        if code:
            name = " ".join(words).lower()
            year = re.search(r"/(\d{4})/", out["doc_number"])
            out["doc_type"] = code
            if name:
                out["title"] = f"{DOC_TYPES[code][0]} {name[0].upper()}{name[1:]}" + (
                    f" {year.group(1)}" if year else ""
                )
            break
    ends = [a for a in articles if "hiệu lực" in a["text"].split("\n", 1)[0].lower()] or articles[-3:]
    for a in ends:
        m = _EFFECTIVE.search(a["text"])
        if m:
            try:
                out["effective_from"] = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
            except ValueError:
                pass
            break
    return out


def to_articles(text: str) -> tuple[list[dict], list[str]]:
    result = split_text(text, max_chars=WHOLE)
    return [{"path": c.path, "article": c.article, "text": c.text} for c in result.chunks], result.warnings


def to_chunks(articles: list[dict]) -> list[dict]:
    """Các đoạn để nạp vào kho, cùng cách tách với `python -m ingest`."""
    chunks: list[dict] = []
    for a in articles:
        for c in split_text(a["text"]).chunks:
            chunks.append(
                {**c.to_dict(), "path": a["path"], "article": a["article"], "ordinal": len(chunks) + 1}
            )
    return chunks


# ---------------------------------------------------------------- Tự kiểm tra


def _finding(level: str, kind: str, reason: str, article: str = "", quote: str = "") -> dict:
    return {"level": level, "kind": kind, "reason": reason, "article": article, "quote": quote}


def check_articles(articles: list[dict]) -> list[dict]:
    """Các lỗi máy tự thấy, không cần AI và không cần cơ sở dữ liệu."""
    out = [_finding("must", "structure", w) for w in validate_articles([a["article"] for a in articles])]
    if articles and articles[0]["article"] != "1":
        out.append(
            _finding(
                "must",
                "structure",
                f"Văn bản bắt đầu từ Điều {articles[0]['article']}, "
                "không phải Điều 1: có thể thiếu phần đầu.",
            )
        )
    known = {a["article"] for a in articles}
    for a in articles:
        heading, _, body = a["text"].partition("\n")
        title = heading.partition(".")[2].strip()
        if not body.strip() and len(title) < 40:
            out.append(
                _finding(
                    "must", "missing", "Điều này chỉ có tiêu đề, không có nội dung.", a["article"], heading
                )
            )
        for m in _OWN_REFERENCE.finditer(a["text"]):
            wrong = [n for n in re.findall(r"\d+[a-zđ]?", m.group(1)) if n not in known]
            if wrong:
                out.append(
                    _finding(
                        "check",
                        "reference",
                        f"Dẫn chiếu tới Điều {', '.join(wrong)}, nhưng văn bản không có Điều này.",
                        a["article"],
                        m.group(0),
                    )
                )
        junk = [w for w in a["text"].split() if _JUNK.search(w)]
        if junk:
            out.append(
                _finding(
                    "check",
                    "junk",
                    f"Có {len(junk)} chỗ chứa ký tự lạ, thường do quét chữ.",
                    a["article"],
                    junk[0][:100],
                )
            )
    return out


def check_against_store(conn: psycopg.Connection, up: dict) -> list[dict]:
    """Quan hệ với các luật đã có: luật bị thay thế mà kho vẫn đang dùng, văn bản chỉ sửa đổi luật khác."""
    out = []
    if re.search(r"sửa đổi|bổ sung", up["title"], re.I):
        out.append(
            _finding(
                "must",
                "amendment",
                "Đây có vẻ là văn bản sửa đổi luật khác. Đưa vào nguyên "
                "như vậy thì "
                "bot vẫn trả lời theo nội dung cũ của luật bị sửa. Nên dùng văn bản hợp nhất.",
            )
        )
    if not up["effective_from"]:
        return out
    active = conn.execute(
        "SELECT DISTINCT doc_number, title FROM documents WHERE doc_number <> %s "
        "AND (effective_to IS NULL OR effective_to > %s)",
        (up["doc_number"], up["effective_from"]),
    ).fetchall()
    for a in up["articles"]:
        for sentence in re.split(r"(?<=[.;])\s|\n", a["text"]):
            if "hết hiệu lực" in sentence.lower():
                for d in active:
                    if d["doc_number"] in sentence:
                        out.append(
                            _finding(
                                "must",
                                "replaced",
                                f"{d['title']} ({d['doc_number']}) có thể "
                                f"hết hiệu lực "
                                "theo văn bản này, nhưng kho luật vẫn đang dùng. Hãy đặt ngày "
                                "hết hiệu "
                                "lực cho văn bản cũ.",
                                a["article"],
                                sentence[:300],
                            )
                        )
    return out


def save_findings(conn: psycopg.Connection, upload_id, source: str, found: list[dict]) -> None:
    """Thêm kết quả mới. Mục trùng (kể cả đã bỏ qua) không hiện lại lần nữa."""
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO law_findings (upload_id, source, level, kind, article, quote, suggestion, reason) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
            [
                (
                    upload_id,
                    source,
                    f["level"],
                    f["kind"],
                    f["article"],
                    f["quote"],
                    f.get("suggestion", ""),
                    f["reason"],
                )
                for f in found
            ],
        )


def recheck(conn: psycopg.Connection, up: dict, extra: list[dict] | None = None) -> None:
    """Chạy lại phần tự kiểm tra sau mỗi thay đổi. Lỗi đã hết thì biến mất, lỗi đã bỏ qua vẫn bỏ qua."""
    conn.execute(
        "DELETE FROM law_findings WHERE upload_id = %s AND source = 'machine' AND status = 'open' "
        "AND kind <> 'file'",
        (up["id"],),
    )
    save_findings(
        conn,
        up["id"],
        "machine",
        check_articles(up["articles"]) + check_against_store(conn, up) + (extra or []),
    )


# ---------------------------------------------------------------- Bản nháp


def create_upload(conn: psycopg.Connection, filename: str, data: bytes, username: str) -> str:
    text, tables = read_file(filename, data)
    articles, warnings = to_articles(text)
    if not articles:
        raise ValueError(
            'Không tìm thấy Điều nào trong file. Mỗi Điều cần bắt đầu bằng "Điều 1." ở đầu dòng.'
        )
    digest = hashlib.sha256(data).hexdigest()
    if conn.execute("SELECT 1 FROM law_uploads WHERE file_hash = %s", (digest,)).fetchone():
        raise ValueError("File này đã được tải lên rồi.")
    meta = guess_metadata(text, articles)
    up = conn.execute(
        "INSERT INTO law_uploads (filename, file_bytes, file_hash, articles, doc_number, title, doc_type, "
        "effective_from, uploaded_by) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING *",
        (
            filename[:200],
            data,
            digest,
            Jsonb(articles),
            meta["doc_number"],
            meta["title"],
            meta["doc_type"],
            meta["effective_from"],
            username,
        ),
    ).fetchone()
    # Cảnh báo lúc tách (chữ số đọc sai, số Chương lạ) chỉ thấy được từ file gốc, nên giữ riêng.
    known = set(validate_articles([a["article"] for a in articles]))
    extra = [_finding("check", "file", w) for w in warnings if w not in known]
    if tables:
        extra.append(
            _finding(
                "check",
                "file",
                f"File Word có {tables} bảng. Nội dung trong bảng không "
                f"được đọc: "
                "hãy kiểm tra và chép tay phần cần thiết.",
            )
        )
    recheck(conn, up, extra)
    return str(up["id"])


def get_upload(conn: psycopg.Connection, upload_id, *, editing: bool = False) -> dict:
    """Bản nháp (không kèm file gốc). `editing` khóa dòng và từ chối nếu văn bản đang được bot dùng."""
    row = conn.execute(
        "SELECT id, filename, articles, doc_number, title, doc_type, effective_from, fields, source_url, "
        "source_quality, status, document_id, review_status, review_total, review_done, review_beat, "
        "uploaded_by, "
        "created_at, published_at FROM law_uploads WHERE id = %s" + (" FOR UPDATE" if editing else ""),
        (upload_id,),
    ).fetchone()
    if row is None:
        raise LookupError("Không tìm thấy văn bản.")
    if editing and row["status"] == "published":
        raise ValueError("Văn bản đang được bot dùng. Hãy gỡ xuống trước khi sửa.")
    return row


def is_running(conn: psycopg.Connection, up: dict) -> bool:
    """AI đang rà và còn tiến triển. Máy chủ khởi động lại giữa chừng thì sau vài phút coi như đã ngắt."""
    if up["review_status"] != "running":
        return False
    return conn.execute(
        "SELECT now() - %s::timestamptz < %s AS ok", (up["review_beat"], REVIEW_STALE)
    ).fetchone()["ok"]


def _save_articles(conn: psycopg.Connection, up: dict) -> None:
    conn.execute("UPDATE law_uploads SET articles = %s WHERE id = %s", (Jsonb(up["articles"]), up["id"]))
    texts: dict[str, str] = {}
    for a in up["articles"]:
        texts[a["article"]] = texts.get(a["article"], "") + "\n" + a["text"]
    # Nhận xét của AI về câu chữ không còn trong bài thì không còn ý nghĩa.
    gone = [
        f["id"]
        for f in conn.execute(
            "SELECT id, article, quote FROM law_findings WHERE upload_id = %s AND source = 'ai' AND status = "
            "'open'",
            (up["id"],),
        )
        if f["quote"] not in texts.get(f["article"], "")
    ]
    conn.execute("DELETE FROM law_findings WHERE id = ANY(%s)", (gone,))
    recheck(conn, up)


def edit_article(conn: psycopg.Connection, upload_id, position: int, article: str, text: str) -> None:
    """Thay nội dung một Điều. Viết thêm dòng "Điều N." thì thành Điều mới; để trống thì bỏ Điều đó."""
    up = get_upload(conn, upload_id, editing=True)
    items = up["articles"]
    if not 0 <= position < len(items) or items[position]["article"] != article:
        raise ValueError("Văn bản vừa thay đổi. Hãy tải lại trang rồi sửa tiếp.")
    new: list[dict] = []
    if text.strip():
        result = split_text(text, max_chars=WHOLE)
        if not result.chunks or result.preamble_lines:
            raise ValueError('Dòng đầu phải có dạng "Điều 5. Tiêu đề".')
        new = [
            {"path": c.path or items[position]["path"], "article": c.article, "text": c.text}
            for c in result.chunks
        ]
    elif len(items) == 1:
        raise ValueError("Văn bản phải còn ít nhất một Điều.")
    items[position : position + 1] = new
    _save_articles(conn, up)


def update_metadata(conn: psycopg.Connection, upload_id, meta: dict) -> None:
    up = get_upload(conn, upload_id, editing=True)
    if meta["doc_type"] not in DOC_TYPES:
        raise ValueError("Loại văn bản không hợp lệ.")
    known = {r["code"] for r in conn.execute("SELECT code FROM fields")}
    if set(meta["fields"]) - known:
        raise ValueError("Lĩnh vực không hợp lệ.")
    number = meta["doc_number"].strip().upper()
    if number and not DOC_NUMBER.fullmatch(number):
        raise ValueError("Số hiệu cần có dạng 45/2019/QH14.")
    url = meta["source_url"].strip()
    if url and not re.match(r"https?://", url):
        raise ValueError("Địa chỉ nguồn cần bắt đầu bằng https://.")
    up.update(meta, doc_number=number, title=meta["title"].strip(), source_url=url)
    conn.execute(
        "UPDATE law_uploads SET doc_number = %s, title = %s, doc_type = %s, effective_from = %s, "
        "fields = %s, source_url = %s, source_quality = %s WHERE id = %s",
        (
            number,
            up["title"],
            up["doc_type"],
            up["effective_from"],
            sorted(set(up["fields"])),
            url,
            up["source_quality"],
            up["id"],
        ),
    )
    recheck(conn, up)


# ---------------------------------------------------------------- Xử lý từng mục rà soát


def _words(quote: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w){re.escape(quote)}(?!\w)")


def suggestion_level(quote: str, suggestion: str) -> str:
    """'safe' nếu chỉ sửa dấu tiếng Việt, 'blocked' nếu đổi chữ số, còn lại 'check'."""
    return {"accept": "safe", "needs_review": "check", "reject": "blocked"}[
        check_repair(quote, suggestion).verdict
    ]


def _apply(items: list[dict], f: dict) -> bool:
    level = suggestion_level(f["quote"], f["suggestion"]) if f["suggestion"] else "blocked"
    if level == "blocked":
        raise ValueError("Mục này cần đối chiếu bản gốc và sửa tay.")
    pattern = _words(f["quote"])
    places = [a for a in items if a["article"] == f["article"] and pattern.search(a["text"])]
    total = sum(len(pattern.findall(a["text"])) for a in places)
    # Sửa dấu thì sửa mọi chỗ giống nhau trong Điều; đổi chữ thì phải chắc chắn đúng một chỗ.
    if not total or (level != "safe" and total != 1):
        return False
    for a in places:
        a["text"] = pattern.sub(lambda _: f["suggestion"], a["text"])
    return True


def accept_finding(conn: psycopg.Connection, finding_id: int) -> str:
    f = conn.execute("SELECT * FROM law_findings WHERE id = %s", (finding_id,)).fetchone()
    if f is None:
        raise LookupError("Không tìm thấy mục rà soát.")
    up = get_upload(conn, f["upload_id"], editing=True)
    f = conn.execute("SELECT * FROM law_findings WHERE id = %s", (finding_id,)).fetchone()
    if f is None or f["status"] != "open":
        raise ValueError("Mục này đã được xử lý.")
    if not _apply(up["articles"], f):
        raise ValueError("Không tìm thấy đúng một chỗ để sửa. Hãy sửa tay trong nội dung Điều.")
    conn.execute("UPDATE law_findings SET status = 'accepted' WHERE id = %s", (finding_id,))
    _save_articles(conn, up)
    return str(up["id"])


def accept_safe(conn: psycopg.Connection, upload_id) -> int:
    """Nhận mọi đề xuất chỉ sửa dấu. Trả về số mục đã sửa."""
    up = get_upload(conn, upload_id, editing=True)
    rows = conn.execute(
        "SELECT * FROM law_findings WHERE upload_id = %s AND status = 'open' AND level = "
        "'safe' "
        "ORDER BY length(quote) DESC, id",
        (upload_id,),
    ).fetchall()
    done = [f["id"] for f in rows if _apply(up["articles"], f)]
    conn.execute("UPDATE law_findings SET status = 'accepted' WHERE id = ANY(%s)", (done,))
    _save_articles(conn, up)
    return len(done)


def dismiss_finding(conn: psycopg.Connection, finding_id: int) -> tuple[str, str]:
    row = conn.execute(
        "UPDATE law_findings SET status = 'dismissed' WHERE id = %s AND status = 'open' "
        "RETURNING upload_id::text AS upload_id, article, reason",
        (finding_id,),
    ).fetchone()
    if row is None:
        raise ValueError("Mục này đã được xử lý.")
    return row["upload_id"], f"Điều {row['article']}" if row["article"] else row["reason"][:80]


# ---------------------------------------------------------------- Đưa vào sử dụng, gỡ xuống


def _label(up: dict) -> str:
    return f"{up['title']} ({up['doc_number']})"


def publish(conn: psycopg.Connection, upload_id, accept_open: bool = False) -> str:
    """Đưa bản nháp vào kho luật. Phiên bản trước của cùng số hiệu kết thúc đúng ngày bản này bắt đầu."""
    up = get_upload(conn, upload_id, editing=True)
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('law_store'))")
    missing = [
        name
        for key, name in (
            ("doc_number", "số hiệu"),
            ("title", "tên văn bản"),
            ("effective_from", "ngày hiệu lực"),
            ("fields", "lĩnh vực"),
        )
        if not up[key]
    ]
    if missing:
        raise ValueError(f"Còn thiếu {', '.join(missing)}.")
    if is_running(conn, up):
        raise ValueError("AI đang rà soát. Hãy đợi rà xong.")
    n = conn.execute(
        "SELECT count(*) FILTER (WHERE level = 'must') AS must, count(*) AS total FROM "
        "law_findings "
        "WHERE upload_id = %s AND status = 'open'",
        (upload_id,),
    ).fetchone()
    if n["must"]:
        raise ValueError(f"Còn {n['must']} mục bắt buộc xử lý.")
    if n["total"] and not accept_open:
        raise ValueError(f"Còn {n['total']} mục chưa xem. Hãy xử lý hoặc xác nhận vẫn đưa vào sử dụng.")

    start = up["effective_from"]
    others = conn.execute(
        "SELECT id, effective_from, effective_to FROM documents WHERE doc_number = %s "
        "ORDER BY effective_from FOR UPDATE",
        (up["doc_number"],),
    ).fetchall()
    if any(d["effective_from"] == start for d in others):
        raise ValueError(f"Kho luật đã có {up['doc_number']} với cùng ngày hiệu lực. Hãy gỡ bản đó trước.")
    later = [d["effective_from"] for d in others if d["effective_from"] > start]
    previous = [d for d in others if d["effective_from"] < start]
    end = later[0] if later else None
    if previous and (previous[-1]["effective_to"] is None or previous[-1]["effective_to"] > start):
        end = previous[-1]["effective_to"]
        conn.execute("UPDATE documents SET effective_to = %s WHERE id = %s", (start, previous[-1]["id"]))
    try:
        doc_id, _ = load_document(
            conn,
            to_chunks(up["articles"]),
            doc_number=up["doc_number"],
            title=up["title"],
            effective_from=start,
            effective_to=end,
            fields=up["fields"],
            doc_type=up["doc_type"],
            hierarchy_level=DOC_TYPES[up["doc_type"]][1],
            source_url=up["source_url"] or None,
            source_quality=up["source_quality"],
            force=True,
        )  # lỗi số Điều đã được người duyệt xử lý ở trên
    except LoadError as exc:
        raise ValueError(str(exc)) from exc
    conn.execute(
        "UPDATE law_uploads SET status = 'published', document_id = %s, published_at = now() WHERE id = %s",
        (doc_id, upload_id),
    )
    return _label(up)


def unpublish(conn: psycopg.Connection, upload_id) -> str:
    """Gỡ khỏi kho luật, giữ bản nháp. Phiên bản ngay trước (nếu có) được dùng tiếp."""
    up = get_upload(conn, upload_id)
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('law_store'))")
    doc = conn.execute(
        "DELETE FROM documents WHERE id = (SELECT document_id FROM law_uploads WHERE id = %s "
        "AND status = 'published' FOR UPDATE) RETURNING doc_number, effective_from, "
        "effective_to",
        (upload_id,),
    ).fetchone()
    if doc:
        conn.execute(
            "UPDATE documents SET effective_to = %s WHERE doc_number = %s AND effective_to = %s",
            (doc["effective_to"], doc["doc_number"], doc["effective_from"]),
        )
    elif up["status"] != "published":
        raise ValueError("Văn bản này chưa được đưa vào sử dụng.")
    conn.execute(
        "UPDATE law_uploads SET status = 'draft', document_id = NULL, published_at = NULL WHERE id = %s",
        (upload_id,),
    )
    return _label(up)


def delete_upload(conn: psycopg.Connection, upload_id) -> str:
    up = get_upload(conn, upload_id, editing=True)
    conn.execute("DELETE FROM law_uploads WHERE id = %s", (upload_id,))
    return up["filename"]


def set_end(conn: psycopg.Connection, document_id: int, effective_to: date | None) -> str:
    """Đặt hoặc bỏ ngày hết hiệu lực của một văn bản trong kho (ngày đầu tiên không còn áp dụng)."""
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('law_store'))")
    doc = conn.execute("SELECT * FROM documents WHERE id = %s FOR UPDATE", (document_id,)).fetchone()
    if doc is None:
        raise LookupError("Không tìm thấy văn bản.")
    if effective_to and effective_to <= doc["effective_from"]:
        raise ValueError("Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.")
    nxt = conn.execute(
        "SELECT min(effective_from) AS d FROM documents WHERE doc_number = %s AND effective_from > %s",
        (doc["doc_number"], doc["effective_from"]),
    ).fetchone()["d"]
    if nxt and (effective_to is None or effective_to > nxt):
        raise ValueError(
            f"Phiên bản sau có hiệu lực từ {nxt:%d/%m/%Y}, nên bản này phải kết thúc trước hoặc đúng ngày đó."
        )
    conn.execute("UPDATE documents SET effective_to = %s WHERE id = %s", (effective_to, document_id))
    return _label(doc)
