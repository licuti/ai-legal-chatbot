"""Gói dịch vụ hiển thị trên trang giới thiệu và trang quản trị. Sửa tên, mô tả, giá tại đây.

Tên và giá hiện là SỐ MẪU, chưa chốt (docs/00, câu hỏi mở). Khi chốt: sửa giá rồi đặt
PRICES_PROVISIONAL = False để giao diện bỏ dòng "Giá tạm tính".
`price_vnd_month` là None thì giao diện ghi "Liên hệ báo giá".
Hạn mức câu hỏi mỗi ngày đặt bằng PLAN_*_DAILY_LIMIT (app/config.py); việc chặn nằm ở app/quota.py.
"""

from __future__ import annotations

from app.config import Settings

DEFAULT_PLAN = "trial"
PRICES_PROVISIONAL = True

PLANS: list[dict] = [
    {"code": "trial", "name": "Dùng thử", "price_vnd_month": 0,
     "summary": "Chạy thử trên trang web của bạn trước khi quyết định.",
     "features": ["Khung chat trên trang web của bạn", "Các lĩnh vực đang mở", "Thống kê sử dụng"]},
    {"code": "widget", "name": "Cơ bản", "price_vnd_month": 990_000,
     "summary": "Cho trang web muốn trả lời khách ngay, không cần lập trình viên.",
     "features": ["Mọi thứ trong bản dùng thử", "Phong thái và lời chào riêng",
                  "Chuyển khách cho người tư vấn"]},
    {"code": "api", "name": "Chuyên nghiệp", "price_vnd_month": 2_490_000,
     "summary": "Cho phần mềm nhân sự và hệ thống nội bộ cần tích hợp sâu.",
     "features": ["Mọi thứ trong gói Cơ bản", "Gọi API từ máy chủ của bạn", "Trả lời dạng luồng"]},
]
PLAN_CODES = {p["code"] for p in PLANS}
PAID_CODES = PLAN_CODES - {DEFAULT_PLAN}
PLAN_NAMES = {p["code"]: p["name"] for p in PLANS}

# Tính năng máy chủ chặn theo gói -> các gói được dùng.
CUSTOM_VOICE = "custom_voice"  # phong thái, câu miễn trừ, kênh chuyển người tư vấn
SERVER_API = "server_api"  # /v1/chat và /v1/chat/stream bằng khóa sk_
FEATURE_PLANS: dict[str, tuple[str, ...]] = {CUSTOM_VOICE: ("widget", "api"), SERVER_API: ("api",)}


def known_plan(code: str) -> str:
    """Mã gói lạ trong CSDL thì coi như gói thấp nhất."""
    return code if code in PLAN_CODES else DEFAULT_PLAN


def daily_limit(plan: str, settings: Settings) -> int:
    return {"trial": settings.plan_trial_daily_limit, "widget": settings.plan_widget_daily_limit,
            "api": settings.plan_api_daily_limit}[known_plan(plan)]


def has_feature(plan: str, feature: str) -> bool:
    return known_plan(plan) in FEATURE_PLANS[feature]


def public_plans(settings: Settings) -> list[dict]:
    """Danh sách gói kèm hạn mức đang áp, cho trang giới thiệu và trang đối tác."""
    return [{**p, "daily_questions": daily_limit(p["code"], settings)} for p in PLANS]
