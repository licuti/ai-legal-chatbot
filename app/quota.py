"""Hạn mức câu hỏi mỗi ngày và tính năng theo gói, áp ở máy chủ cho cả widget lẫn API.

Đây là lớp chặn chính chống dùng ké khóa pk_: dù kẻ gọi giả Origin, đổi phiên hay đổi địa chỉ mạng, tổng số
câu của một tenant trong ngày không vượt hạn mức của gói. Đếm trước khi gọi AI nên câu lỗi cũng tính.
Ngày tính theo giờ Việt Nam (app/ratelimit.py).
"""

from __future__ import annotations

from app.config import Settings
from app.errors import ApiError
from app.plans import FEATURE_PLANS, PLAN_NAMES, daily_limit, has_feature, known_plan
from app.ratelimit import DAY_SECONDS, RateLimiter


def _key(tenant_id: str) -> str:
    return f"quota:{tenant_id}"


def require_feature(plan: str, feature: str, what: str) -> None:
    if has_feature(plan, feature):
        return
    needed = " hoặc ".join(PLAN_NAMES[code] for code in FEATURE_PLANS[feature])
    raise ApiError(403, "plan_feature_locked",
                   f"{what} chỉ có trong gói {needed}. Bạn đang dùng gói {PLAN_NAMES[known_plan(plan)]}.")


def spend_question(limiter: RateLimiter, settings: Settings, tenant_id: str, plan: str, *,
                   end_user: bool) -> None:
    """Trừ một lượt hỏi trong ngày. `end_user`: người đọc lỗi là khách trên web, không cần biết về gói."""
    limit = daily_limit(plan, settings)
    allowed, retry_after = limiter.hit(_key(tenant_id), limit, DAY_SECONDS)
    if allowed:
        return
    message = ("Hộp hỏi đáp đã hết lượt trả lời hôm nay. Mai bạn hỏi tiếp được." if end_user else
               f"Đã dùng hết {limit} câu hỏi hôm nay của gói {PLAN_NAMES[known_plan(plan)]}. "
               "Hạn mức tính lại từ 0 giờ (giờ Việt Nam).")
    raise ApiError(429, "daily_quota_reached", message, headers={"Retry-After": str(retry_after)})


def questions_today(limiter: RateLimiter, settings: Settings, tenant_id: str, plan: str) -> dict:
    limit = daily_limit(plan, settings)
    return {"used": min(limiter.count(_key(tenant_id), DAY_SECONDS), limit), "limit": limit}
