# 06. Lộ trình

Nguyên tắc: **tìm khách song song với xây**, và chỉ đầu tư vào phần nền tảng (đa tenant đầy đủ, thanh toán) khi đã có tín hiệu nhu cầu thật.

Thời gian dưới đây là ước lượng cho một người làm chính; điều chỉnh theo nguồn lực thực tế.

## Giai đoạn 0 — Khởi tạo (tuần 0)

- [x] Tạo dự án và bộ tài liệu quy trình.
- [x] Chốt tạm lĩnh vực và nhóm khách mục tiêu (`00` mục 5.2); xác nhận lại sau phỏng vấn.
- [x] Dựng khung kỹ thuật: FastAPI + `/healthz`, `/readyz`, Docker Compose (PostgreSQL + pgvector, Redis), test và lint cơ bản.
- [ ] Cài môi trường phát triển trên máy ([07](07-moi-truong-va-van-hanh.md)), khởi tạo git.
- [ ] Liệt kê 10–20 văn bản nguồn, rà soát bản quyền nguồn.
- [ ] _(Tạm hoãn theo quyết định 2026-12-20)_ Phỏng vấn 8–10 khách tiềm năng theo kịch bản `docs/09`; tổng hợp và xác nhận lại lĩnh vực mở đầu.
- [ ] Tìm và thỏa thuận với luật sư cố vấn theo dàn ý `docs/10`.

**Tiêu chí qua giai đoạn:** có quyết định về lĩnh vực + nhóm khách + danh sách văn bản; đã phỏng vấn đủ số cuộc; có luật sư cố vấn.

## Giai đoạn 1 — Prototype RAG (tuần 1–4)

- [x] Lĩnh vực đầu tiên chốt tạm: lao động, bảo hiểm xã hội, thuế TNCN (`00` mục 5.2); chờ xác nhận sau phỏng vấn.
- [ ] Thiết kế nhãn `field` và lọc theo lĩnh vực ngay từ đầu.
- [x] Bộ đọc file và bộ tách Điều/Khoản (`ingest/`), test với văn bản mẫu hư cấu; chờ thử với văn bản thật.
- [ ] Pipeline nạp còn lại: metadata → embedding → lưu vào DB.
- [ ] Truy xuất hybrid + lọc hiệu lực, hỗ trợ `as_of` và quy tắc thứ bậc văn bản (`02` mục 3.1–3.2).
- [ ] Chuẩn hóa câu hỏi tiếng Việt (không dấu, viết tắt, từ đời thường).
- [ ] Giải quyết các mục P1 trong `docs/08` trước khi cho khách ngoài dùng thật.
- [ ] Sinh câu trả lời có trích dẫn + kiểm tra trích dẫn tự động.
- [ ] Bộ câu hỏi chuẩn 30–50 câu, chạy mốc chuẩn đầu tiên.
- [ ] Giao diện chat tối giản để thử.

**Tiêu chí qua giai đoạn:** độ đúng và trích dẫn đạt ngưỡng sơ bộ; không bịa điều luật trên bộ câu hỏi chuẩn.

## Giai đoạn 2 — Đóng gói thành API và thử với khách (tuần 4–8)

- [ ] Bọc lõi thành REST API, API key, giới hạn tốc độ cơ bản.
- [ ] Widget chat nhúng (`widget.js`, Shadow DOM) và `POST /v1/widget/session` với token phiên ngắn hạn.
- [ ] Hai loại khóa (`pk_`, `sk_`), kiểm tra tên miền được phép; onboarding thủ công bằng script tạo tenant và khóa.
- [ ] Bot hỏi lại khi thiếu dữ kiện; từ chối đúng phạm vi.
- [ ] Ghi log ẩn danh, nút đánh giá 👍/👎.
- [ ] Demo cho 5–10 đơn vị thuộc nhóm khách mục tiêu; ghi lại phản hồi.
- [ ] Luật sư review bộ đánh giá và các câu trả lời mẫu.

**Tiêu chí qua giai đoạn:** ít nhất 1–3 đơn vị đồng ý dùng thử (kể cả miễn phí) và có phản hồi cụ thể.

## Giai đoạn 3 — Nền tảng cho nhiều tenant (sau khi có khách thử)

- [ ] Đa tenant đầy đủ: cấu hình riêng, kho tài liệu riêng, row-level security.
- [ ] Tùy biến theo tenant ba lớp (lõi, mẫu phong thái, cấu hình): phong thái, lĩnh vực đã bật, tài liệu nội bộ tùy chọn; cấu hình có phiên bản (ADR 0004).
- [ ] Danh mục lĩnh vực, gợi ý chọn nhanh trên giao diện, trạng thái kiểm chứng và bước phân loại lĩnh vực; thêm lĩnh vực mới khi có khách cần và đã kiểm chứng (ADR 0005).
- [ ] Dashboard: sử dụng, câu hỏi, đánh giá, quản lý key, tên miền, tùy biến giao diện.
- [ ] Tự đăng ký đối tác (xác minh email, đồng ý điều khoản, đăng nhập bằng dịch vụ xác thực có sẵn) và trang tài liệu cho nhà phát triển.
- [ ] Pipeline cập nhật luật tự động + hàng đợi review.
- [ ] Đo và tối ưu chi phí (cache, mô hình nhiều tầng).
- [ ] Hoàn thiện điều khoản dịch vụ, chính sách quyền riêng tư (có luật sư).

