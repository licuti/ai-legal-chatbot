"""Tải văn bản luật từ nguồn chính thức, tách theo Điều và tự kiểm tra.

    python -m ingest.official ingest/catalog/thu-nghiem.json

Nguồn:
- congbao.chinhphu.vn (Công báo điện tử): file Word của văn bản gốc và văn bản hợp nhất.
- vbpl.vn (CSDL quốc gia về pháp luật): toàn văn nằm trong trang /van-ban/chi-tiet/.

Chỉ ghi file vào data/ (không đụng cơ sở dữ liệu). File gốc giữ nguyên trong data/raw/official để đối chiếu;
chạy lại thì dùng file đã có, trừ khi thêm --refresh. Tuân thủ robots.txt và nghỉ giữa các lượt tải.
"""

from __future__ import annotations

import argparse
import bisect
import hashlib
import html
import json
import re
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import zipfile
from collections import Counter
from datetime import UTC, date, datetime
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree

from ingest.splitter import RE_ARTICLE, normalize_text, split_text

USER_AGENT = "ai-legal-chatbot-ingest/1.0"
HOSTS = {"congbao.chinhphu.vn", "vbpl.vn"}
FILE_HOST = re.compile(r"^[a-z0-9]+\.cdnchinhphu\.vn$")  # nơi Công báo để file Word
DELAY_SECONDS = 2.0
MAX_BYTES = 80 * 1024 * 1024
MAX_UNZIPPED = 200 * 1024 * 1024


class FetchError(Exception):
    """Không tải hoặc không đọc được văn bản từ nguồn."""


# ---------------------------------------------------------------- Tải về


PICTURE = "[hình trong bản gốc]"  # công thức dạng ảnh: để dấu lại, không bỏ im lặng


def check_url(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    host = parts.hostname or ""
    if parts.scheme != "https" or not (host in HOSTS or FILE_HOST.match(host)):
        raise FetchError(f"Không phải nguồn chính thức: {url}")
    return url


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, check_url(newurl))


class Fetcher:
    """Tải tuần tự, có nghỉ giữa các lượt. Gặp từ chối thì dừng, không tìm cách vượt qua."""

    def __init__(self, delay: float = DELAY_SECONDS) -> None:
        self.delay = delay
        self._last = 0.0
        self._robots: dict[str, urllib.robotparser.RobotFileParser] = {}
        self._opener = urllib.request.build_opener(_SafeRedirect())

    def _open(self, url: str) -> bytes:
        time.sleep(max(0.0, self._last + self.delay - time.monotonic()))
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with self._opener.open(request, timeout=60) as response:
                data = response.read(MAX_BYTES + 1)
        except urllib.error.HTTPError as exc:
            raise FetchError(f"Máy chủ trả về lỗi {exc.code}: {url[:120]}") from exc
        except OSError as exc:
            raise FetchError(f"Không kết nối được ({exc}): {url[:120]}") from exc
        finally:
            self._last = time.monotonic()
        if len(data) > MAX_BYTES:
            raise FetchError(f"File quá lớn: {url[:120]}")
        return data

    def _allowed(self, url: str) -> bool:
        host = urllib.parse.urlsplit(url).hostname or ""
        if host not in HOSTS:  # link tải do chính trang Công báo đưa ra cho người đọc
            return True
        if host not in self._robots:
            rules = urllib.robotparser.RobotFileParser()
            rules.parse(self._open(f"https://{host}/robots.txt").decode("utf-8-sig", "replace").splitlines())
            # Quy tắc dài nhất thắng (RFC 9309); Python trước đây lấy quy tắc khớp đầu tiên trong file.
            for entry in [*rules.entries, *([rules.default_entry] if rules.default_entry else [])]:
                entry.rulelines.sort(key=lambda r: (len(r.path), r.allowance), reverse=True)
            self._robots[host] = rules
        return self._robots[host].can_fetch(USER_AGENT, url)

    def get(self, url: str) -> bytes:
        check_url(url)
        if not self._allowed(url):
            raise FetchError(f"robots.txt không cho phép: {url}")
        return self._open(url)


# ---------------------------------------------------------------- Đọc nội dung

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _typed_note_marks(node: ElementTree.Element) -> set[ElementTree.Element]:
    """Số chú thích gõ tay, đứng ngay trước dấu chú thích của Word. Chỉ số trên khác (m²) thì giữ."""
    runs = list(node.iter(f"{_W}r"))
    marks: set[ElementTree.Element] = set()
    for run, following in zip(runs, runs[1:], strict=False):
        align = run.find(f"{_W}rPr/{_W}vertAlign")
        if align is None or align.get(f"{_W}val") != "superscript":
            continue
        if following.find(f"{_W}footnoteReference") is not None:
            texts = list(run.iter(f"{_W}t"))
            if "".join(t.text or "" for t in texts).strip().isdigit():
                marks.update(texts)
    return marks


_PICTURES = {
    "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}inline",
    f"{_W}object",
    "{http://schemas.openxmlformats.org/officeDocument/2006/math}oMath",
}


def _paragraph_text(node: ElementTree.Element) -> str:
    out: list[str] = []
    marks = _typed_note_marks(node)
    capitals: set[ElementTree.Element] = set()  # chữ hoa do định dạng: tên Chương gõ "điỀu tra cơ bẢn"
    for run in node.iter(f"{_W}r"):
        caps = run.find(f"{_W}rPr/{_W}caps")
        if caps is not None and caps.get(f"{_W}val", "1") not in ("0", "false", "off"):
            capitals.update(run.iter(f"{_W}t"))
    for el in node.iter():
        if el in marks:
            continue
        if el.tag == f"{_W}t":
            out.append((el.text or "").upper() if el in capitals else el.text or "")
        elif el.tag == f"{_W}tab":
            out.append(" ")
        elif el.tag in (f"{_W}br", f"{_W}cr"):
            out.append("\n")
        elif el.tag == f"{_W}noBreakHyphen":
            out.append("-")
        elif el.tag in _PICTURES:
            out.append(f" {PICTURE} ")
    return "".join(out)


