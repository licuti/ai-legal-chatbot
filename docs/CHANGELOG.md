# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/), phiên bản theo Semantic Versioning.

## [Chưa phát hành]

### Danh mục toàn bộ luật
- `ingest/catalog/luat.json`: 220 văn bản đang áp dụng và 53 bản sắp có hiệu lực, lấy từ Công báo và vbpl.vn; `luat-loai.json` ghi 40 luật đã bị thay thế. Chưa nạp vào cơ sở dữ liệu.
- `ingest.official` đọc được số thứ tự Word tự đánh, phụ lục đặt sau chữ ký, văn bản ghi "Điều 5" không có dấu chấm.
- `ingest.official` đọc được nghị định, thông tư: nối đúng thứ tự các số Công báo, cắt chữ ký, giữ mẫu số của công thức, đánh dấu và báo công thức dạng ảnh.
- ADR 0015 (đề xuất): cách tra cứu phụ lục của Luật Đầu tư.

### Hạn mức và tính năng theo gói, áp ở máy chủ
- Mỗi khách có số câu hỏi mỗi ngày theo gói, tính chung khung chat và API: `PLAN_TRIAL_DAILY_LIMIT` (50), `PLAN_WIDGET_DAILY_LIMIT` (300), `PLAN_API_DAILY_LIMIT` (1000). Hết lượt trả `429 daily_quota_reached`; khung chat báo đã hết lượt trong ngày.
- **Thay đổi hành vi:** `/v1/chat` và `/v1/chat/stream` chỉ chạy với gói Chuyên nghiệp; phong thái, câu miễn trừ và kênh liên hệ riêng cần gói Cơ bản trở lên. Gói thiếu tính năng nhận `403 plan_feature_locked`. Trước khi cập nhật, xem khách nào đang dùng API mà chưa ở gói `api` (`list-tenants` nay in cả gói).
- Khóa hỏi thử của trang chủ giữ giới hạn riêng, không tính vào hạn mức của gói.
- Thu hồi khóa `pk_` có hiệu lực ngay với cả phiên khung chat đang mở, thay vì chờ phiên hết hạn.
- `/dashboard` hiện số câu đã dùng hôm nay; bảng gói ở trang giới thiệu có số câu mỗi ngày. `create-tenant` thêm `--plan`.
- Không có migration.

### Trả lời tự nhiên hơn
- Câu hỏi không tìm ra căn cứ được AI đổi sang thuật ngữ luật rồi tìm lại một lần.
- Chỉ dẫn trả lời: kết luận ngay câu đầu, nói theo tình huống người hỏi, lời thường, ngắn gọn.

### Nút chat hỏi thử trên trang giới thiệu
- Trang chủ có nút chat nổi dùng khung chat thật khi đã đặt `PUBLIC_DEMO_KEY`. Cách bật: `deploy/README.md`.
- Khóa hỏi thử có giới hạn theo ngày cho mỗi người và cho tất cả (`DEMO_VISITOR_DAILY_LIMIT`, `DEMO_TOTAL_DAILY_LIMIT`); hết lượt trả `429 demo_limit_reached` và khung chat mời đăng ký.
- Widget thêm `data-label` (chữ trên nút mở) và `data-signup` (liên kết đăng ký).

### Trang quản trị và trang đối tác viết lại bằng React
- `/admin` và `/dashboard` chuyển sang React, TypeScript, Vite và Tailwind; giữ giao diện và mọi chức năng. Mã nguồn ở `web/`, bản dựng sẵn ở `app/static/owner/` và `app/static/dashboard/` nên máy chủ không cần Node.js (ADR 0014).
- Hộp xác nhận nằm trong trang thay cho hộp thoại của trình duyệt.
- Mỗi mục có địa chỉ riêng, ví dụ `/admin/thong-ke`, `/dashboard/khoa-api`. Liên kết cũ có dấu `#` tự chuyển sang địa chỉ mới.
- API không đổi, không có migration.

### Dùng thành phần shadcn/ui cho trang quản trị và trang đối tác
- Menu bên, bảng, biểu mẫu, biểu đồ, thông báo, hộp xác nhận, thẻ, nhãn dùng thành phần gốc của shadcn/ui, thay cho phần tự viết. Chức năng không đổi.
- Trên điện thoại, menu mở bằng nút ở góc trên thay cho hàng mục cuộn ngang. Trên máy tính có thể thu menu lại.
- API không đổi, không có migration.

### Nhà cung cấp AI
- `/admin` có mục Nhà cung cấp AI: thêm cấu hình (Anthropic, OpenAI, Google hoặc dịch vụ tương thích OpenAI), kiểm tra kết nối, chạy 13 câu hỏi luật mẫu, đạt mới áp dụng được; quay lại cấu hình trước, nhà cung cấp dự phòng, chi phí và giới hạn mỗi tháng (ADR 0013, migration 0007).
- Khóa API được mã hóa bằng khóa suy ra từ `APP_SECRET_KEY`. Cần cài thêm `cryptography`.
- Lỗi `503 llm_unavailable` không còn nêu chi tiết cấu hình cho người gọi API.

