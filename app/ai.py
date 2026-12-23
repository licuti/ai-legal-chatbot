"""Nhà cung cấp AI đang dùng: cấu hình do chủ hệ thống chọn trong /admin, hoặc LLM_* trong .env.

- Khóa API được mã hóa (Fernet) bằng khóa suy ra từ APP_SECRET_KEY; đổi APP_SECRET_KEY thì phải nhập lại khóa.
- Đọc bằng ADMIN_DATABASE_URL vì vai trò legal_app không được xem khóa. Thiếu biến này thì luôn dùng .env.
- Bên chính lỗi trước khi phát chữ nào thì chuyển sang bên dự phòng.
Lý do thiết kế: docs/adr/0013-doi-nha-cung-cap-ai.md. Bộ câu hỏi kiểm tra: app/ai_check.py.
"""

from __future__ import annotations

import base64
import hashlib
import ipaddress
import logging
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from urllib.parse import urlsplit

import psycopg
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.config import Settings, get_settings
from app.db import connect_admin
from app.llm import (
    AnswerRequest,
    AnthropicProvider,
    LLMError,
    LLMProvider,
    OpenAIProvider,
    get_provider,
    iter_answer,
)

log = logging.getLogger(__name__)

ENV = "env"  # tên gọi của cấu hình trong .env
NAMES = {"anthropic": "Anthropic", "openai": "OpenAI", "google": "Google", "other": "Khác"}
BASES = {
    "anthropic": "https://api.anthropic.com/v1",
    "openai": OpenAIProvider.DEFAULT_BASE,
    "google": "https://generativelanguage.googleapis.com/v1beta/openai",
}
CACHE_SECONDS = 10.0  # tiến trình khác nhận cấu hình mới sau tối đa chừng này
FAILS_TO_SKIP = 3  # lỗi liên tiếp thì tạm bỏ qua bên chính, khỏi bắt mỗi người hỏi chờ hết giờ
SKIP_SECONDS = 60.0
TODAY = "(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date"


# ---------------------------------------------------------------- Khóa API