def _roman(n: int) -> str:
    out = ""
    for value, sign in zip(
        (1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1),
        ("M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"),
        strict=True,
    ):
        out += sign * (n // value)
        n %= value
    return out


def _format_number(n: int, kind: str) -> str:
    if kind in ("lowerLetter", "upperLetter"):
        letter = chr(ord("a") + (n - 1) % 26) * ((n - 1) // 26 + 1)
        return letter if kind == "lowerLetter" else letter.upper()
    if kind in ("lowerRoman", "upperRoman"):
        return _roman(n) if kind == "upperRoman" else _roman(n).lower()
    return "" if kind == "none" else str(n)


class _Numbering:
    """Số thứ tự do Word tự đánh ("1.", "a)", "Điều 5."): không nằm trong chữ của đoạn, phải tính lại."""

    def __init__(self, numbering: bytes | None, styles: bytes | None):
        self._levels: dict[str, dict[int, tuple[int, str, str]]] = {}
        self._nums: dict[str, tuple[str, dict[int, int]]] = {}
        self._styles: dict[str, tuple[str | None, str | None, str | None]] = {}
        self._counts: dict[str, dict[int, int]] = {}
        self._started: set[tuple[str, int]] = set()
        if numbering:
            root = ElementTree.fromstring(numbering)
            for a in root.findall(f"{_W}abstractNum"):
                self._levels[a.get(f"{_W}abstractNumId", "")] = self._read_levels(a)
            for num in root.findall(f"{_W}num"):
                number, source = num.get(f"{_W}numId", ""), self._value(num, "abstractNumId") or ""
                restarts = {}
                for o in num.findall(f"{_W}lvlOverride"):
                    level = int(o.get(f"{_W}ilvl", "0"))
                    if (start := self._value(o, "startOverride")) is not None:
                        restarts[level] = int(start)
                    if o.find(f"{_W}lvl") is not None:  # danh sách riêng, tách khỏi danh sách gốc
                        own = f"{source}/{number}"
                        self._levels[own] = {**self._levels.get(source, {}), **self._read_levels(o)}
                        source = own
                self._nums[number] = (source, restarts)
        if styles:
            for style in ElementTree.fromstring(styles).findall(f"{_W}style"):
                ref = style.find(f"{_W}pPr/{_W}numPr")
                self._styles[style.get(f"{_W}styleId", "")] = (
                    self._value(style, "basedOn"),
                    None if ref is None else self._value(ref, "numId"),
                    None if ref is None else self._value(ref, "ilvl"),
                )

    @staticmethod
    def _value(node: ElementTree.Element, tag: str) -> str | None:
        child = node.find(f"{_W}{tag}")
        return None if child is None else child.get(f"{_W}val")

    def _read_levels(self, node: ElementTree.Element) -> dict[int, tuple[int, str, str]]:
        return {
            int(x.get(f"{_W}ilvl", "0")): (
                int(self._value(x, "start") or 0),
                self._value(x, "numFmt") or "decimal",
                self._value(x, "lvlText") or "",
            )
            for x in node.findall(f"{_W}lvl")
        }

    def _reference(self, paragraph: ElementTree.Element) -> tuple[str | None, int]:
        number = level = None
        ref = paragraph.find(f"{_W}pPr/{_W}numPr")
        if ref is not None:
            number, level = self._value(ref, "numId"), self._value(ref, "ilvl")
        style, seen = paragraph.find(f"{_W}pPr/{_W}pStyle"), 0
        name = None if style is None else style.get(f"{_W}val")
        while number is None and name in self._styles and seen < 20:
            name, number, style_level = self._styles[name]
            level, seen = level or style_level, seen + 1
        return number, int(level or 0)

    def label(self, paragraph: ElementTree.Element) -> str:
        return self.advance(*self._reference(paragraph))

    def advance(self, number: str | None, level: int) -> str:
        source, restarts = self._nums.get(number or "", ("", {}))
        levels = self._levels.get(source, {})
        if level not in levels:
            return ""
        counts = self._counts.setdefault(source, {})
        if level in restarts and (number, level) not in self._started:
            counts[level] = restarts[level]
        else:
            counts[level] = counts[level] + 1 if level in counts else levels[level][0]
        self._started.add((number or "", level))
        for deeper in [x for x in counts if x > level]:
            del counts[deeper]
        start, kind, text = levels[level]
        if kind == "bullet":
            return "-"

        def part(m: re.Match[str]) -> str:
            at = int(m[1]) - 1
            first, form, _ = levels.get(at, (1, "decimal", ""))
            return _format_number(counts.get(at, first), form)

        return re.sub(r"%(\d)", part, text).strip()


def _block_lines(
    parent: ElementTree.Element, numbering: _Numbering | None = None, in_cell: bool = False
) -> list[str]:
    """Đoạn văn và bảng theo đúng thứ tự; mỗi hàng của bảng thành một dòng, các ô cách nhau bằng " | ".

    Ô chỉ có số tự động (cột STT) vẫn ghi số; đoạn trống ngoài bảng thì không.
    """
    lines: list[str] = []
    for el in parent:
        if el.tag == f"{_W}p":
            text, label = _paragraph_text(el), numbering.label(el) if numbering else ""
            lines.append(f"{label} {text}" if label and (in_cell or text.strip()) else text)
        elif el.tag == f"{_W}tbl":
            for row in el.iter(f"{_W}tr"):
                cells = [
                    " ".join(" ".join(_block_lines(c, numbering, True)).split())
                    for c in row.findall(f"{_W}tc")
                ]
                lines.append(" | ".join(c for c in cells if c))
        elif el.tag in (f"{_W}sdt", f"{_W}sdtContent"):
            lines.extend(_block_lines(el, numbering, in_cell))
    return lines


def read_docx(path: Path) -> tuple[str, str]:
    """Trả về (nội dung chính, chú thích cuối trang)."""
    try:
        with zipfile.ZipFile(path) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED:
                raise FetchError("File Word quá lớn sau khi giải nén.")
            body = ElementTree.fromstring(z.read("word/document.xml")).find(f"{_W}body")
            extra = {n: z.read(n) for n in ("word/numbering.xml", "word/styles.xml") if n in z.namelist()}
            numbering = _Numbering(extra.get("word/numbering.xml"), extra.get("word/styles.xml"))
            notes = [
                _paragraph_text(p)
                for name in ("word/footnotes.xml", "word/endnotes.xml")
                if name in z.namelist()
                for p in ElementTree.fromstring(z.read(name)).iter(f"{_W}p")
            ]
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError) as exc:
        raise FetchError(f"File Word không đọc được: {path.name}") from exc
    if body is None:
        raise FetchError(f"File Word trống: {path.name}")
    return "\n".join(_block_lines(body, numbering)), "\n".join(n for n in notes if n.strip())


def _ole_streams(data: bytes) -> dict[str, bytes]:
    """Các luồng dữ liệu trong file OLE (vỏ của file Word đời cũ .doc)."""
    size, mini_size = 1 << struct.unpack_from("<H", data, 30)[0], 1 << struct.unpack_from("<H", data, 32)[0]
    dir_start, _, cutoff, mini_start, _, difat, _ = struct.unpack_from("<7I", data, 48)
    per = size // 4

    def sector(n: int) -> bytes:
        return data[(n + 1) * size : (n + 2) * size]

    def chain(start: int, table: list[int], read, limit: int) -> bytes:
        out, seen = [], 0
        while start < 0xFFFFFFFA:
            if start >= len(table) or seen > limit:
                raise ValueError("chuỗi khối hỏng")
            out.append(read(start))
            start, seen = table[start], seen + 1
        return b"".join(out)

    fat_sectors, seen = list(struct.unpack_from("<109I", data, 76)), 0
    while difat < 0xFFFFFFFA and seen < 1000:
        block = struct.unpack(f"<{per}I", sector(difat))
        fat_sectors += block[:-1]
        difat, seen = block[-1], seen + 1
    fat = [x for n in fat_sectors if n < 0xFFFFFFFA for x in struct.unpack(f"<{per}I", sector(n))]
    directory = chain(dir_start, fat, sector, len(fat))
    raw_mini = chain(mini_start, fat, sector, len(fat))
    mini_fat = list(struct.unpack(f"<{len(raw_mini) // 4}I", raw_mini))
    entries = []
    for at in range(0, len(directory), 128):
        n, kind = struct.unpack_from("<HB", directory, at + 64)
        start, length = struct.unpack_from("<II", directory, at + 116)
        if kind:
            entries.append((directory[at : at + max(n - 2, 0)].decode("utf-16-le"), kind, start, length))
    root = next(chain(s, fat, sector, len(fat)) for _, k, s, _ in entries if k == 5)
    out = {}
    for name, kind, start, length in entries:
        if kind != 2 or name not in ("WordDocument", "0Table", "1Table"):  # bỏ ảnh nhúng, có khi hàng chục MB
            continue
        if length < cutoff:
            body = chain(start, mini_fat, lambda n: root[n * mini_size : (n + 1) * mini_size], len(mini_fat))
        else:
            body = chain(start, fat, sector, len(fat))
        out[name] = body[:length]
    return out


def _sprms(data: bytes) -> dict[int, bytes]:
    """Các thuộc tính định dạng của một đoạn trong file .doc: mã -> giá trị."""
    out, pos = {}, 0
    while pos + 2 <= len(data):
        op = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        if op >> 13 == 6:
            size = 1 + (struct.unpack_from("<H", data, pos)[0] if op == 0xD608 else data[pos])
        else:
            size = (1, 1, 2, 4, 2, 2, 0, 3)[op >> 13]
        out[op] = data[pos : pos + size]
        pos += size
    return out


class _DocLists:
    """Số thứ tự tự động trong file .doc, theo đặc tả MS-DOC (PlfLst, PlfLfo, PlcBtePapx, STSH)."""

    _KINDS = {0: "decimal", 1: "upperRoman", 2: "lowerRoman", 3: "upperLetter", 4: "lowerLetter",
              23: "bullet", 255: "none"}  # fmt: skip

    def __init__(self, word: bytes, table: bytes):
        self._numbering = _Numbering(None, None)
        self._paragraphs: list[tuple[int, int, int, bytes]] = []
        self._style_refs: dict[int, tuple[int, dict[int, bytes]]] = {}

        def part(index: int) -> tuple[int, int]:
            return struct.unpack_from("<II", word, 0x9A + 8 * index)

        lists, lists_size = part(73)
        overrides, overrides_size = part(74)
        self.used = bool(lists_size and overrides_size)
        if not self.used:
            return
        ids = self._read_lists(table, lists, lists_size)
        self._read_overrides(table, overrides, ids)
        self._read_styles(table[part(1)[0] : sum(part(1))])
        at, size = part(13)
        count = (size - 4) // 8
        for page in struct.unpack_from(f"<{count}I", table, at + 4 * (count + 1)):
            self._read_page(word[(page & 0x3FFFFF) * 512 :][:512])
        self._paragraphs.sort(key=lambda x: x[0])
        self._starts = [x[0] for x in self._paragraphs]

    def _read_level(self, table: bytes, at: int) -> tuple[tuple[int, str, str], int]:
        start, kind = struct.unpack_from("<iB", table, at)
        at_text = at + 28 + table[at + 24] + table[at + 25]
        length = struct.unpack_from("<H", table, at_text)[0]
        end = at_text + 2 + 2 * length
        raw = table[at_text + 2 : end].decode("utf-16-le", "replace")
        text = "".join(f"%{ord(c) + 1}" if ord(c) < 9 else c for c in raw)
        return (start, self._KINDS.get(kind, "decimal"), text), end

    def _read_lists(self, table: bytes, at: int, size: int) -> list[int]:
        ids, count = [], struct.unpack_from("<H", table, at)[0]
        level_at = at + size
        for i in range(count):
            entry = at + 2 + 28 * i
            ids.append(struct.unpack_from("<i", table, entry)[0])
            levels = {}
            for n in range(1 if table[entry + 26] & 1 else 9):
                levels[n], level_at = self._read_level(table, level_at)
            self._numbering._levels[str(ids[-1])] = levels
        return ids

    def _read_overrides(self, table: bytes, at: int, ids: list[int]) -> None:
        count = struct.unpack_from("<I", table, at)[0]
        data = at + 4 + 16 * count
        for i in range(count):
            entry = at + 4 + 16 * i
            source, restarts = str(struct.unpack_from("<i", table, entry)[0]), {}
            data += 4
            for _ in range(table[entry + 12]):
                start, flags = struct.unpack_from("<iI", table, data)
                data, level = data + 8, flags & 0xF
                if flags & 0x20:
                    own = f"{source}/{i + 1}"
                    levels = self._numbering._levels
                    levels.setdefault(own, dict(levels.get(source, {})))
                    levels[own][level], data = self._read_level(table, data)
                    source = own
                elif flags & 0x10:
                    restarts[level] = start
            self._numbering._nums[str(i + 1)] = (source, restarts)

    def _read_styles(self, data: bytes) -> None:
        header, count, base_size = struct.unpack_from("<3H", data, 0)
        pos = 2 + header
        for n in range(count):
            size = struct.unpack_from("<H", data, pos)[0]
            style, pos = data[pos + 2 : pos + 2 + size], pos + 2 + size
            if not size or struct.unpack_from("<H", style, 2)[0] & 0xF != 1:
                continue
            at = base_size + 2 + 2 * (struct.unpack_from("<H", style, base_size)[0] + 1)
            at += at % 2
            length = struct.unpack_from("<H", style, at)[0]
            parent = struct.unpack_from("<H", style, 2)[0] >> 4
            self._style_refs[n] = (parent, _sprms(style[at + 4 : at + 2 + length]))

    def _read_page(self, page: bytes) -> None:
        count = page[511]
        bounds = struct.unpack_from(f"<{count + 1}I", page, 0)
        for i in range(count):
            at, style, props = 2 * page[4 * (count + 1) + 13 * i], 0, b""
            if at:
                size = 2 * page[at] - 1 if page[at] else 2 * page[at + 1]
                at += 1 if page[at] else 2
                style, props = struct.unpack_from("<H", page, at)[0], page[at + 2 : at + size]
            self._paragraphs.append((bounds[i], bounds[i + 1], style, props))

    def label(self, position: int) -> str:
        """Số thứ tự của đoạn có dấu kết thúc nằm ở vị trí này trong file."""
        i = bisect.bisect_right(self._starts, position) - 1
        if i < 0 or position >= self._paragraphs[i][1]:
            return ""
        _, _, style, raw = self._paragraphs[i]
        props, seen = _sprms(raw), 0
        if 0x2417 in props:  # dấu hết hàng của bảng
            return ""
        number, level = props.get(0x460B), props.get(0x260A)
        while number is None and style in self._style_refs and seen < 20:
            style, props = self._style_refs[style]
            number, level, seen = props.get(0x460B), level or props.get(0x260A), seen + 1
        if number is None:
            return ""
        return self._numbering.advance(str(struct.unpack("<H", number)[0]), level[0] if level else 0)


def read_doc(path: Path) -> str:
    """Nội dung chính của file Word đời cũ (.doc); chú thích cuối trang nằm riêng nên không lẫn vào."""
    try:
        streams = _ole_streams(path.read_bytes())
        word = streams["WordDocument"]
        magic, flags = struct.unpack_from("<H8xH", word, 0)
        if magic != 0xA5EC or flags & 0x0100:
            raise FetchError(f"File Word đời cũ không đọc được (sai loại hoặc có mật khẩu): {path.name}")
        table = streams["1Table" if flags & 0x0200 else "0Table"]
        main_length = struct.unpack_from("<I", word, 0x4C)[0]
        at, length = struct.unpack_from("<II", word, 0x1A2)
        clx = table[at : at + length]
        pos = 0
        while clx[pos] == 1:
            pos += 3 + struct.unpack_from("<H", clx, pos + 1)[0]
        count = (struct.unpack_from("<I", clx, pos + 1)[0] - 4) // 12
        cps = struct.unpack_from(f"<{count + 1}I", clx, pos + 5)
        chars, places, lists = [], [], _DocLists(word, table)
        for i in range(count):
            n = cps[i + 1] - cps[i]
            fc = struct.unpack_from("<I", clx, pos + 5 + 4 * (count + 1) + 8 * i + 2)[0]
            if fc & 0x40000000:
                fc, width = (fc & 0x3FFFFFFF) // 2, 1
                chars.append(word[fc : fc + n].decode("cp1252", "replace"))
            else:
                width = 2
                chars.append(word[fc : fc + 2 * n].decode("utf-16-le", "replace"))
            places.append((cps[i], fc, width))
        text = "".join(chars)[:main_length]
        if lists.used:
            text = _add_doc_numbers(text, places, lists)
    except (KeyError, IndexError, StopIteration, ValueError, struct.error) as exc:
        raise FetchError(f"File Word đời cũ không đọc được: {path.name}") from exc
    text = re.sub(r"\x13[^\x13\x14\x15]*(?:\x14|(?=\x15))", "", text)  # mã trường, giữ kết quả hiển thị
    text = re.sub(r"\x07\x07", "\n", text).replace("\x07", " | ")  # hết hàng, hết ô của bảng
    text = re.sub(r"[\r\x0b\x0c]", "\n", text).replace("\x1e", "-")
    text = text.replace("\x01", f" {PICTURE} ")  # \x08 là hình vẽ rời, thường là nét kẻ dưới tiêu đề
    return re.sub(r"[\x00-\x08\x0e-\x1f]", "", text)


def _add_doc_numbers(text: str, places: list[tuple[int, int, int]], lists: _DocLists) -> str:
    out, begin = [], 0
    starts = [x[0] for x in places]
    for m in re.finditer(r"[\r\x07]", text):
        first, fc, width = places[bisect.bisect_right(starts, m.start()) - 1]
        label, content = lists.label(fc + (m.start() - first) * width), text[begin : m.end()]
        shown = label and (m[0] == "\x07" or content.strip("\r "))
        out.append(f"{label} {content}" if shown else content)
        begin = m.end()
    return "".join(out) + text[begin:]


def read_word(path: Path) -> str:
    """Nội dung chính của file Word; nhận loại theo nội dung vì nguồn có lúc đặt sai đuôi file."""
    with path.open("rb") as fh:
        is_docx = fh.read(2) == b"PK"
    return read_docx(path)[0] if is_docx else read_doc(path)


class _Blocks(HTMLParser):
    _BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self) -> None:
        super().__init__()
        self.lines: list[str] = [""]
        self._cells: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag == "img":
            self.handle_data(f" {PICTURE} ")
        elif tag == "tr" and self._cells is None:
            self._cells = []
        elif tag in ("td", "th") and self._cells is not None:
            self._cells.append("")
        elif tag in self._BLOCK:
            self._break()

    def handle_endtag(self, tag: str) -> None:
        if tag == "tr" and self._cells is not None:
            cells = [" ".join(c.split()) for c in self._cells]
            self._cells = None
            self.lines += [" | ".join(c for c in cells if c), ""]
        elif tag in self._BLOCK:
            self._break()

    def _break(self) -> None:
        if self._cells:
            self._cells[-1] += " "
        elif self._cells is None:
            self.lines.append("")

    def handle_data(self, data: str) -> None:
        if self._cells:
            self._cells[-1] += data
        elif self._cells is None:
            # Xuống dòng trong mã HTML chỉ là khoảng trắng, không phải ngắt đoạn.
            self.lines[-1] += re.sub(r"\s+", " ", data)