### Quản trị khách hàng
- Chi tiết khách trong `/admin` hiện các khóa (phần đầu, loại, lần dùng gần nhất) và cho thu hồi.

### Văn bản luật
- Trang `/admin` có mục Văn bản luật: tải file lên, máy và AI rà soát, sửa từng Điều, duyệt rồi bot mới dùng; gỡ xuống được, tự nối phiên bản theo ngày hiệu lực (ADR 0012, migration 0006).
- `python -m eval.law_review` để đo AI rà soát bằng lỗi cài sẵn.

### Hội thoại
- Câu xã giao ("xin chào bạn", "cảm ơn", "bạn là ai?") được đáp ngay, trạng thái mới `small_talk`; trước đây "chào" khớp nhầm Điều 154. Lời chào đứng trước câu hỏi không còn làm giảm độ khớp.
- Chatbot hiểu câu hỏi nối tiếp: client gửi kèm `history`, câu mới được viết lại cho đủ nghĩa trước khi tra cứu. Máy chủ không lưu hội thoại (ADR 0011).
- Hỏi lại khi thiếu dữ kiện: `clarifying_questions` và trạng thái mới `needs_clarification`.
- `python -m eval.conversation` và bộ `eval/golden/conversation.jsonl` để đo hai việc trên.

### Trang của chủ hệ thống
- `/admin`: duyệt đăng ký, xác nhận tiền chuyển khoản, lập và hủy hóa đơn, đổi gói, tạm ngừng khách, cấp lại khóa đăng nhập, thống kê mọi khách, nhật ký thao tác.
- Tài khoản tạo bằng `python -m app.admin create-admin`, có hai quyền `owner` và `viewer`. Chỉ đăng nhập được qua HTTPS hoặc đường hầm SSH (xem `deploy/README.md`).
- Migration `0005_owner_admin.sql`; dịch vụ cần `ADMIN_DATABASE_URL`, thiếu thì `/admin` tắt. Lệnh `app.admin` tự dùng biến này.

### Nhận diện Rõ Luật
- Tên thương hiệu "Rõ Luật", logo chữ õ, phông Literata và Be Vietnam Pro, bảng màu chung ở `app/static/brand/` (phục vụ tại `/brand/...`). Phông và ảnh nằm trong kho mã, trang không tải gì từ máy chủ ngoài; nguồn và giấy phép ở `app/static/site/img/NGUON.md`.
- Trang giới thiệu mới: hỏi mẫu kèm nguyên văn điều luật, dòng thời gian sửa đổi Điều 139, xem trước khung chat theo màu, bảng so gói. Đăng ký và điều khoản cùng giao diện.
- Khung chat: thẻ căn cứ có số vàng, điều luật đầu mở sẵn, liên hệ người tư vấn có biểu tượng, đầu khung ghi các lĩnh vực đang bật. Màu mặc định đổi từ `#1a56db` sang `#1a4fcf`.
- Trang đối tác: menu bên, số liệu so với kỳ trước, lý do đánh giá chưa tốt, tình trạng khung chat, xem trước khung chat ngay khi chỉnh. Nút sao chép mã nhúng chỉ hiện khi mã đã có khóa.
- `/admin`: mục Việc cần làm gom đăng ký, yêu cầu đổi gói và hóa đơn chờ tiền; phải tích xác nhận đã thấy tiền mới kích hoạt gói. Khách hàng dạng bảng có xu hướng 30 ngày; thống kê tách riêng.
- API: `/v1/tenant/usage` thêm `reasons`; `/v1/widget/session` thêm `fields`.

