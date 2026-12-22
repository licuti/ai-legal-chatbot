"""Đọc file văn bản (txt, md, html, docx, pdf) thành văn bản thuần để đưa vào bộ tách."""

from __future__ import annotations

from html.parser import HTMLParser
from pathlib import Path


class _HTMLText(HTMLParser):
    _BLOCK = {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "table"}
    _SKIP = {"script", "style"}

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in self._SKIP:
            self._skip_depth += 1
        elif tag in self._BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in self._SKIP and self._skip_depth:
            self._skip_depth -= 1
        elif tag in self._BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip_depth:
            self.parts.append(data)


def load_text(path: str | Path) -> str:
    p = Path(path)
    suffix = p.suffix.lower()

    if suffix in {".txt", ".md"}:
        return p.read_text(encoding="utf-8-sig")

    if suffix in {".html", ".htm"}:
        parser = _HTMLText()
        parser.feed(p.read_text(encoding="utf-8-sig", errors="replace"))
        return "".join(parser.parts)

    if suffix == ".docx":
        try:
            import docx  # python-docx
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("Cần cài python-docx: pip install -r requirements-ingest.txt") from exc
        document = docx.Document(str(p))
        return "\n".join(par.text for par in document.paragraphs)

    if suffix == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("Cần cài pypdf: pip install -r requirements-ingest.txt") from exc
        reader = PdfReader(str(p))
        pages = [(page.extract_text() or "") for page in reader.pages]
        if not any(t.strip() for t in pages):
            raise RuntimeError(
                "PDF không có lớp văn bản (có thể là bản scan). Cần OCR trước khi tách."
            )
        return "\n".join(pages)

    raise ValueError(f"Định dạng chưa hỗ trợ: {suffix!r} (hỗ trợ: txt, md, html, docx, pdf)")