**Tiêu chí qua giai đoạn:** ít nhất 3 tenant chạy ổn định; kiểm thử cách ly và đối kháng đạt.

## Giai đoạn 4 — Thương mại hóa và mở rộng

- [ ] Thanh toán/hóa đơn theo gói hoặc theo lượt.
- [ ] Mở rộng lĩnh vực pháp luật (từng lĩnh vực một, mỗi lĩnh vực có bộ đánh giá riêng).
- [ ] SLA, giám sát 24/7, quy trình sự cố.
- [ ] Tùy chọn triển khai riêng cho khách doanh nghiệp lớn.
- [ ] Cân nhắc: án lệ, soạn thảo mẫu văn bản, chuyển tiếp luật sư thật.

## Điểm quyết định (go / no-go)

Các cổng bắt buộc theo mô hình phát triển nằm ở `docs/03` mục 0.1; bảng dưới là các điểm xem xét hướng đi theo giai đoạn.

| Thời điểm | Câu hỏi | Nếu "không" thì |
|---|---|---|
| Cuối GĐ1 | Chất lượng đủ để cho người khác xem chưa? | Ở lại GĐ1, cải thiện dữ liệu/truy xuất |
| Cuối GĐ2 | Có ai muốn dùng/chịu trả tiền chưa? | Đổi nhóm khách hoặc lĩnh vực, không xây nền tảng |
| Cuối GĐ3 | Chi phí mỗi câu có thấp hơn giá bán không? | Tối ưu chi phí hoặc đổi mô hình giá |

## Nhật ký tiến độ

Cập nhật cuối mỗi vòng:

| Ngày | Vòng | Đã làm | Chỉ số | Vướng mắc | Việc vòng sau |
|---|---|---|---|---|---|
| 2026-12-20 | 0 | Tạo dự án, viết tài liệu, dựng khung FastAPI + Docker Compose | 3 test qua | Lĩnh vực/khách mới chốt tạm; chưa chạy thử trên máy | Chốt lĩnh vực, chạy thử khung trên máy, viết bộ tách Điều/Khoản |
| 2026-12-21 | 1 | Bộ tách thử trên 3 luật thật (BLLĐ, Luật BHXH, Luật Đất đai); schema + migration, nạp luật, truy xuất từ khóa, `/v1/chat`, đo truy xuất | 63 test qua (cần PostgreSQL); truy xuất từ khóa: đúng vị trí 1 = 8/15, trong top-5 = 10/15, từ chối ngoài phạm vi 5/6 (21 câu mầm) | Chất lượng truy xuất còn thấp; chưa có vector/rerank; chưa chạy thử trên máy người dùng (chưa có Docker) | Thêm embedding + rerank, mở rộng bộ câu hỏi chuẩn, chạy thử trên máy |
| 2026-12-21 | 2 | Widget nhúng + token phiên, API tự phục vụ tenant, giới hạn tốc độ, đóng gói (Dockerfile, VPS, systemd) | 107 test qua (cần PostgreSQL); widget chạy thử bằng jsdom với máy chủ thật; mọi endpoint chạy được dưới vai trò CSDL không sở hữu bảng | Chưa chạy thử Docker/VPS thật, chưa có HTTPS, chưa có dashboard giao diện, `pk_` bị lộ là điều không tránh khỏi nên dựa vào giới hạn tốc độ | Chạy thử trên VPS, đo truy xuất, vector + rerank, dashboard |
| 2026-12-21 | 3 | Tìm kiếm lai (vector + RRF + rerank tùy chọn, lùi về từ khóa khi lỗi) và trả lời dạng luồng SSE (API + widget) | Test tự động qua (cần PostgreSQL); chạy trên 375 đoạn thật với bộ nhúng băm: 7/15 (không có ngữ nghĩa, đúng kỳ vọng); streaming chạy với widget trong jsdom + máy chủ thật | **Chưa đo tác dụng với embedding/rerank thật** (chưa có khóa); Anthropic streaming chưa gọi API thật; chưa chạy thử VPS/Docker | Đã đo với `text-embedding-3-small` trên VPS: không cải thiện (7/15 so với 8/15), embedding để tắt; xem ADR 0008 |
| 2026-12-21 | 3 | Dashboard đối tác `/dashboard` | Test tự động (tiêu đề bảo mật, không inline/innerHTML) và chạy trong jsdom với máy chủ thật: đăng nhập, sửa cấu hình, thêm domain, tạo/thu hồi khóa, đăng xuất | Chưa thử trên trình duyệt thật, chưa có đăng ký tự phục vụ, chưa có quản lý nội dung riêng của tenant | Chạy thử trên VPS; quyết định cách cấp khóa sk_ đầu tiên cho đối tác mới |
