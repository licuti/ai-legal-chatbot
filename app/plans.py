"""Gói dịch vụ hiển thị trên trang giới thiệu và trang quản trị. Sửa tên, mô tả, giá tại đây.

`price_vnd_month` là None thì giao diện ghi "Liên hệ báo giá": mô hình giá chưa chốt (docs/00, câu hỏi mở).
Hạn mức theo gói chưa được áp ở máy chủ, nên không ghi con số hạn mức vào mô tả.
"""

from __future__ import annotations

DEFAULT_PLAN = "trial"

PLANS: list[dict] = [
    {"code": "trial", "name": "Dùng thử", "price_vnd_month": 0,
     "summary": "Chạy thử trên trang web của bạn trước khi quyết định.",
     "features": ["Widget trên trang web của bạn", "Các lĩnh vực đang mở", "Thống kê sử dụng"]},
    {"code": "widget", "name": "Widget", "price_vnd_month": None,
     "summary": "Cho trang web muốn trả lời khách ngay, không cần lập trình viên.",
     "features": ["Mọi thứ trong bản dùng thử", "Phong thái và lời chào riêng",
                  "Chuyển khách cho người tư vấn"]},
    {"code": "api", "name": "Widget và API", "price_vnd_month": None,
     "summary": "Cho phần mềm nhân sự và hệ thống nội bộ cần tích hợp sâu.",
     "features": ["Mọi thứ trong gói Widget", "Gọi API từ máy chủ của bạn", "Trả lời dạng luồng"]},
]
PLAN_CODES = {p["code"] for p in PLANS}
PAID_CODES = PLAN_CODES - {DEFAULT_PLAN}
