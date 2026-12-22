# ADR 0004: Một kho luật chung; tenant chỉ tùy biến phong thái và lĩnh vực

- **Trạng thái:** Đề xuất (thay thế bản nháp trước, vốn cho phép "quy tắc nghiệp vụ" tự do)
- **Ngày:** 2026-12-20
- **Người quyết định:** _(chưa ghi)_

## Bối cảnh

Mỗi đối tác muốn bot tư vấn khác nhau. Cần xác định phần nào được phép khác nhau và bên nào cài đặt, sao cho không làm sai lệch nội dung pháp lý và không kéo rủi ro về cho nền tảng.

Nhận xét then chốt: **pháp luật chỉ có một bản**. Các công ty không có "luật riêng"; họ chỉ khác nhau ở cách muốn bot nói và lĩnh vực cần tư vấn.

## Các lựa chọn đã cân nhắc

1. **Nền tảng cài đặt hết cho từng khách**: kiểm soát chất lượng tốt nhưng không mở rộng được.
2. **Đối tác tự cấu hình hoàn toàn, kể cả chỉ thị hệ thống và quy tắc nghiệp vụ tự do**: linh hoạt nhưng đối tác có thể tắt disclaimer, bỏ trích dẫn hoặc điều khiển bot theo hướng làm sai lệch nội dung pháp lý; dễ bị prompt injection qua cấu hình.
3. **Một kho luật chung chỉ đọc; tenant chỉ tùy biến phong thái, lĩnh vực, tài liệu nội bộ (tùy chọn) và đường chuyển người thật; lõi nền tảng không ghi đè được.**

## Quyết định

Chọn phương án 3.

- **Một kho luật duy nhất, dùng chung, chỉ đọc.** Không tenant nào sửa, thêm, ẩn hay ghi đè nội dung luật.
- Tenant tùy biến: phong thái (tên bot, giọng điệu, lời chào, giao diện, cách diễn đạt disclaimer), lĩnh vực đã bật, tài liệu nội bộ tùy chọn, đường chuyển sang người thật.
- **Không có lớp "quy tắc nghiệp vụ" tự do.** Muốn chặn một chủ đề thì tắt lĩnh vực.
- Prompt ghép ba lớp: lõi nền tảng (không ghi đè) > mẫu phong thái > cấu hình tenant.
- Tài liệu nội bộ là nguồn riêng, không phải luật: khi trích phải ghi rõ loại nguồn; khi trái luật thì luật được ưu tiên và bot cảnh báo.
- Cấu hình có phiên bản, chỉ `active` sau khi chạy bộ câu hỏi lõi và bộ riêng của tenant không hồi quy; có nhật ký kiểm toán.
- Tinh chỉnh chất lượng sâu là dịch vụ cài đặt trả phí do nền tảng thực hiện.

## Hệ quả

- Thiết kế đơn giản hơn bản trước, ít bề mặt tấn công hơn.
- Cần xây cơ chế ghép prompt ba lớp, kiểm tra đầu vào cấu hình (độ dài, nội dung cố điều khiển bot).
- Cần phân biệt rõ trích dẫn nguồn luật và nguồn nội bộ ở cả dữ liệu, giao diện lẫn định dạng trả lời.
- Bộ câu hỏi thử riêng của tenant chỉ cần khi họ có tài liệu nội bộ.
- Xem xét lại nếu có khách yêu cầu điều chỉnh sâu hơn mà phong thái và lĩnh vực không đáp ứng được.
- Lĩnh vực và trạng thái kiểm chứng: xem [ADR 0005](0005-linh-vuc-va-trang-thai-kiem-chung.md).
