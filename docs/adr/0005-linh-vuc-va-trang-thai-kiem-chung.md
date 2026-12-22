# ADR 0005: Nạp dữ liệu chung, mở theo lĩnh vực đã kiểm chứng

- **Trạng thái:** Đề xuất
- **Ngày:** 2026-12-20
- **Người quyết định:** _(chưa ghi)_

## Bối cảnh

Có thể nạp dữ liệu luật của nhiều lĩnh vực vào cùng một kho. Câu hỏi là mở cho khách những lĩnh vực nào và khi nào. Nạp dữ liệu tốn ít công hơn nhiều so với kiểm chứng chất lượng: kiểm chứng cần bộ câu hỏi chuẩn, luật sư soát và đạt ngưỡng đánh giá. Một lĩnh vực chưa ai kiểm mà bot vẫn trả lời tự tin là rủi ro lớn nhất của sản phẩm pháp lý.

## Các lựa chọn đã cân nhắc

1. **Chỉ một lĩnh vực cố định, nạp riêng**: dễ kiểm soát nhưng phải làm lại khi có khách cần lĩnh vực khác.
2. **Nạp tất cả và mở tất cả ngay**: nhanh nhưng không đo được chất lượng, truy xuất dễ nhiễu, kỳ vọng của khách quá rộng, rủi ro pháp lý cao ở lĩnh vực nhạy cảm.
3. **Nạp chung; khách chọn lĩnh vực; chỉ lĩnh vực `verified` được chọn bình thường, `experimental` hiển thị kèm cảnh báo, còn lại ẩn.**

## Quyết định

Chọn phương án 3.

- Một kho luật chung, mỗi đoạn có nhãn `field` (một hoặc nhiều).
- Mỗi lĩnh vực có trạng thái `not_available` / `experimental` / `verified`.
- Điều kiện lên `verified`: bộ câu hỏi chuẩn tối thiểu 50 câu đủ các loại, luật sư xác nhận, đạt ngưỡng đánh giá, bước phân loại lĩnh vực đạt mục tiêu (`04` mục 7.1). Khi dữ liệu hoặc mô hình đổi lớn mà không đạt, lĩnh vực bị hạ về `experimental`.
- Giao diện chọn lĩnh vực có vài **gợi ý chọn nhanh** (ví dụ "Nhân sự: lao động + BHXH + thuế TNCN"). Bấm gợi ý thì tự chọn sẵn các lĩnh vực tương ứng, khách vẫn thêm bớt được. Gợi ý chỉ là cấu hình giao diện; dữ liệu và truy xuất chỉ dùng danh sách lĩnh vực đã bật.
- Truy xuất chỉ lọc trong lĩnh vực tenant đã bật; câu hỏi ngoài phạm vi được bot nói rõ và gợi ý chuyển người thật.
- MVP chỉ mở **vài lĩnh vực đầu tiên**; cơ chế lọc theo lĩnh vực thiết kế từ đầu.
- Thứ tự mở thêm lĩnh vực do nhu cầu của khách thật quyết định, và chỉ khi có người chuyên môn xác nhận.

## Hệ quả

- Thêm lĩnh vực cho khách đã có dữ liệu thì có hiệu lực ngay, không cần nạp lại.
- Cần bước phân loại lĩnh vực ở đầu luồng xử lý và bộ câu hỏi thử riêng cho bước này; phân loại sai làm lọc sai.
- Có thể tính giá theo số lĩnh vực hoặc theo bậc; đây là quyết định thương mại, tách khỏi thiết kế dữ liệu.
- Cần quản lý danh mục lĩnh vực và trạng thái kiểm chứng như dữ liệu có phiên bản và nhật ký; gợi ý chọn nhanh quản lý như cấu hình giao diện đơn giản.
- Cần phân công người chịu trách nhiệm xác nhận từng lĩnh vực (xem `docs/08`).
