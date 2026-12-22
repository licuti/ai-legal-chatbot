"""Câu hỏi gợi ý hiển thị khi mở widget, theo lĩnh vực tenant đã bật.

Chỉ là lối tắt trên giao diện (docs/00 mục 5.1). Tenant ghi đè bằng thuộc tính `data-suggestions` của widget.
"""

from __future__ import annotations

MAX_SUGGESTIONS = 4

_BY_FIELD = {
    "lao_dong": (
        "Người lao động được nghỉ hằng năm bao nhiêu ngày?",
        "Thời gian thử việc tối đa là bao lâu?",
        "Làm thêm giờ được trả lương như thế nào?",
    ),
    "bao_hiem_xa_hoi": (
        "Điều kiện hưởng chế độ thai sản là gì?",
        "Ai phải tham gia bảo hiểm xã hội bắt buộc?",
        "Điều kiện hưởng lương hưu là gì?",
    ),
}


def suggestions_for(fields: list[str]) -> list[str]:
    """Lấy xen kẽ giữa các lĩnh vực để lĩnh vực nào cũng có mặt."""
    lists = [_BY_FIELD[f] for f in fields if f in _BY_FIELD]
    picked = [qs[i] for i in range(max(map(len, lists), default=0)) for qs in lists if i < len(qs)]
    return picked[:MAX_SUGGESTIONS]