def html_to_text(source: str) -> str:
    parser = _Blocks()
    parser.feed(source)
    return "\n".join(line.strip() for line in parser.lines if line.strip())


def read_vbpl(page: str) -> tuple[dict, str]:
    """Lấy thông tin văn bản và toàn văn từ mã trang vbpl.vn (dữ liệu trang gắn sẵn trong thẻ script)."""
    stream = ""
    for raw in re.findall(r"<script[^>]*>self\.__next_f\.push\((.*?)\)</script>", page, re.S):
        try:
            item = json.loads(raw)
        except ValueError:
            continue
        if len(item) > 1 and isinstance(item[1], str):
            stream += item[1]
    at = stream.find('"initialDoc":')
    if at < 0:
        raise FetchError("Trang vbpl.vn không có dữ liệu văn bản (có thể trang đã đổi cách trình bày).")
    doc, _ = json.JSONDecoder().raw_decode(stream, at + len('"initialDoc":'))
    content = (doc.get("documentContent") or {}).get("content") or ""
    if re.fullmatch(r"\$[0-9a-f]+", content):
        # "$26" trỏ tới khối `26:T<độ dài hex, tính theo byte>,<nội dung>`.
        data = stream.encode("utf-8")
        m = re.search(rb"(?<![0-9a-f])" + content[1:].encode() + rb":T([0-9a-f]+),", data)
        if not m:
            raise FetchError("Trang vbpl.vn thiếu phần nội dung.")
        content = data[m.end() : m.end() + int(m.group(1), 16)].decode("utf-8", "replace")
    if not content:
        raise FetchError("Văn bản trên vbpl.vn chưa có nội dung chữ.")
    return doc, html_to_text(content)