### Giao diện
- Trang công khai: giới thiệu (`/`), đăng ký dùng thử (`/dang-ky`), điều khoản (`/dieu-khoan`, **bản nháp chờ luật sư**). Đặt `PUBLIC_DEMO_KEY` để bật ô hỏi thử bằng widget thật.
- Đăng ký ghi vào `signup_requests`; người vận hành duyệt bằng `python -m app.admin list-signups` và `approve-signup` rồi gửi khóa qua email. Chưa gửi email tự động.
- Dashboard thêm mục Gói và thanh toán: yêu cầu đổi gói, hóa đơn chuyển khoản (`BANK_*`). Lập và xác nhận hóa đơn bằng `create-invoice`, `mark-paid`. Tên và giá gói ở `app/plans.py` là số mẫu (Cơ bản 990.000 đ, Chuyên nghiệp 2.490.000 đ mỗi tháng), giao diện ghi "Giá tạm tính" tới khi đặt `PRICES_PROVISIONAL = False`; hạn mức theo gói chưa được áp.
- Migration `0004_signup_billing.sql`. Widget chạy được trên trang có CSP không cho style nội tuyến; thêm `LegalChatWidget.ask(câu hỏi)`.
- Widget: câu trả lời đọc từ đầu (trước đây tự cuộn xuống cuối), trình bày khoản/điểm, bấm số trích dẫn để mở điều luật, câu hỏi gợi ý theo lĩnh vực, giữ hội thoại trong tab, nút đánh giá, sao chép, dừng, thử lại; toàn màn hình trên điện thoại. Hiện đúng câu miễn trừ và kênh liên hệ của tenant.
- Dashboard: chia bốn mục, danh sách việc cần thiết lập, biểu đồ và tỷ lệ hữu ích, công cụ tạo mã nhúng có xem trước.
- `POST /v1/widget/feedback` và migration `0003_feedback.sql` (**chạy `python -m app.migrate --grants` trước khi khởi động mã mới**).

### Data
- Bộ luật Lao động nạp thành ba phiên bản theo thời gian (`python -m ingest.consolidate`, `ingest/amendments/45-2019-qh14.json`): sửa Điều 59, 61, 154 từ 01/01/2026 và Điều 139 (nghỉ thai sản 07 tháng khi sinh con thứ hai) từ 01/7/2026 (ADR 0009).

### Fixed
- Trích dẫn ghi nhầm ngày của bản sửa đổi là ngày hiệu lực của luật (Bộ luật Lao động 2019 hiện "hiệu lực từ 01/07/2026"). `effective_from` nay là ngày luật gốc có hiệu lực (01/01/2021), trường mới `version_from` là ngày bản đang áp dụng.
- Nhà cung cấp LLM gửi dòng trống giữ kết nối làm câu hỏi treo vô hạn. `LLM_TIMEOUT_SECONDS` nay giới hạn cả thời gian chờ chữ tiếp theo (luồng) và cả câu trả lời (không luồng).
- Mô hình suy luận dùng hết 1200 token cho phần suy nghĩ nên câu trả lời bị cắt hoặc rỗng (lỗi 502). Giới hạn nay là `LLM_MAX_TOKENS`, mặc định 4000. Thêm `LLM_REASONING_EFFORT` (tùy chọn) để giảm phần suy nghĩ.

### Quality
- Tìm từ khóa chuyển sang BM25 trong bộ nhớ, so khớp có dấu, có bảng từ đồng nghĩa (ADR 0010). Đúng ở vị trí 1: bộ gốc 8/15 -> 13/15, bộ chỉnh 7/22 -> 20/22, bộ giữ riêng 10/32 -> 22/32.
- Bộ câu hỏi thêm 67 câu; `eval.retrieval` nay so cả số hiệu văn bản, không chỉ số Điều.

### Added
- Dashboard cho đối tác tại `/dashboard` (trang tĩnh cùng nguồn, đăng nhập bằng khóa `sk_`, dùng API `/v1/tenant/...`): phong thái và kênh chuyển người thật, lĩnh vực, domain, khóa API (khóa mới chỉ hiện một lần), mã nhúng widget, thống kê. CSP chặt (không inline, không nhúng khung), không dùng innerHTML. Chưa có đăng ký/đăng nhập bằng email: đối tác vẫn được cấp khóa `sk_` đầu tiên bằng `python -m app.admin`.
- Khởi tạo dự án và bộ tài liệu quy trình phát triển (tổng quan, kiến trúc, dữ liệu, quy trình, đánh giá, bảo mật/pháp lý, lộ trình, vận hành).
- Khung kỹ thuật: FastAPI với `/healthz` và `/readyz`, cấu hình qua biến môi trường, `docker-compose.yml` (PostgreSQL + pgvector, Redis), `requirements.txt`, `pyproject.toml` (ruff, pytest), 3 test ban đầu.
- Quy trình onboarding đối tác, khóa công khai/bí mật, widget nhúng và người dùng cuối ẩn danh (`docs/01` mục 9, ADR 0003).
- `docs/08-rui-ro-va-viec-con-ton-dong.md`: danh sách rủi ro và việc chưa quyết, có ưu tiên.
- Thiết kế hỏi theo thời điểm (`as_of`), thứ bậc và xung đột văn bản, phạm vi nguồn, chuẩn hóa tiếng Việt, chuyển người thật (`docs/01`, `docs/02` mục 3.1–3.3, `docs/04`).
- `docs/09` (kịch bản phỏng vấn khách) và `docs/10` (dàn ý thỏa thuận với luật sư cố vấn).
- `ingest/`: bộ đọc file (txt, md, html, docx, pdf) và bộ tách Phần/Chương/Mục/Điều/Khoản có kiểm tra số Điều, dòng lệnh `python -m ingest`, 11 test với văn bản mẫu hư cấu.
- `docs/03`: mô hình phát triển (Agile Scrumban + eval-driven + cổng go/no-go), backlog, Definition of Ready, spike, CI/CD, bảo mật trong quy trình, hotfix và sự cố dữ liệu luật sai, nợ kỹ thuật, chỉ số, hướng dẫn người mới; ADR 0006.
- ADR 0001 (kiến trúc RAG) và ADR 0002 (công nghệ đề xuất) ở trạng thái đề xuất.

