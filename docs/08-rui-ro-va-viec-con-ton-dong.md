# 08. Rủi ro và việc còn tồn đọng

Danh sách các vấn đề đã nhận diện nhưng chưa giải quyết xong. Cập nhật cuối mỗi vòng phát triển. Khi một mục được quyết định, ghi kết quả (hoặc đường dẫn đến ADR) và chuyển trạng thái.

**Trạng thái:** `Mở` · `Đang làm` · `Đã quyết` · `Hoãn`
**Ưu tiên:** P1 (ảnh hưởng độ đúng hoặc rủi ro pháp lý, làm trước khi cho khách dùng) · P2 (trước khi thương mại hóa) · P3 (khi mở rộng)

## A. Chất lượng câu trả lời

| # | Vấn đề | Ưu tiên | Hướng xử lý | Tài liệu liên quan | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|---|
| A1 | Thứ bậc và xung đột giữa các văn bản (luật, nghị định, thông tư; văn bản mới và chuyên ngành) | P1 | Quy tắc chọn văn bản trong metadata và prompt; khi có xung đột phải nêu rõ | `02` mục 3.2 | | Mở |
| A2 | Hỏi theo thời điểm xảy ra sự việc (luật tại thời điểm X) | P1 | Tham số `as_of`; lọc hiệu lực theo ngày | `02` mục 3.1, `01` mục 3 | | Mở |
| A3 | Tiếng Việt thực tế: không dấu, viết tắt, từ đời thường | P1 | Chuẩn hóa câu hỏi; thêm câu hỏi kiểu này vào bộ chuẩn | `01` mục 3, `04` mục 1 | | Mở |
| A4 | Nguồn ngoài văn bản luật: công văn hướng dẫn, án lệ, văn bản địa phương | P2 | Quyết định phạm vi nguồn; nếu không nạp thì bot nêu rõ giới hạn | `02` mục 3.3 | | Mở |
| A5 | Hội thoại nhiều lượt: nhớ ngữ cảnh, giới hạn độ dài, đổi chủ đề | P2 | Client gửi 3 lượt gần nhất, viết lại câu hỏi nối tiếp; đo bằng `eval.conversation` | ADR 0011 | | Đã làm, cần thử với người dùng thật |
| A6 | Tải file lên để hỏi (hợp đồng, quyết định sa thải) | P3 | Cân nhắc sau khi có khách; làm tăng rủi ro dữ liệu cá nhân | `05` mục 4 | | Hoãn |
| A7 | Bước phân loại câu hỏi vào lĩnh vực (lọc sai làm truy xuất sai) | P1 | Xây bước phân loại; bộ câu hỏi thử riêng; đo tỷ lệ lọc nhầm | `01` mục 10.5, `04` mục 7.2 | | Mở |
| A8 | Danh mục lĩnh vực, gợi ý chọn nhanh và ngưỡng kiểm chứng; chọn các lĩnh vực đầu tiên | P1 | Chốt lĩnh vực đầu tiên sau phỏng vấn khách; ghi ngưỡng | `02` mục 3.4, ADR 0005 | | Đã quyết (tạm thời, xem `00` mục 5.2; xác nhận sau D1) |
| A9 | Tài liệu nội bộ của khách trái luật: cách bot phát hiện và cảnh báo | P2 | Quy tắc "luật thắng nội quy"; bộ câu hỏi thử | `02` mục 5, `01` mục 10.6 | | Mở |

## B. Luồng sản phẩm

| # | Vấn đề | Ưu tiên | Hướng xử lý | Tài liệu liên quan | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|---|
| B1 | Chuyển sang người thật (luật sư hoặc bộ phận của đối tác) | P1 | Trạng thái `handoff_recommended`; đối tác cấu hình kênh chuyển; xem xét kết nối luật sư như dịch vụ trả phí | `01` mục 6 và 10 | | Mở |
| B2 | Kiểm duyệt đầu vào: tục tĩu, đe dọa, nội dung ngoài phạm vi, người dùng đang gặp nguy hiểm | P2 | Bước phân loại trước khi trả lời; kịch bản riêng | `05` mục 7 | | Mở |
| B3 | Khả năng truy cập và giao diện di động của widget | P3 | Kiểm thử trên thiết bị thật; chuẩn tiếp cận cơ bản | `01` mục 9.4 | | Mở |

