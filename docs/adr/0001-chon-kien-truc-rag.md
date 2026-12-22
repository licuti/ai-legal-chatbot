# ADR 0001: Dùng RAG thay vì huấn luyện/fine-tune mô hình

- **Trạng thái:** Đề xuất
- **Ngày:** 2026-12-20
- **Người quyết định:** _(chưa ghi)_

## Bối cảnh

Hệ thống phải trả lời câu hỏi pháp luật Việt Nam, có thể kiểm chứng, và theo kịp việc luật thay đổi. Mô hình ngôn ngữ có sẵn không biết luật mới và có thể bịa điều luật.

## Các lựa chọn đã cân nhắc

1. **RAG (truy xuất rồi sinh)**: nạp văn bản vào kho, truy xuất đoạn liên quan, mô hình trả lời dựa trên đó.
   - Ưu: có trích dẫn kiểm chứng được; cập nhật luật chỉ cần nạp lại phần thay đổi; kho riêng cho từng tenant; không phải huấn luyện.
   - Nhược: chất lượng phụ thuộc mạnh vào tách văn bản và truy xuất; thêm độ trễ.
2. **Fine-tune mô hình trên văn bản luật**:
   - Ưu: có thể cải thiện văn phong, cách lập luận.
   - Nhược: tốn kém; khó cập nhật khi luật đổi; không cho trích dẫn đáng tin; khó cách ly dữ liệu từng tenant.
3. **Chỉ dùng mô hình sẵn có, không có kho dữ liệu**:
   - Nhược: không đáp ứng yêu cầu kiểm chứng và hiệu lực.

## Quyết định

Chọn **RAG** làm kiến trúc nền. Fine-tune chỉ được xem xét sau này cho phong cách trả lời, và khi đó vẫn chạy trên nền RAG.

## Hệ quả

- Đầu tư lớn vào chất lượng dữ liệu, bộ tách Điều/Khoản, truy xuất hybrid và quản lý hiệu lực.
- Cần bộ đánh giá riêng cho khâu truy xuất.
- Xem xét lại nếu truy xuất không đạt chất lượng dù đã tối ưu, hoặc nếu có yêu cầu nghiệp vụ mà RAG không đáp ứng được.