def read_congbao(page: str) -> dict:
    """Tên, ngày ban hành, ngày hiệu lực và link file Word trên một trang văn bản của Công báo.

    Văn bản dài được đăng qua nhiều số Công báo, mỗi số một file; các file nối theo số Công báo
    ghi trong tên file ("2024_999 + 1000_..."), vì trang có khi xếp số 1001 trước số 997.
    """
    links: dict[str, str] = {}
    for href, name in re.findall(r'<a\s[^>]*href="([^"]+)"[^>]*\stitle="([^"]+\.docx?)"', page):
        links.setdefault(html.unescape(href), html.unescape(name))
    if not links:
        raise FetchError("Trang Công báo không có file Word.")
    if len({n.rsplit("_", 1)[-1] for n in links.values()}) > 1:
        raise FetchError("Trang Công báo có nhiều file Word khác nhau, cần chọn tay.")
    links = dict(sorted(links.items(), key=lambda x: [int(n) for n in re.findall(r"\d+", x[1])[:2]]))
    heading = re.search(r'<h1[^>]*class="title"[^>]*>(.*?)</h1>', page, re.S)
    issued = re.search(r"Ban hành:\s*(\d{2}/\d{2}/\d{4})", page)
    effective = re.search(r"Hiệu lực:\s*(?:</?span>\s*)*(\d{2}/\d{2}/\d{4})", page)
    return {
        "title": " ".join(html_to_text(heading.group(1)).split()) if heading else "",
        "issued": _dmy(issued.group(1)) if issued else None,
        "effective": _dmy(effective.group(1)) if effective else None,
        "files": [(href, name.rsplit(".", 1)[-1]) for href, name in links.items()],
    }