## C. Pháp lý và doanh nghiệp

| # | Vấn đề | Ưu tiên | Hướng xử lý | Tài liệu liên quan | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|---|
| C1 | Quy định hiện hành của Việt Nam về AI và dữ liệu cá nhân (thông báo, đánh giá tác động, nhãn nội dung do AI tạo ra, lưu trữ) | P1 | Luật sư xác nhận nghĩa vụ cụ thể trước khi bán | `05` | | Mở |
| C2 | Rà soát bản quyền và điều khoản các nguồn dữ liệu | P1 | Hoàn thành bảng ở `data/raw/README.md` và `02` mục 1 | `02` | | Mở |
| C3 | Vị thế sản phẩm so với quy định hành nghề tư vấn pháp luật | P1 | Luật sư xác nhận cách mô tả và thu phí | `05` mục 1 | | Mở |
| C4 | Pháp nhân, ngành nghề đăng ký, hóa đơn, thuế, hợp đồng mẫu với đối tác | P2 | Làm trước khi ký khách đầu tiên | | | Mở |
| C5 | Bảo hiểm trách nhiệm nghề nghiệp hoặc sản phẩm | P3 | Cân nhắc khi có khách lớn yêu cầu | | | Hoãn |
| C6 | Sở hữu trí tuệ của cấu hình, mẫu ngành, dữ liệu do nền tảng tạo và tài liệu đối tác tải lên | P2 | Ghi trong điều khoản dịch vụ | `05` mục 6 | | Mở |

## D. Kinh doanh

| # | Vấn đề | Ưu tiên | Hướng xử lý | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|
| D1 | Kiểm chứng nhu cầu: phỏng vấn 8–10 khách tiềm năng (kịch bản ở `docs/09`) | P1 | Làm song song với giai đoạn 1 | | Hoãn (chủ dự án quyết định 2026-12-20; lĩnh vực mở đầu vẫn là giả định chưa kiểm chứng) |
| D2 | Phân tích đối thủ (chatbot pháp lý, sản phẩm tra cứu luật hiện có) | P1 | Bảng so sánh tính năng, giá, điểm khác biệt | | Mở |
| D3 | Mô hình giá và chi phí mỗi câu trả lời | P2 | Tính chi phí thật (LLM, embedding, hạ tầng) trên bộ câu hỏi chuẩn, so với giá bán | | Mở |
| D4 | Hỗ trợ khách và SLA: ai xử lý báo lỗi, báo sai, thời hạn phản hồi | P2 | Quy trình và kênh hỗ trợ | | Mở |

## E. Kỹ thuật

| # | Vấn đề | Ưu tiên | Hướng xử lý | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|
| E1 | Dự phòng khi nhà cung cấp LLM gặp sự cố hoặc đổi giá | P2 | Mô hình dự phòng sau lớp `LLMClient`; cơ chế chuyển đổi và thử định kỳ | | Đã có cơ chế trong /admin (ADR 0013); chưa chọn bên dự phòng |
| E2 | Công cụ cho nhà phát triển: khóa sandbox, SDK mẫu, tài liệu API, trang trạng thái | P2 | Làm cùng giai đoạn 3 | | Mở |

## F. Con người và nguồn lực

| # | Vấn đề | Ưu tiên | Hướng xử lý | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|
| F1 | Luật sư cố vấn: hình thức hợp tác, ai chịu trách nhiệm cuối cùng về nội dung pháp lý | P1 | Chốt trước khi cho khách dùng; dàn ý thỏa thuận ở `docs/10` | | Mở |
| F2 | Người bảo trì dữ liệu luật hằng tuần (công việc không dừng, dễ bị bỏ quên) | P1 | Phân công cụ thể; có lịch và cảnh báo khi job cập nhật không chạy | | Mở |

## Quy tắc cập nhật

- Mỗi vòng phát triển, rà lại bảng này: mục nào đã quyết thì ghi kết quả hoặc đường dẫn ADR.
- Mục P1 còn `Mở` thì **không** cho khách ngoài dùng thật.
- Phát hiện vấn đề mới trong lúc vận hành thì thêm vào đây, không để ở trí nhớ hay tin nhắn.
