# ADR 0006: Mô hình phát triển

- **Trạng thái:** Đề xuất
- **Ngày:** 2026-12-21
- **Người quyết định:** _(chưa ghi)_

## Bối cảnh

Dự án có nhiều điều chưa chắc (lĩnh vực, khách hàng, mô hình AI phù hợp), nhóm nhỏ hoặc một người, và là sản phẩm AI pháp lý nên một câu trả lời sai có thể gây hậu quả. Cần một mô hình phát triển đủ nhẹ để linh hoạt nhưng đủ chặt để kiểm soát chất lượng và rủi ro.

## Các lựa chọn đã cân nhắc

1. **Thác nước (thiết kế đầy đủ rồi mới làm):** quá cứng khi yêu cầu còn thay đổi; phản hồi từ khách đến muộn.
2. **Scrum đầy đủ:** có cấu trúc tốt nhưng nhiều nghi lễ (họp hằng ngày, sprint planning, review, retro) là gánh nặng cho nhóm nhỏ.
3. **Làm tự do, không quy trình:** nhanh lúc đầu nhưng dễ mất kiểm soát chất lượng và khó phối hợp.
4. **Agile lặp ngắn kiểu Scrumban + phát triển dựa trên đánh giá + cổng go/no-go.**

## Quyết định

Chọn phương án 4.

- Vòng 1–2 tuần, bảng Kanban có giới hạn việc đang làm.
- Mọi thay đổi ảnh hưởng chất lượng phải qua bộ đánh giá không hồi quy (eval-driven).
- Bốn cổng go/no-go không bỏ qua được: cho người ngoài thử, thương mại hóa, mở thêm lĩnh vực, phát hành từng bản (`docs/03` mục 0.1).
- Có quy trình riêng cho spike, hotfix và sự cố dữ liệu luật sai.

## Hệ quả

- Cần duy trì bộ đánh giá và bộ câu hỏi chuẩn như một phần của sản phẩm, không phải việc làm thêm.
- Các cổng có thể làm chậm việc ra mắt; đổi lại giảm rủi ro pháp lý. Nếu muốn đổi, phải ghi ADR mới.
- Khi nhóm lớn hơn, có thể chuyển dần sang Scrum đầy đủ; xem xét lại khi có từ 4 người làm việc cùng lúc.
