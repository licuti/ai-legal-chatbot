# ADR 0013: Chủ hệ thống đổi nhà cung cấp AI trong trang /admin

- Trạng thái: Chấp nhận (Licuti đồng ý ngày 2026-12-23)
- Ngày: 2026-12-23
- Liên quan: ADR 0004 (tùy biến theo tenant), rủi ro E1 ở docs/08

## Quyết định

1. **Một cấu hình chung cho mọi khách.** Chưa chọn riêng theo khách. `LLM_*` trong `.env` là cấu hình gốc, luôn quay
   về được.
2. **Ba kiểu kết nối:** API Messages của Anthropic, Chat Completions của OpenAI, và dịch vụ tương thích OpenAI (Google
   và "Khác"). Danh sách mô hình hỏi thẳng nhà cung cấp, không ghi cứng trong mã.
3. **Cấu hình đã lưu không sửa được.** Muốn đổi thì tạo bản mới từ bản cũ, để kết quả kiểm tra luôn đúng với thứ đang
   chạy.
4. **Phải đạt bộ câu hỏi mẫu mới áp dụng được** (`app/ai_check.py`): 11 câu luật chấm theo Điều được dẫn và con số phải
   nêu, đúng ít nhất 80%; 2 câu đưa nguồn không liên quan, phải nói là chưa đủ căn cứ. Chấm bằng luật cố định, không
   dùng AI để chấm AI. "Quay lại" không đòi kiểm tra vì đó là lối thoát khi có sự cố.
5. **Khóa API mã hóa bằng Fernet**, khóa mã hóa suy ra từ `APP_SECRET_KEY` (HKDF). Không trả khóa về trình duyệt, chỉ 4
   ký tự cuối. Khóa cũ chỉ dùng lại được cho đúng địa chỉ cũ, nên không ai đổi địa chỉ để lấy khóa ra. Vai trò
   `legal_app` không đọc được các bảng này.
6. **Dự phòng:** bên chính lỗi trước khi phát chữ nào thì gọi bên dự phòng. Đã phát dở thì báo lỗi, không nối câu của
   hai mô hình. Lỗi 3 lần liền thì bỏ qua bên chính 60 giây.
7. **Giới hạn chi phí tháng** tính theo token nhà cung cấp báo và đơn giá chủ hệ thống nhập. Tới giới hạn thì ngừng gọi
   AI. Không có đơn giá thì giới hạn không có tác dụng, trang có cảnh báo.
8. **Không cho sửa chỉ dẫn** buộc bot trả lời có căn cứ ở trang này.

## Giới hạn

- Đổi `APP_SECRET_KEY` thì phải nhập lại khóa API (và cấp lại mọi khóa của khách).
- Dùng dịch vụ của công ty khác là đổi nơi nhận câu hỏi của khách: phải cập nhật trang điều khoản. Trang chỉ nhắc.
- Tổng chi phí được nhớ tạm 10 giây, nên có thể vượt giới hạn vài câu.
- Dịch vụ không báo số token thì hệ thống ước tính (3 ký tự một token).
- Đáp án của bộ câu hỏi mẫu chưa được luật sư soát.