- Lõi API: schema CSDL và migration (`scripts/db/migrations/0001_core.sql`: kho luật, lĩnh vực, tenant, khóa API, nhật ký, row-level security), nạp luật `python -m ingest.load`, truy xuất từ khóa có trọng số idf, `POST /v1/chat` với khóa bí mật, nhà cung cấp LLM (Anthropic + extractive), quản trị tối thiểu `python -m app.admin`.
- Widget nhúng (`/widget.js`, Shadow DOM), `POST /v1/widget/session` và `/v1/widget/chat` với token phiên ký HMAC gắn Origin, CORS riêng cho `/v1/widget/*`.
- API tự phục vụ `/v1/tenant/...` (cấu hình, lĩnh vực, domain, khóa API, thống kê) và giới hạn tốc độ (bộ nhớ / Redis) trả `429` kèm `Retry-After`.
- Đóng gói: `Dockerfile`, dịch vụ `api` trong `docker-compose.yml`, `deploy/` (script cài VPS, systemd, trang thử widget), `scripts/db/grants.sql`; `docs/11-tai-lieu-api.md`.
- `eval/`: bộ câu hỏi chuẩn mầm (21 câu) và `python -m eval.retrieval`.
- `ingest/guard.py` và ADR 0007 (dùng AI trong nạp dữ liệu: AI đề xuất, code kiểm tra, người duyệt).
- Bộ tách chịu lỗi OCR (số Điều, số La Mã của Chương, ký tự rác, dấu phẩy thay dấu chấm).

### Changed
- Chốt tạm lĩnh vực mở đầu (lao động, bảo hiểm xã hội, thuế TNCN), các gợi ý chọn nhanh và nhóm khách mục tiêu (`docs/00` mục 5.2); chờ xác nhận sau phỏng vấn khách.
- Đơn giản hóa tùy biến theo tenant: một kho luật chung chỉ đọc; tenant chỉ tùy biến phong thái, lĩnh vực, tài liệu nội bộ tùy chọn và đường chuyển người thật; bỏ lớp "quy tắc nghiệp vụ" tự do (`docs/01` mục 10, ADR 0004 viết lại).
- Thêm trạng thái kiểm chứng theo lĩnh vực, gợi ý chọn nhanh trên giao diện (không phải thực thể dữ liệu riêng), bước phân loại lĩnh vực (`docs/00` mục 5.1, `docs/02` mục 3.4, `docs/04` mục 7, ADR 0005).

## Mẫu cho các bản sau

```
## [x.y.z] - YYYY-MM-DD
### Added
### Changed
- Docker Compose cho môi trường thật (hai vai trò CSDL, dịch vụ `migrate`/`tools`, DB và Redis không mở cổng), `deploy/docker-setup.sh`, `deploy/docker-update.sh`, `python -m app.migrate --grants`.
- Nhà cung cấp LLM tương thích OpenAI (`LLM_PROVIDER=openai`, `LLM_BASE_URL`).
- `python -m eval.smoke`: kiểm tra nhanh hệ thống đang chạy qua HTTP (21 câu mẫu, luồng, độ trễ), không in khóa.
- `docs/12` chuyển thành bảng kiểm tra giữa Claude và người vận hành (lệnh, kết quả mong đợi, chỗ dán kết quả).

### Fixed
### Data        # thay đổi dữ liệu/pipeline
### Quality     # kết quả eval so với mốc trước
```
- Tìm kiếm lai: `chunk_embeddings` (migration 0002), `app/embeddings.py` (Voyage / API tương thích OpenAI / bộ nhúng băm để thử, rerank Voyage), `app/vector.py` (chỉ mục numpy), trộn RRF trong `app/retrieval.py`, `python -m ingest.embed`, `python -m eval.retrieval --calibrate`; tự lùi về từ khóa khi dịch vụ ngoài lỗi (ADR 0008).
- Trả lời dạng luồng: `POST /v1/chat/stream` và `/v1/widget/chat/stream` (SSE: `delta`, `final`, `error`); widget hiển thị chữ dần.

### Fixed
- `.env.example` đặt nguyên văn thành `.env` làm Settings báo lỗi khi biến số để trống kèm chú thích cùng dòng.
