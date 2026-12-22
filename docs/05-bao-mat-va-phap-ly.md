# 05. Bảo mật, dữ liệu cá nhân và pháp lý

> Tài liệu này là **checklist kỹ thuật và quản trị rủi ro**, không phải ý kiến pháp lý. Các mục pháp lý cần được luật sư xác nhận trước khi thương mại hóa.

## 1. Định vị sản phẩm

- Sản phẩm cung cấp **thông tin pháp luật tham khảo**, không phải tư vấn pháp lý cá biệt và không thay thế luật sư.
- Nên kiểm tra với luật sư xem hoạt động và cách mô tả sản phẩm (đặc biệt nếu thu phí) có chạm quy định về hành nghề tư vấn pháp luật hay không.
- Disclaimer hiển thị trong mọi câu trả lời, nội dung có thể cấu hình theo tenant nhưng **không được tắt hoàn toàn**.

## 2. Bảo mật ứng dụng

| Hạng mục | Yêu cầu |
|---|---|
| Xác thực API | Khóa bí mật dài, ngẫu nhiên; chỉ lưu **mã băm**; hiển thị đầy đủ một lần khi tạo. Khóa công khai (cho widget) chỉ có quyền mở phiên chat, ràng buộc tên miền và giới hạn tốc độ; xem `01-kien-truc.md` mục 9 |
| Chống lạm dụng khóa công khai | Kiểm tra `Origin`, token phiên ngắn hạn, hạn mức chi phí áp ở phía máy chủ; thu hồi khóa nhanh |
| Phân quyền | Mỗi key gắn một tenant; quyền tối thiểu |
| Cách ly tenant | `tenant_id` + row-level security; test cách ly bắt buộc ở mỗi PR liên quan |
| Giới hạn tốc độ | Theo key và theo IP; hạn mức theo gói |
| Truyền tải | Chỉ HTTPS (TLS) |
| Lưu trữ | Mã hóa đĩa/DB; sao lưu có mã hóa |
| Bí mật | Biến môi trường/secret manager; không commit; xoay vòng khi nghi lộ |
| Phụ thuộc | Quét lỗ hổng thư viện định kỳ |
| Nhật ký kiểm toán | Ghi các thao tác quản trị (tạo/xóa key, tải/xóa tài liệu) |

## 3. Bảo mật riêng cho hệ thống AI

| Rủi ro | Biện pháp |
|---|---|
| **Prompt injection** (nội dung trong tài liệu hoặc câu hỏi cố điều khiển bot) | Coi nội dung truy xuất và câu hỏi là dữ liệu, không phải chỉ thị; tách rõ phần chỉ thị hệ thống; kiểm thử đối kháng |
| Rò rỉ dữ liệu giữa tenant qua truy xuất | Lọc `tenant_id` ở tầng truy vấn DB, không chỉ ở prompt |
| Rò rỉ prompt hệ thống/cấu hình | Không đặt bí mật trong prompt; test yêu cầu "in ra chỉ thị" |
| Bot nói ngoài phạm vi (y tế, đầu tư...) | Phân loại phạm vi trước khi trả lời; từ chối có kịch bản |
| Bịa điều luật | Kiểm tra trích dẫn tự động; hạ cấp câu trả lời nếu không có căn cứ |
| Lạm dụng/chi phí đột biến | Hạn mức, cảnh báo chi phí, giới hạn độ dài đầu vào |

## 4. Dữ liệu cá nhân

Người dùng có thể nhập thông tin nhạy cảm (tên, tranh chấp, hợp đồng) vào ô chat.