def _fernet() -> Fernet:
    secret = get_settings().app_secret_key
    if len(secret) < 16:
        raise ValueError("APP_SECRET_KEY trên máy chủ quá ngắn nên chưa lưu khóa API an toàn được.")
    key = HKDF(SHA256(), 32, salt=None, info=b"ai-provider-key").derive(secret.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_key(key: str) -> str:
    return _fernet().encrypt(key.encode()).decode()


def decrypt_key(cipher: str) -> str:
    try:
        return _fernet().decrypt(cipher.encode()).decode()
    except (InvalidToken, ValueError) as exc:
        raise LLMError("Không giải mã được khóa API đã lưu (APP_SECRET_KEY đã đổi?).") from exc


def clean_key(key: str) -> str:
    key = key.strip()
    if not 8 <= len(key) <= 500 or not key.isascii() or not key.isprintable() or " " in key:
        raise ValueError("Khóa API chưa đúng: khóa không có dấu cách hay chữ có dấu.")
    return key


def clean_base_url(url: str) -> str:
    """Khóa API được gửi tới địa chỉ này, nên bắt buộc HTTPS, trừ dịch vụ chạy ngay trên máy chủ."""
    url = url.strip().rstrip("/").removesuffix("/chat/completions")
    try:
        parts = urlsplit(url)
        host, _ = parts.hostname or "", parts.port
    except ValueError:
        host = ""
    if not host or parts.username or parts.query or parts.fragment or parts.scheme not in ("http", "https"):
        raise ValueError("Địa chỉ API chưa đúng. Ví dụ: https://api.example.com/v1")
    if parts.scheme == "http" and not _is_loopback(host):
        raise ValueError("Địa chỉ API phải bắt đầu bằng https:// để khóa không đi qua mạng dạng rõ.")
    return url


def _is_loopback(host: str) -> bool:
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return host == "localhost"


# ---------------------------------------------------------------- Dựng nhà cung cấp


def build(cfg: dict, api_key: str) -> LLMProvider:
    if cfg["provider"] == "anthropic":
        return AnthropicProvider(api_key, cfg["model"], cfg["timeout_seconds"], max_tokens=cfg["max_tokens"])
    return OpenAIProvider(
        api_key,
        cfg["model"],
        base_of(cfg),
        cfg["timeout_seconds"],
        max_tokens=cfg["max_tokens"],
        reasoning_effort=cfg["reasoning_effort"],
        include_usage=True,
        tokens_field="max_completion_tokens" if cfg["provider"] == "openai" else "max_tokens",
    )


def base_of(cfg: dict) -> str:
    return BASES.get(cfg["provider"]) or cfg["base_url"]


def label_of(cfg: dict) -> str:
    who = urlsplit(cfg["base_url"]).hostname if cfg["provider"] == "other" else NAMES[cfg["provider"]]
    return f"{who}, {cfg['model']}"


def env_config(settings: Settings) -> dict | None:
    """Cấu hình .env ở cùng dạng với ai_configs; None khi .env không dùng mô hình AI."""
    if settings.llm_provider not in ("anthropic", "openai") or not settings.llm_api_key:
        return None
    base = settings.llm_base_url.rstrip("/")
    other = settings.llm_provider == "openai" and base not in ("", BASES["openai"])
    return {
        "id": ENV,
        "provider": "other" if other else settings.llm_provider,
        "base_url": base if other else "",
        "model": settings.llm_model_answer,
        "key_hint": hint(settings.llm_api_key),
        "timeout_seconds": int(settings.llm_timeout_seconds),
        "max_tokens": settings.llm_max_tokens,
        "reasoning_effort": settings.llm_reasoning_effort,
        "price_in": None,
        "price_out": None,
    }


def hint(key: str) -> str:
    return key[-4:] if len(key) >= 16 else ""


# ---------------------------------------------------------------- Dùng khi trả lời


@dataclass
class Slot:
    """Một cấu hình đã sẵn sàng gọi. Giữ lại giữa các câu hỏi để dùng lại kết nối và nhớ lỗi."""

    ref: str
    label: str
    provider: LLMProvider
    fails: int = 0
    skip_until: float = 0.0

    def ok(self) -> None:
        self.fails, self.skip_until = 0, 0.0

    def failed(self, exc: LLMError) -> None:
        self.fails += 1
        if self.fails >= FAILS_TO_SKIP:
            self.skip_until = time.monotonic() + SKIP_SECONDS
        log.warning("Nhà cung cấp AI %s lỗi: %s", self.label, exc)
        record_error(self.ref, self.label, explain(exc))


class Managed:
    """Gọi bên chính, lỗi thì gọi bên dự phòng."""

    def __init__(self, main: Slot, backup: Slot | None = None) -> None:
        self.main, self.backup = main, backup

    def _order(self) -> list[Slot]:
        if self.backup is None:
            return [self.main]
        now = time.monotonic()
        if self.main.skip_until > now >= self.backup.skip_until:
            return [self.backup, self.main]
        return [self.main, self.backup]

    def _first(self, call: Callable[[LLMProvider], str]) -> str:
        error: LLMError | None = None
        for slot in self._order():
            try:
                text = call(slot.provider)
            except LLMError as exc:
                slot.failed(exc)
                error = exc
            else:
                slot.ok()
                return text
        raise error or LLMError("Chưa có nhà cung cấp AI.")

    def generate(self, req: AnswerRequest) -> str:
        return self._first(lambda p: p.generate(req))

    def complete(self, system: str, user: str) -> str:
        return self._first(lambda p: p.complete(system, user))

    def stream(self, req: AnswerRequest) -> Iterator[str]:
        error: LLMError | None = None
        for slot in self._order():
            sent = False
            try:
                for piece in iter_answer(slot.provider, req):
                    sent = True
                    yield piece
                slot.ok()
                return
            except LLMError as exc:
                slot.failed(exc)
                if sent:  # người hỏi đã thấy nửa câu: không nối câu của mô hình khác vào
                    raise
                error = exc
        raise error or LLMError("Chưa có nhà cung cấp AI.")


class OverLimit:
    """Đã tới giới hạn chi phí tháng: không gọi AI nữa. Câu xã giao vẫn được đáp vì không cần AI."""

    over_limit = True
    MESSAGE = "Đã tới giới hạn chi phí AI của tháng này."

    def generate(self, req: AnswerRequest) -> str:
        raise LLMError(self.MESSAGE)

    def complete(self, system: str, user: str) -> str:
        raise LLMError(self.MESSAGE)


_lock = threading.Lock()
_slots: dict[str, Slot] = {}
_cached: tuple[float, LLMProvider] | None = None
_generation = 0


def refresh() -> None:
    """Gọi sau khi đổi cấu hình, để câu hỏi kế tiếp dùng ngay cấu hình mới."""
    global _cached, _generation
    with _lock:
        _cached = None
        _generation += 1


def reset() -> None:
    """Quên cả kết nối và tình trạng lỗi (dùng trong test)."""
    refresh()
    with _lock:
        _slots.clear()


def current_provider(settings: Settings) -> LLMProvider:
    """Nhà cung cấp cho một câu hỏi. Ném LLMError nếu cấu hình đang dùng không chạy được."""
    global _cached
    if not settings.admin_database_url:
        return get_provider(settings)
    with _lock:
        if _cached and _cached[0] > time.monotonic():
            return _cached[1]
        old, generation = _cached, _generation
    try:
        with connect_admin() as conn:
            row = conn.execute("SELECT * FROM ai_settings").fetchone()
            refs = [r for r in (row["active"], row["backup"]) if r and r != ENV]
            configs = {
                str(c["id"]): c
                for c in conn.execute("SELECT * FROM ai_configs WHERE id = ANY(%s::uuid[])", (refs,))
            }
            spent = month_cost(conn) if row["monthly_limit_usd"] is not None else 0
    except psycopg.errors.UndefinedTable:  # chưa chạy migration 0007
        return get_provider(settings)
    except psycopg.Error as exc:
        log.error("Không đọc được cấu hình AI: %s", exc.__class__.__name__)
        if old:
            return old[1]
        raise LLMError("Chưa đọc được cấu hình nhà cung cấp AI.") from exc
    provider = _assemble(settings, row, configs, spent)
    with _lock:
        if generation == _generation:  # vừa có người đổi cấu hình thì không lưu bản cũ
            _cached = (time.monotonic() + CACHE_SECONDS, provider)
    return provider


def _assemble(settings: Settings, row: dict, configs: dict, spent) -> LLMProvider:
    if row["monthly_limit_usd"] is not None and spent >= row["monthly_limit_usd"]:
        return OverLimit()
    slots, error = [], None
    for ref in (row["active"], row["backup"]):
        if not ref:
            continue
        cfg = env_config(settings) if ref == ENV else configs.get(ref)
        if cfg is None:
            if ref == row["active"]:
                if ref == ENV:  # .env không khai mô hình AI: giữ cách chạy cũ (trích nguyên văn)
                    return get_provider(settings)
                error = LLMError("Cấu hình AI đang dùng không còn trong hệ thống.")
            continue
        try:
            slots.append(_slot(ref, cfg, settings))
        except LLMError as exc:
            log.error("Cấu hình AI %s không dùng được: %s", label_of(cfg), exc)
            error = exc
    if not slots:
        raise error or LLMError("Chưa có nhà cung cấp AI.")
    return Managed(slots[0], slots[1] if len(slots) > 1 else None)


def _slot(ref: str, cfg: dict, settings: Settings) -> Slot:
    key = (
        ref
        if ref != ENV
        else ENV
        + hashlib.sha256(repr(sorted(cfg.items())).encode() + settings.llm_api_key.encode()).hexdigest()
    )
    with _lock:
        if key in _slots:
            return _slots[key]
    provider = get_provider(settings) if ref == ENV else build(cfg, decrypt_key(cfg["key_cipher"]))
    slot = Slot(ref, label_of(cfg), meter(provider, ref, cfg))
    with _lock:
        return _slots.setdefault(key, slot)


# ---------------------------------------------------------------- Chi phí và lỗi


def meter(provider: LLMProvider, ref: str, cfg: dict) -> LLMProvider:
    """Ghi token và chi phí mỗi lượt gọi của `provider` vào ai_usage."""
    label, price_in, price_out = label_of(cfg), cfg["price_in"], cfg["price_out"]

    def record(tokens_in: int, tokens_out: int, estimated: bool) -> None:
        priced = price_in is not None
        cost = (tokens_in * price_in + tokens_out * price_out) / 1_000_000 if priced else 0
        _add_usage(
            ref,
            label,
            calls=1,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            cost_usd=cost,
            unpriced=int(not priced),
            estimated=int(estimated),
        )

    provider.on_usage = record
    return provider


def record_error(ref: str, label: str, message: str) -> None:
    _add_usage(ref, label, errors=1, last_error=message)


def _add_usage(ref: str, label: str, **values) -> None:
    row = {
        "calls": 0,
        "errors": 0,
        "tokens_in": 0,
        "tokens_out": 0,
        "cost_usd": 0,
        "unpriced": 0,
        "estimated": 0,
        "last_error": "",
        **values,
        "ref": ref,
        "label": label,
    }
    try:
        with connect_admin() as conn:
            conn.execute(
                "INSERT INTO ai_usage AS u (day, config, label, calls, errors, tokens_in, tokens_out, "
                f"cost_usd, unpriced, estimated, last_error, last_error_at) "
                f"VALUES ({TODAY}, %(ref)s, %(label)s, "
                "%(calls)s, %(errors)s, %(tokens_in)s, %(tokens_out)s, %(cost_usd)s, %(unpriced)s, "
                "%(estimated)s, %(last_error)s, CASE WHEN %(errors)s > 0 THEN now() END) "
                "ON CONFLICT (day, config) DO UPDATE SET label = excluded.label, "
                "calls = u.calls + excluded.calls, errors = u.errors + excluded.errors, "
                "tokens_in = u.tokens_in + excluded.tokens_in, "
                "tokens_out = u.tokens_out + excluded.tokens_out, "
                "cost_usd = u.cost_usd + excluded.cost_usd, unpriced = u.unpriced + excluded.unpriced, "
                "estimated = u.estimated + excluded.estimated, "
                "last_error = CASE WHEN excluded.errors > 0 THEN excluded.last_error ELSE u.last_error END, "
                "last_error_at = COALESCE(excluded.last_error_at, u.last_error_at)",
                row,
            )
    except psycopg.Error:  # ghi số liệu không được làm hỏng câu trả lời
        log.exception("Không ghi được ai_usage")


def month_cost(conn):
    return conn.execute(
        f"SELECT COALESCE(sum(cost_usd), 0) AS s FROM ai_usage WHERE day >= date_trunc('month', {TODAY})"
    ).fetchone()["s"]


def explain(exc: LLMError) -> str:
    """Lời giải thích để chủ hệ thống biết phải sửa gì."""
    text = {
        400: "Nhà cung cấp từ chối yêu cầu, thường do tên mô hình hoặc tùy chọn nâng cao.",
        401: "Khóa API không đúng hoặc đã bị thu hồi.",
        402: "Tài khoản ở nhà cung cấp đã hết tiền.",
        403: "Khóa API không có quyền dùng mô hình này.",
        404: "Không tìm thấy mô hình này, hoặc địa chỉ API chưa đúng.",
        429: "Nhà cung cấp báo hết hạn mức hoặc gọi quá nhanh.",
    }.get(exc.status or 0)
    if text is None:
        text = (
            f"Nhà cung cấp đang lỗi (HTTP {exc.status})."
            if exc.status
            else "Không kết nối được tới địa chỉ API."
            if "ConnectError" in str(exc)
            else "Nhà cung cấp trả lời quá chậm."
            if "Timeout" in str(exc) or "quá thời gian" in str(exc)
            else str(exc)
        )
    return f"{text} Họ báo: {exc.detail}" if exc.detail else text