def _dmy(text: str) -> str:
    d, m, y = text.split("/")
    return date(int(y), int(m), int(d)).isoformat()


# ---------------------------------------------------------------- Tách phần luật khỏi phần chú thích

_TAIL = re.compile(
    r"^(?:VĂN PHÒNG QUỐC HỘI|XÁC THỰC VĂN BẢN|CHỦ TỊCH QUỐC HỘI|CHỦ NHIỆM|Nơi nhận"
    r"|.*Nơi nhận:.*XÁC THỰC VĂN BẢN|(?:TM|KT|TL|TUQ)\. ?[A-ZĐ]|(?:BỘ|THỨ) TRƯỞNG$|[_\-–—*]{5,}|\[1\]"
    r"|(?:Bộ luật|Luật|Hiến pháp) này (?:đã )?được Quốc hội .{0,160}thông qua)"
)
_SIGNATURE = re.compile(r"(?:TM|KT|TL|TUQ)\. ?[A-ZĐ]|(?:BỘ|THỨ) TRƯỞNG$|Nơi nhận")
_NOTE_MARK = re.compile(r"\[\d{1,3}\]")
_LAW_NUMBER = r"(?P<number>\d{1,4} ?/\d{4}/[A-ZĐ0-9\-]+|\d{1,3}-LCT/HĐNN\d)\b"
# Chịu được lỗi gõ của nguồn: "kể tử ngày", "ngày ngày", thiếu "ngày", "tháng 01 tháng 2027".
_EFFECT = re.compile(
    rf"^(?:\d+\.\s*)?(?P<name>.{{3,200}}?) số:? ?{_LAW_NUMBER}.{{0,1500}}?"
    r"có hiệu lực(?: thi hành)?(?: kể)?(?: t[ừử])?"
    r"(?:(?: ngày)* (?P<d>\d{1,2}) tháng (?P<m>\d{1,2}) (?:năm|tháng) (?P<y>\d{4})"
    r"| năm ngân sách (?P<fy>\d{4}))"
)
# Luật gốc mà nguồn không ghi ngày hiệu lực (luật cũ, Hiến pháp).
_BASE = re.compile(
    rf"^(?P<name>(?:Bộ luật|Luật|Hiến pháp|Nghị định|Thông tư)(?: .{{1,200}}?)?)"
    rf"(?: số {_LAW_NUMBER}| được Quốc hội)"
)