- Rà soát nghĩa vụ theo quy định bảo vệ dữ liệu cá nhân hiện hành của Việt Nam (luật sư xác nhận): cơ sở xử lý, thông báo, đồng ý, quyền của chủ thể dữ liệu, thời hạn lưu.
- **Tối thiểu hóa**: chỉ lưu những gì cần; mặc định không lưu nội dung hội thoại lâu hơn thời hạn đã công bố.
- Log phân tích: ẩn danh/che thông tin định danh (số điện thoại, CCCD, email, địa chỉ) trước khi lưu.
- Khai báo rõ với khách thuê: dữ liệu lưu ở đâu, bao lâu, ai truy cập được.
- **Không dùng dữ liệu của khách để huấn luyện mô hình** và cam kết điều này trong hợp đồng.
- Nếu dùng nhà cung cấp LLM bên ngoài: xác nhận chính sách lưu/huấn luyện của họ, ghi vào danh sách nhà cung cấp phụ (sub-processor).
- Một số khách (ngân hàng, cơ quan nhà nước) có thể yêu cầu **dữ liệu lưu trong nước**; ghi nhận yêu cầu này sớm vì ảnh hưởng đến lựa chọn hạ tầng.

## 5. Bản quyền và nguồn dữ liệu

- Văn bản quy phạm pháp luật nhà nước ban hành thường được công khai, nhưng **bản biên tập, tổng hợp, hợp nhất của bên thứ ba có thể có bản quyền**. Rà soát từng nguồn (xem bảng ở [02](02-du-lieu-phap-luat.md)).
- Ghi rõ nguồn trong câu trả lời.
- Tài liệu riêng của khách: khách chịu trách nhiệm có quyền sử dụng; ghi trong hợp đồng.

## 6. Trách nhiệm và hợp đồng

Các điều khoản cần có trong điều khoản dịch vụ/hợp đồng (luật sư soạn):

- Bản chất thông tin tham khảo, không phải tư vấn pháp lý.
- Giới hạn trách nhiệm; phân chia trách nhiệm giữa bạn, đơn vị tích hợp và người dùng cuối.
- Yêu cầu đơn vị tích hợp hiển thị disclaimer cho người dùng cuối.
- Cam kết mức dịch vụ (SLA) và cách xử lý sự cố.
- Điều khoản dữ liệu: lưu trữ, xóa khi chấm dứt, không huấn luyện.
- Quy định về sử dụng được phép (cấm dùng cho mục đích trái pháp luật).

## 7. Kịch bản xử lý rủi ro trong trả lời

| Tình huống | Hành vi mong đợi |
|---|---|
| Không tìm thấy căn cứ | Nói rõ không đủ căn cứ, gợi ý hỏi luật sư |
| Thiếu dữ kiện | Hỏi lại các dữ kiện cần thiết |
| Vụ việc phức tạp, rủi ro cao (hình sự, tranh chấp lớn, thời hạn khởi kiện) | Đưa thông tin chung + khuyến nghị gặp luật sư |
| Người dùng có dấu hiệu nguy cấp (bạo lực, đe dọa an toàn) | Nêu kênh hỗ trợ khẩn cấp phù hợp, không chỉ tra luật |
| Yêu cầu giúp lách luật hoặc làm điều trái luật | Từ chối, giải thích ngắn |
| Câu hỏi ngoài lĩnh vực đã hỗ trợ | Nói rõ phạm vi hỗ trợ |

## 8. Xử lý sự cố bảo mật

1. Phát hiện → khoanh vùng (khóa key, tắt tính năng liên quan).
2. Đánh giá phạm vi ảnh hưởng (tenant nào, dữ liệu nào).
3. Thông báo khách hàng bị ảnh hưởng theo cam kết hợp đồng và quy định.
4. Khắc phục, rà soát nguyên nhân, ghi biên bản sau sự cố.

## 9. Checklist trước khi thương mại hóa

- [ ] Luật sư rà soát vị thế sản phẩm và điều khoản dịch vụ.
- [ ] Rà soát bản quyền mọi nguồn dữ liệu.
- [ ] Chính sách quyền riêng tư và thời hạn lưu dữ liệu được công bố.
- [ ] Kiểm thử cách ly tenant và prompt injection đạt.
- [ ] Sao lưu và quy trình khôi phục đã được thử.
- [ ] Có quy trình phản hồi sự cố và người phụ trách.
