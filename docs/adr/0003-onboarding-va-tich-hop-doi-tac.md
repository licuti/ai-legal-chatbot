# ADR 0003: Onboarding đối tác và cách tích hợp

- **Trạng thái:** Đề xuất
- **Ngày:** 2026-12-20
- **Người quyết định:** _(chưa ghi)_

## Bối cảnh

Nền tảng phục vụ nhiều đơn vị thuê. Cần quyết định: đối tác đăng ký thế nào, tích hợp vào web của họ ra sao, người dùng cuối có đăng nhập không, và khóa truy cập được bảo vệ thế nào khi một phần phải nằm trong mã web công khai.

## Các lựa chọn đã cân nhắc

**Cách tích hợp**
1. Chỉ REST API: bảo mật tốt nhất, nhưng đối tác nào cũng phải có lập trình viên và tự làm giao diện.
2. **Widget nhúng là chính, REST API cho nhu cầu nâng cao**: đa số khách dán một đoạn mã là xong; khách lớn vẫn có API.
3. iframe: nhúng đơn giản nhưng khó tùy biến, vướng giới hạn khung hình và cookie của trình duyệt.

**Người dùng cuối**
1. Bắt đăng nhập: tăng ma sát, tăng nghĩa vụ dữ liệu cá nhân, không cần thiết cho hỏi đáp thông tin.
2. **Ẩn danh, dùng mã phiên**: ít ma sát, ít dữ liệu cá nhân.

**Khóa truy cập cho widget**
1. Một khóa duy nhất: khóa đặt trong mã web sẽ bị lộ, dùng được ở mọi nơi.
2. **Hai loại khóa**: khóa công khai (quyền hẹp, ràng buộc tên miền và giới hạn tốc độ) và khóa bí mật (quyền đầy đủ, chỉ ở backend).

**Đăng ký đối tác**
1. Tự đăng ký ngay từ đầu: tốn công xây khi chưa có ai dùng.
2. **Thủ công trước, tự đăng ký sau** khi có nhu cầu thật.

## Quyết định

- Widget nhúng làm cách tích hợp chính; REST API cho nhu cầu nâng cao; iframe hoãn lại.
- Người dùng cuối **ẩn danh**; `session_id` do widget sinh; `user_ref` tùy chọn.
- Dùng **hai loại khóa** (`pk_`, `sk_`). Widget đổi khóa công khai và `Origin` lấy **token phiên ngắn hạn** qua `POST /v1/widget/session`, sau đó dùng token để chat.
- Onboarding **thủ công ở GĐ2**, dashboard và tự đăng ký ở GĐ3, thanh toán ở GĐ4.
- Đăng nhập dashboard của đối tác dùng dịch vụ xác thực có sẵn thay vì tự viết.

## Hệ quả

- Mọi hạn mức chi phí phải áp ở phía máy chủ, vì `Origin` không phải rào chắn tuyệt đối.
- Cần xây và bảo trì `widget.js` (Shadow DOM, CSP, nhẹ, tải bất đồng bộ).
- Không có thống kê theo từng người dùng cuối thật; chỉ theo phiên và theo `user_ref` nếu đối tác truyền.
- Phải bắt đối tác đồng ý hiển thị disclaimer cho người dùng cuối khi đăng ký (xem `docs/05-bao-mat-va-phap-ly.md`).
- Xem xét lại nếu có khách yêu cầu định danh người dùng cuối, hoặc nếu bị lạm dụng khóa công khai nghiêm trọng.