_APPENDIX = re.compile(r"^PHỤ LỤC(?:\s+(?:SỐ\s+)?(?:[IVX]+|\d+))?\s*[.:]?$", re.IGNORECASE)
_OWN_EFFECT = re.compile(
    r"^(?:1\. )?(?:Bộ luật|Luật|Nghị định|Thông tư(?: liên tịch)?) này có hiệu lực(?: thi hành)?(?: kể)? từ "
    r"ngày (\d{1,2}) tháng (\d{1,2}) năm (\d{4})"
)


# Đầu số sau thường ghi "(Tiếp theo ...)", có bản gõ nhầm "(Xem tiếp ...)" như ở cuối số trước.
_CONTINUED = ("(Tiếp theo Công báo", "(Xem tiếp Công báo", "(Xem tiếp theo Công báo")
_ISSUE_HEAD = re.compile(r"Số \d+(?: \+ \d+)? Ngày \d")
_BODY_START = re.compile(
    r"(?:Phần|Chương|Mục|Tiểu mục|Điều|Phụ lục|Mẫu)\s+(?:số\s+)?[\dIVX]|\d+\.\s|[a-zđ]\)\s",
    re.IGNORECASE,
)
_CHAPTER = re.compile(r"Chương [IVXLC\d]+\.?")


def _repeated_chapter(before: list[str], lines: list[str]) -> int:
    """Số dòng ở đầu số sau chỉ nhắc lại tên chương đang dở ("Chương XI", "GIẢI QUYẾT ...")."""
    last = next((i for i in range(len(before) - 1, -1, -1) if _CHAPTER.fullmatch(before[i])), None)
    if last is None or not lines or lines[0] != before[last]:
        return 0
    n = 1
    while n < len(lines) and last + n < len(before) and lines[n] == before[last + n] and lines[n].isupper():
        n += 1
    return n


def join_issues(parts: list[str]) -> str:
    """Nối văn bản đăng qua nhiều số Công báo, bỏ dòng "(Xem tiếp ...)" và phần đầu trang lặp lại."""
    out: list[str] = []
    for number, part in enumerate(parts):
        lines = normalize_text(part)
        start = next((i + 1 for i, x in enumerate(lines[:10]) if number and x.startswith(_CONTINUED)), 0)
        if number and not start and any(_ISSUE_HEAD.match(x) for x in lines[:3]):  # bìa và mục lục của số sau
            start = next((i for i, x in enumerate(lines[:80]) if _BODY_START.match(x)), 0)
        lines = [x for x in lines[start:] if not x.startswith(_CONTINUED)]
        out += lines[_repeated_chapter(out, lines) :]
    return "\n".join(out)


def split_appendix(text: str) -> tuple[str, str]:
    """Tách phụ lục đứng sau Điều cuối cùng, để không bị coi là nội dung của Điều đó."""
    lines = normalize_text(text)
    seen = 0
    for i, line in enumerate(lines):
        if m := RE_ARTICLE.match(line):
            seen = int(m[1]) if m[1].isdigit() else seen
        elif seen and _APPENDIX.match(line) and not _continues(lines, i, seen):
            return "\n".join(lines[:i]), "\n".join(lines[i:])
    return "\n".join(lines), ""


def _continues(lines: list[str], at: int, last: int) -> bool:
    """Sau dòng này còn Điều kế tiếp, nên nó nằm trong nội dung chứ không phải chỗ kết thúc.

    Mẫu quyết định, hợp đồng ở phụ lục cũng có "Điều 1.", nhưng đánh số lại từ đầu.
    """
    following = next((m for x in lines[at + 1 :] if (m := RE_ARTICLE.match(x))), None)
    return following is not None and following[1] == str(last + 1)


_SIGNING_DAY = re.compile(
    r"^(?:1\. )?(?:Nghị định|Thông tư(?: liên tịch)?) này có hiệu lực(?: thi hành)?(?: kể)? từ "
    r"ngày (?:ký|ban hành)"
)


def own_details(text: str, issued: str | None = None) -> tuple[str, str | None]:
    """Số hiệu ở đầu và ngày hiệu lực trong điều khoản thi hành, của văn bản không phải hợp nhất."""
    lines = normalize_text(text)
    number, effective = "", None
    for line in lines[:25]:
        if m := re.search(r"(?:Luật số|Số)\s*:\s*(\d{1,4}/\d{4}/[A-ZĐ][A-ZĐ0-9\-]*)", line):
            number = m[1]
            break
    for line in lines:
        if m := _OWN_EFFECT.match(line):
            effective = date(int(m[3]), int(m[2]), int(m[1])).isoformat()
        elif issued and not effective and _SIGNING_DAY.match(line):
            effective = issued
    return number, effective


def split_tail(text: str) -> tuple[str, str]:
    """Cắt chữ ký, xác thực và chú thích ở cuối, để không lẫn vào Điều cuối cùng."""
    lines = normalize_text(text)
    seen = 0
    for i, line in enumerate(lines):
        if m := RE_ARTICLE.match(line):
            seen = int(m[1]) if m[1].isdigit() else seen
        elif seen and _TAIL.match(line) and not (_SIGNATURE.match(line) and _continues(lines, i, seen)):
            return "\n".join(lines[:i]), "\n".join(lines[i:])
    return "\n".join(lines), ""


def amendment_history(text: str) -> list[dict]:
    """Luật gốc và các luật sửa đổi, ghi ở phần mở đầu của văn bản hợp nhất."""
    out: list[dict] = []
    for line in normalize_text(text):
        if RE_ARTICLE.match(line):
            break
        plain = _NOTE_MARK.sub("", line)
        if m := _EFFECT.match(plain):
            day = date(int(m["y"] or m["fy"]), int(m["m"] or 1), int(m["d"] or 1)).isoformat()
        elif not out and "sửa đổi, bổ sung bởi" in plain and (m := _BASE.match(plain)):
            day = ""
        else:
            continue
        number = (m["number"] or "").replace(" ", "")
        out.append({"name": m["name"], "doc_number": number, "effective_from": day})
    return out


