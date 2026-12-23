"""Mục Nhà cung cấp AI của trang /admin. Phần xử lý: app/ai.py và app/ai_check.py."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, SecretStr

from app import ai, ai_check
from app.api.dashboard import SECURITY_HEADERS
from app.api.owner import STATIC, _run
from app.config import get_settings
from app.db import connect_admin
from app.errors import ApiError
from app.llm import LLMError, _error
from app.owner_auth import Admin, current_admin, current_owner

router = APIRouter(tags=["owner"], include_in_schema=False)
API = "/v1/admin/ai"


@router.get("/admin/ai.js")
def script() -> FileResponse:
    return FileResponse(
        STATIC / "ai.js", media_type="application/javascript; charset=utf-8", headers=SECURITY_HEADERS
    )


@router.get("/admin/ai.css")
def styles() -> FileResponse:
    return FileResponse(STATIC / "ai.css", media_type="text/css; charset=utf-8", headers=SECURITY_HEADERS)


# ---------------------------------------------------------------- Dữ liệu vào


class Connection(BaseModel):
    provider: Literal["anthropic", "openai", "google", "other"]
    base_url: str = Field(default="", max_length=300)
    api_key: SecretStr = Field(default=SecretStr(""), max_length=600)
    key_from: str = Field(default="", max_length=40)  # dùng lại khóa của cấu hình này khi không nhập khóa


class Draft(Connection):
    model: str = Field(min_length=1, max_length=200)
    timeout_seconds: int = Field(default=60, ge=5, le=300)
    max_tokens: int = Field(default=4000, ge=500, le=64000)
    reasoning_effort: Literal["", "low", "medium", "high"] = ""
    price_in: Decimal | None = Field(default=None, ge=0, le=10000)
    price_out: Decimal | None = Field(default=None, ge=0, le=10000)


class Target(BaseModel):
    id: str = Field(max_length=40)


class Backup(BaseModel):
    id: str | None = Field(max_length=40)


class Limit(BaseModel):
    monthly_limit_usd: Decimal | None = Field(gt=0, le=1_000_000)
    warn_percent: int = Field(ge=1, le=100)


def _config(conn, ref: str) -> dict:
    """Cấu hình theo id, hoặc cấu hình .env. ValueError nếu không có."""
    if ref == ai.ENV:
        cfg = ai.env_config(get_settings())
        if cfg is None:
            raise ValueError("File .env trên máy chủ chưa khai mô hình AI.")
        return cfg
    row = None
    try:
        row = conn.execute("SELECT * FROM ai_configs WHERE id = %s", (UUID(ref),)).fetchone()
    except ValueError:
        pass
    if row is None:
        raise ValueError("Cấu hình này không còn trong hệ thống.")
    return row


def _resolve(conn, body: Connection) -> tuple[dict, str]:
    """(cấu hình đã kiểm tra, khóa API). Khóa cũ chỉ được gửi lại đúng nơi nó đang được dùng."""
    cfg = body.model_dump(exclude={"api_key", "key_from"})
    cfg["base_url"] = ai.clean_base_url(body.base_url) if body.provider == "other" else ""
    if "model" in cfg:
        cfg["model"] = cfg["model"].strip()
        if not cfg["model"]:
            raise ValueError("Hãy nhập tên mô hình.")
        if (cfg["price_in"] is None) != (cfg["price_out"] is None):
            raise ValueError("Nhập cả hai đơn giá, hoặc để trống cả hai.")
        if body.provider == "anthropic":
            cfg["reasoning_effort"] = ""
    key = body.api_key.get_secret_value()
    if key.strip():
        return cfg, ai.clean_key(key)
    if not body.key_from:
        raise ValueError("Hãy nhập khóa API.")
    old = _config(conn, body.key_from)
    if ai.base_of(old) != ai.base_of(cfg):
        raise ValueError("Đổi nhà cung cấp hoặc địa chỉ API thì phải nhập khóa API mới.")
    return cfg, get_settings().llm_api_key if body.key_from == ai.ENV else ai.decrypt_key(old["key_cipher"])


def _checked(body: Connection) -> tuple[dict, str]:
    with connect_admin() as conn:
        try:
            return _resolve(conn, body)
        except (ValueError, LLMError) as exc:
            raise ApiError(409, "not_possible", str(exc)) from exc


# ---------------------------------------------------------------- Xem


def _public(cfg: dict) -> dict:
    out = {k: v for k, v in cfg.items() if k not in ("key_cipher", "check_beat", "stale")}
    out["id"] = str(cfg["id"])
    out["label"] = ai.label_of(cfg)
    out["price_in"], out["price_out"] = (
        None if cfg[k] is None else float(cfg[k]) for k in ("price_in", "price_out")
    )
    if cfg.get("stale"):
        out["check_status"], out["check_note"] = "failed", "Lần kiểm tra bị ngắt giữa chừng. Hãy chạy lại."
    return out


@router.get(API)
def overview(_: Admin = Depends(current_admin)) -> dict:
    with connect_admin() as conn:
        state = conn.execute(
            "SELECT active, previous, backup, monthly_limit_usd, warn_percent FROM ai_settings"
        ).fetchone()
        configs = conn.execute(
            f"SELECT *, check_status = 'running' AND check_beat < now() - {ai_check.STALE} AS stale "
            "FROM ai_configs ORDER BY created_at DESC"
        ).fetchall()
        usage = conn.execute(
            "SELECT config, (array_agg(label ORDER BY day DESC))[1] AS label, sum(calls)::int AS calls, "
            "sum(errors)::int AS errors, sum(tokens_in)::bigint AS tokens_in, "
            "sum(tokens_out)::bigint AS tokens_out, sum(cost_usd)::float AS cost_usd, "
            "sum(unpriced)::int AS unpriced, sum(estimated)::int AS estimated, "
            "(array_agg(last_error ORDER BY last_error_at DESC NULLS LAST))[1] AS last_error, "
            "max(last_error_at) AS last_error_at FROM ai_usage "
            f"WHERE day >= date_trunc('month', {ai.TODAY}) GROUP BY config ORDER BY cost_usd DESC, calls DESC"
        ).fetchall()
        spent = float(ai.month_cost(conn))
    limit = state["monthly_limit_usd"]
    env = ai.env_config(get_settings())
    return {
        **state,
        "monthly_limit_usd": None if limit is None else float(limit),
        "spent_usd": spent,
        "env": env and _public(env),
        "configs": [_public(c) for c in configs],
        "usage": usage,
    }


# ---------------------------------------------------------------- Thử (không lưu gì)


@router.post(f"{API}/models")
def models(body: Connection, _: Admin = Depends(current_owner)) -> dict:
    """Danh sách mô hình mà khóa này dùng được, hỏi thẳng nhà cung cấp."""
    cfg, key = _checked(body)
    headers = (
        {"x-api-key": key, "anthropic-version": "2023-06-01"}
        if body.provider == "anthropic"
        else {"Authorization": f"Bearer {key}"}
    )
    try:
        resp = httpx.get(
            f"{ai.base_of(cfg)}/models",
            headers=headers,
            timeout=20,
            params={"limit": 1000} if body.provider == "anthropic" else None,
        )
        if resp.status_code >= 400:
            raise ApiError(409, "not_possible", ai.explain(_error(resp, key)))
        data = resp.json()
        items = data.get("data") if isinstance(data, dict) else data
        names = sorted(
            {str(m["id"]).removeprefix("models/") for m in items or [] if isinstance(m, dict) and m.get("id")}
        )
    except httpx.HTTPError as exc:
        raise ApiError(409, "not_possible", ai.explain(LLMError(exc.__class__.__name__))) from exc
    except ValueError as exc:
        raise ApiError(
            409, "not_possible", "Địa chỉ này không trả về danh sách mô hình. Bạn vẫn có thể gõ tên mô hình."
        ) from exc
    return {"models": names[:1000]}


@router.post(f"{API}/probe")
def probe(body: Draft, _: Admin = Depends(current_owner)) -> dict:
    cfg, key = _checked(body)
    try:
        return ai_check.probe(ai.build({**cfg, "timeout_seconds": min(cfg["timeout_seconds"], 60)}, key))
    except LLMError as exc:
        raise ApiError(409, "not_possible", ai.explain(exc)) from exc


# ---------------------------------------------------------------- Thay đổi (chỉ quyền owner)


def _change(who: Admin, action: str, work):
    out = _run(who, action, work)
    ai.refresh()
    return out


def _state(conn) -> dict:
    return conn.execute("SELECT * FROM ai_settings FOR UPDATE").fetchone()


@router.post(f"{API}/configs", status_code=201)
def create(body: Draft, who: Admin = Depends(current_owner)) -> dict:
    """Lưu cấu hình mới và chạy ngay bộ câu hỏi mẫu. Chưa dùng để trả lời khách."""
    cfg, key = _checked(body)

    def work(conn):
        row = conn.execute(
            "INSERT INTO ai_configs (provider, base_url, model, key_cipher, key_hint, timeout_seconds, "
            "max_tokens, reasoning_effort, price_in, price_out, created_by) "
            "VALUES (%(provider)s, %(base_url)s, %(model)s, "
            "%(cipher)s, %(hint)s, %(timeout_seconds)s, %(max_tokens)s, %(reasoning_effort)s, %(price_in)s, "
            "%(price_out)s, %(by)s) RETURNING id",
            {**cfg, "cipher": ai.encrypt_key(key), "hint": ai.hint(key), "by": who.username},
        ).fetchone()
        ai_check.start(conn, row["id"])
        return {"id": str(row["id"])}, ai.label_of(cfg)

    out = _change(who, "save_ai", work)
    ai_check.launch(out["id"])
    return out


@router.post(f"{API}/configs/{{config_id}}/check", status_code=202)
def check(config_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        cfg = _config(conn, str(config_id))
        ai_check.start(conn, config_id)
        return {"id": str(config_id)}, ai.label_of(cfg)

    out = _run(who, "check_ai", work)
    ai_check.launch(out["id"])
    return out


def _usable(conn, ref: str) -> dict:
    cfg = _config(conn, ref)
    if ref != ai.ENV and cfg["check_status"] != "passed":
        raise ValueError("Cấu hình này chưa đạt bộ câu hỏi mẫu nên chưa dùng được.")
    return cfg


@router.post(f"{API}/apply")
def apply(body: Target, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        state, cfg = _state(conn), _usable(conn, body.id)
        if state["active"] == body.id:
            raise ValueError("Cấu hình này đang được dùng rồi.")
        conn.execute(
            "UPDATE ai_settings SET previous = active, active = %(id)s, "
            "backup = CASE WHEN backup = %(id)s THEN NULL ELSE backup END",
            {"id": body.id},
        )
        return {"ok": True}, ai.label_of(cfg)

    return _change(who, "apply_ai", work)


@router.post(f"{API}/undo")
def undo(who: Admin = Depends(current_owner)) -> dict:
    """Về cấu hình trước. Không đòi kiểm tra lại: đây là lối thoát khi cấu hình mới có vấn đề."""

    def work(conn):
        state = _state(conn)
        if not state["previous"]:
            raise ValueError("Chưa có cấu hình trước để quay lại.")
        cfg = _config(conn, state["previous"])
        conn.execute(
            "UPDATE ai_settings SET active = previous, previous = active, "
            "backup = CASE WHEN backup = previous THEN NULL ELSE backup END"
        )
        return {"ok": True}, ai.label_of(cfg)

    return _change(who, "undo_ai", work)


@router.put(f"{API}/backup")
def backup(body: Backup, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        state = _state(conn)
        if body.id is None:
            conn.execute("UPDATE ai_settings SET backup = NULL")
            return {"ok": True}, ""
        cfg = _usable(conn, body.id)
        if state["active"] == body.id:
            raise ValueError("Cấu hình đang dùng không thể tự làm dự phòng cho chính nó.")
        conn.execute("UPDATE ai_settings SET backup = %s", (body.id,))
        return {"ok": True}, ai.label_of(cfg)

    return _change(who, "backup_ai" if body.id else "no_backup_ai", work)


@router.put(f"{API}/limit")
def limit(body: Limit, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        conn.execute(
            "UPDATE ai_settings SET monthly_limit_usd = %s, warn_percent = %s",
            (body.monthly_limit_usd, body.warn_percent),
        )
        amount = body.monthly_limit_usd
        return {"ok": True}, "không giới hạn" if amount is None else f"{amount} USD"

    return _change(who, "limit_ai", work)


@router.delete(f"{API}/configs/{{config_id}}")
def delete(config_id: UUID, who: Admin = Depends(current_owner)) -> dict:
    def work(conn):
        state, cfg = _state(conn), _config(conn, str(config_id))
        if str(config_id) in (state["active"], state["backup"]):
            raise ValueError("Cấu hình này đang được dùng hoặc đang làm dự phòng, chưa xóa được.")
        conn.execute("DELETE FROM ai_configs WHERE id = %s", (config_id,))
        conn.execute("UPDATE ai_settings SET previous = NULL WHERE previous = %s", (str(config_id),))
        return {"ok": True}, ai.label_of(cfg)

    return _change(who, "delete_ai", work)