def unread_history(text: str) -> list[str]:
    """Dòng lịch sử sửa đổi không đọc được: bỏ sót thì ngày hiệu lực và độ mới của bản hợp nhất sẽ sai."""
    out: list[str] = []
    started = False
    for line in normalize_text(text):
        if RE_ARTICLE.match(line) or line.startswith("Căn cứ"):
            break
        plain = _NOTE_MARK.sub("", line)
        opening = "sửa đổi, bổ sung bởi" in plain
        if (opening or (started and re.search(r" số \d", plain))) and not _EFFECT.match(plain):
            out.append(plain[:80])
        started = started or opening
    return out


# ---------------------------------------------------------------- Kiểm tra


# Số đứng trước ngoặc là số chú thích gõ tay: "Điều 28.43(được bãi bỏ)".
_REPEALED = re.compile(r"Điều \w+\.\s*\d*\s*\(được bãi bỏ\)", re.IGNORECASE)
_REPEALED_GROUP = re.compile(r"(?:Phần|Chương|Mục|Tiểu mục)\b.{0,20}\(được bãi bỏ\)", re.IGNORECASE)
_BARE_ARTICLE = re.compile(r"Điều \d{1,3}[a-zđ]?")


def drop_first_copy(text: str) -> tuple[str, bool]:
    """vbpl.vn có trang đăng toàn văn hai lần liền nhau; giữ bản sau, vốn được ngắt dòng đúng hơn."""
    lines = normalize_text(text)
    at = [(i, m[1]) for i, x in enumerate(lines) if (m := RE_ARTICLE.match(x))]
    starts = [i for i, n in at if n == "1"]
    if len(starts) < 2:
        return text, False
    first, second = starts[:2]
    size = second - first
    one = " ".join(lines[first:second]).split()
    two = " ".join(lines[second : second + size + size // 5 + 5]).split()[: len(one)]
    headings = [n for i, n in at if first <= i < second]
    if headings != [n for i, n in at if i >= second][: len(headings)] or len(headings) < 3:
        return text, False
    same = sum((Counter(one) & Counter(two)).values()) / max(len(one), 1)
    if same < 0.97:
        return text, False
    return "\n".join(lines[:first] + lines[second:]), True


_SIGNED = re.compile(r"(\./\.)[\s|]*(?:(?=(?:TM|KT|TL|TUQ)\. ?[A-ZĐ])|((?:BỘ|THỨ) TRƯỞNG)\b)")
_LONE_NUMBER = re.compile(r"\n[ \t\xa0|]*(\d{1,4})[ \t\xa0|]*(?=\n)")
_AFTER_END = re.compile(rf"(\./\.)(?:[\s|]|\d|{re.escape(PICTURE)})*$")


def tidy_source(text: str) -> str:
    """Sửa vài chỗ dính của nguồn trước khi tách."""
    text = re.sub(r"(?m)^Điều(\d+\.)", r"Điều \1", text)
    text = re.sub(r"(?m)^(Điều \d+\..*[a-zà-ỹ])\d{1,2}$", r"\1", text)  # số chú thích dính vào tên Điều
    text = _SIGNED.sub(lambda m: f"{m[1]}\n" + (f"{m[2]}\n" if m[2] else ""), text)
    # File Word và trang web không có số trang: dòng chỉ có số là mẫu số của công thức ("12" tháng).
    return _LONE_NUMBER.sub(r" | \1", text)


def close_bare_articles(text: str) -> str:
    """Thêm dấu chấm cho văn bản ghi "Điều 5" thành dòng riêng, không tên Điều (Hiến pháp, luật cũ)."""
    lines = normalize_text(text)
    if any(RE_ARTICLE.match(x) for x in lines) or sum(bool(_BARE_ARTICLE.fullmatch(x)) for x in lines) < 3:
        return text
    return "\n".join(f"{x}." if _BARE_ARTICLE.fullmatch(x) else x for x in lines)


def explain_gaps(issues: list[str], body: str) -> list[str]:
    """Ghi kèm "Chương ... (được bãi bỏ)" của nguồn vào cảnh báo thiếu số Điều; cảnh báo vẫn giữ."""
    out, lines = [], normalize_text(body)
    starts = {m[1] + m[2]: i for i, x in enumerate(lines) if (m := RE_ARTICLE.match(x))}
    for issue in issues:
        if m := re.fullmatch(r"Thiếu số Điều: .*\(giữa Điều (\w+) và Điều (\w+)\)\.", issue):
            between = lines[starts.get(m[1], 0) : starts.get(m[2], 0)]
            if groups := [x for x in between if _REPEALED_GROUP.fullmatch(x)]:
                issue += f" Nguồn ghi ở đoạn này: {'; '.join(groups)}."
        out.append(issue)
    return out


def inspect(text: str, *, today: date | None = None) -> dict:
    """Tách một văn bản và trả về các đoạn kèm số liệu, mục cần người xem."""
    today = today or date.today()
    text, repeated = drop_first_copy(tidy_source(text))
    body, tail = split_tail(close_bare_articles(text))
    body = _AFTER_END.sub(r"\1", body)
    body, appendix = split_appendix(body)
    if not appendix:  # bản gốc đặt phụ lục sau chữ ký
        rest = tail.split("\n")
        start = next((i for i, x in enumerate(rest) if _APPENDIX.match(x)), len(rest))
        end = next((i for i in range(start, len(rest)) if rest[i].startswith("[1]")), len(rest))
        appendix = "\n".join(rest[start:end])
    history = amendment_history(body)
    unread = unread_history(body)
    body = _NOTE_MARK.sub("", body)
    result = split_text(body)
    issues = explain_gaps(result.warnings, body)
    if repeated:
        issues.append("Nguồn đăng toàn văn hai lần, đã giữ bản sau.")
    if appendix:
        lines = len(appendix.splitlines())
        issues.append(f"Có phụ lục ({lines} dòng) để ở file riêng, chưa tách thành đoạn.")

    articles: dict[str, str] = {}
    for c in result.chunks:
        articles[c.article] = articles.get(c.article, "") + "\n" + c.text
    if result.chunks and result.chunks[0].article != "1":
        issues.append(f"Bắt đầu từ Điều {result.chunks[0].article}, không phải Điều 1.")
    repealed = [n for n, x in articles.items() if _REPEALED.fullmatch(x.strip())]
    for number, content in articles.items():
        if number in repealed:
            continue
        heading, _, rest = content.strip().partition("\n")
        if not rest.strip() and len(heading) < 60:
            issues.append(f"Điều {number} chỉ có tiêu đề.")
    pictured = [n for n, x in articles.items() if PICTURE in x]
    if pictured:
        issues.append(f"Có công thức hoặc hình dạng ảnh, chưa đọc được: Điều {', '.join(pictured)}.")
    # Cắt nhầm giữa chừng thì Điều kế tiếp sẽ nằm ở phần bị cắt.
    last = max((int(n) for n in articles if n.isdigit()), default=0)
    if _continues(["", *tail.split("\n")], 0, last):
        issues.append(f"Phần cuối bị cắt vẫn còn Điều {last + 1}.")
    issues += [f"Không đọc được dòng lịch sử sửa đổi: {x}" for x in unread]
    for item in history:
        if item["effective_from"] > today.isoformat():
            issues.append(f"Đã gộp phần sửa đổi chưa có hiệu lực ({item['doc_number']}).")
    return {
        "history": history,
        "appendix": appendix,
        "repealed": repealed,
        "chunks": [c.to_dict() for c in result.chunks],
        "articles": len(articles),
        "last_article": last,
        "issues": issues,
    }


# ---------------------------------------------------------------- Chạy theo danh mục


def _cached(path: Path, load, refresh: bool) -> bytes:
    if refresh or not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        data = load()
        path.write_bytes(data)
    return path.read_bytes()


def process(entry: dict, fetcher: Fetcher, raw: Path, processed: Path, refresh: bool = False) -> dict:
    key, url = entry["key"], check_url(entry["url"])
    if not re.fullmatch(r"[a-z0-9\-]+", key):
        raise FetchError(f"Tên file không hợp lệ: {key}")
    page = _cached(raw / f"{key}.html", lambda: fetcher.get(url), refresh)
    text_page = page.decode("utf-8", "replace")
    hostname = urllib.parse.urlsplit(url).hostname
    if hostname == "vbpl.vn":
        doc, text = read_vbpl(text_page)
        source = page
        meta = {
            "source_title": doc.get("title", ""),
            "doc_number": doc.get("docNum", ""),
            "effective_from": (doc.get("effFrom") or "")[:10] or None,
            "source_status": (doc.get("effStatus") or {}).get("name"),
        }
    else:
        info = read_congbao(text_page)
        parts, sources = [], []
        for i, (file_url, kind) in enumerate(info["files"], start=1):
            path = raw / (f"{key}.{kind}" if len(info["files"]) == 1 else f"{key}.{i}.{kind}")
            sources.append(_cached(path, lambda u=file_url: fetcher.get(u), refresh))
            parts.append(read_word(path))
        source, text = b"".join(sources), join_issues(parts)
        number, effective = own_details(text, info["issued"])
        meta = {"source_title": info["title"], "doc_number": number,
                "effective_from": effective or info["effective"], "source_status": None}

    report = inspect(text)
    history = report.pop("history")
    appendix = report.pop("appendix")
    if history:  # văn bản hợp nhất: số hiệu của luật gốc, hiệu lực từ lần sửa gần nhất
        meta["doc_number"] = history[0]["doc_number"]
        meta["effective_from"] = max(h["effective_from"] for h in history)
    if meta["doc_number"] != entry["doc_number"]:
        found = meta["doc_number"] or "không đọc được"
        report["issues"].append(f"Số hiệu trong danh mục là {entry['doc_number']}, nguồn ghi: {found}.")
    if not history and hostname != "vbpl.vn" and info["effective"] not in (None, meta["effective_from"]):
        report["issues"].append(
            f"Trang nguồn ghi hiệu lực {info['effective']}, trong văn bản là {meta['effective_from']}."
        )
    if not history and (meta["effective_from"] or "") > date.today().isoformat():
        report["issues"].append(f"Chưa có hiệu lực (từ {meta['effective_from']}).")
    if not meta["effective_from"]:
        report["issues"].append("Không đọc được ngày hiệu lực.")
    if entry.get("note"):
        report["issues"].append(f"Ghi chú trong danh mục: {entry['note']}")
    chunks = report.pop("chunks")
    processed.mkdir(parents=True, exist_ok=True)
    with (processed / f"{key}.jsonl").open("w", encoding="utf-8", newline="\n") as fh:
        for c in chunks:
            fh.write(json.dumps(c, ensure_ascii=False) + "\n")
    if appendix:
        (processed / f"{key}.phu-luc.txt").write_text(appendix, encoding="utf-8", newline="\n")
    return {
        **entry, **meta, "doc_number": entry["doc_number"], **report,
        "chunks": len(chunks),
        "characters": sum(c["char_count"] for c in chunks),
        "amendments": history[1:],
        "content_hash": hashlib.sha256(source).hexdigest(),
        "checked_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m ingest.official", description=__doc__)
    p.add_argument("catalog", help="Danh mục văn bản (JSON)")
    p.add_argument("--raw", type=Path, default=Path("data/raw/official"))
    p.add_argument("--out", type=Path, default=Path("data/processed/official"))
    p.add_argument("--refresh", action="store_true", help="Tải lại cả file đã có")
    a = p.parse_args(argv)

    entries = json.loads(Path(a.catalog).read_text(encoding="utf-8"))
    fetcher, results = Fetcher(), []
    for entry in entries:
        try:
            r = process(entry, fetcher, a.raw, a.out, a.refresh)
        except FetchError as exc:
            r = {**entry, "error": str(exc)}
        results.append(r)
        if "error" in r:
            print(f"LỖI   {entry['name']}: {r['error']}")
            continue
        print(f"{'XEM' if r['issues'] else 'ĐẠT':5} {entry['name']}: {r['articles']} Điều, "
              f"{r['chunks']} đoạn, hiệu lực {r['effective_from']}")
        for issue in r["issues"]:
            print(f"      - {issue}")
        if r["repealed"]:
            print(f"      (nguồn ghi đã bãi bỏ: Điều {', '.join(r['repealed'])})")
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "bao-cao.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    failed = sum("error" in r for r in results)
    flagged = sum(bool(r.get("issues")) for r in results)
    print(f"Tổng {len(results)}: {len(results) - failed - flagged} đạt, {flagged} cần xem, {failed} lỗi.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
