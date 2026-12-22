# 01. Kiến trúc hệ thống

## 1. Tổng quan

```
Khách hàng (web / app / widget nhúng)
            │  API key
            ▼
     API Gateway  ── xác thực, giới hạn lượt, ghi nhận sử dụng
            │
            ▼
   ┌─────────────────── Lõi dịch vụ ───────────────────┐
   │ 1. Phân tích câu hỏi (làm rõ / phân loại lĩnh vực) │
   │ 2. Truy xuất (hybrid search + lọc hiệu lực)         │
   │ 3. Xếp hạng lại (rerank)                            │
   │ 4. Sinh câu trả lời (LLM, chỉ dựa trên ngữ cảnh)    │
   │ 5. Kiểm tra trích dẫn + guardrail                   │
   └───────────┬───────────────────────────┬─────────────┘
               ▼                           ▼
     Kho luật dùng chung          Kho riêng từng tenant
        (PostgreSQL + pgvector)      (tách bằng tenant_id)
```

Nguyên tắc: **API-first**. Web dashboard và widget chỉ là client của API.

## 2. Các thành phần

| Thành phần | Trách nhiệm | Thư mục |
|---|---|---|
| API | Endpoint chat, quản lý tenant/key, tài liệu riêng | `app/` |
| Lõi RAG | Truy xuất, sinh trả lời, kiểm tra trích dẫn | `app/core/` |
| Pipeline nạp dữ liệu | Thu thập, làm sạch, tách, embedding, lưu | `ingest/` |
| Đánh giá | Bộ câu hỏi chuẩn, script chấm điểm | `eval/` |
| Frontend | Dashboard khách hàng, widget nhúng | `web/` |

## 3. Luồng xử lý một câu hỏi

1. Nhận request kèm API key → xác định tenant, kiểm tra hạn mức.
2. Chuẩn hóa và phân loại:
   - **Chuẩn hóa câu hỏi tiếng Việt**: khôi phục dấu, mở rộng viết tắt, ánh xạ từ đời thường sang thuật ngữ pháp lý ("đuổi việc" → "đơn phương chấm dứt hợp đồng lao động") trước khi truy xuất; giữ nguyên câu gốc để hiển thị.
   - Kiểm duyệt đầu vào (nội dung ngoài phạm vi, đe dọa, người dùng nguy cấp) theo kịch bản ở `05`.
   - Xác định mốc thời gian áp dụng (`as_of`) từ tham số hoặc từ nội dung câu hỏi.
   - **Phân loại lĩnh vực** và đối chiếu với các lĩnh vực tenant đã bật; ngoài phạm vi → nói rõ phạm vi đang hỗ trợ và gợi ý đường chuyển người thật (mục 10.5).
   - Có đủ dữ kiện chưa? Nếu thiếu → trả về câu hỏi làm rõ.
3. Truy xuất: kết hợp tìm vector và từ khóa trên kho luật chung (chỉ đọc) + tài liệu nội bộ của tenant (nếu có), **lọc theo lĩnh vực đã bật của tenant** và **theo hiệu lực** (mặc định: đang còn hiệu lực tại ngày hiện tại). Nguồn luật và nguồn nội bộ được đánh dấu riêng.
4. Rerank, giữ top-k đoạn tốt nhất.
5. Gọi LLM với prompt: chỉ trả lời dựa trên các đoạn được cấp, bắt buộc trích dẫn, được phép nói "không đủ căn cứ".
6. Kiểm tra: mọi Điều/Khoản được nhắc phải nằm trong các đoạn đã truy xuất; thiếu thì sinh lại hoặc hạ cấp câu trả lời.
7. Thêm disclaimer theo cấu hình tenant, ghi log, trả kết quả.

## 4. Mô hình dữ liệu (mức khái niệm)

| Bảng | Nội dung chính |
|---|---|
| `tenants` | id, tên, cấu hình (prompt, giọng điệu, phạm vi lĩnh vực), gói, hạn mức |
| `api_keys` | tenant_id, loại (`public`/`secret`), tiền tố, hash khóa bí mật, trạng thái, ngày tạo/hết hạn |
| `tenant_origins` | tenant_id, tên miền được phép nhúng widget |
| `tenant_configs` | tenant_id, phiên bản, mẫu phong thái, giọng điệu, câu từ cố định, kênh chuyển người thật, trạng thái (`draft`/`active`/`archived`) |
| `industry_templates` | mẫu phong thái theo ngành do nền tảng soạn |
| `fields` | danh mục lĩnh vực: mã, tên, trạng thái kiểm chứng (`not_available`/`experimental`/`verified`), ngày xác nhận, người xác nhận |
| `field_suggestions` | gợi ý chọn nhanh hiển thị trên giao diện: tên gợi ý, danh sách lĩnh vực (chỉ là cấu hình giao diện, không dùng khi truy xuất) |
| `tenant_fields` | các lĩnh vực mà tenant đã bật |
| `tenant_terms_acceptance` | tenant_id, phiên bản điều khoản, thời điểm đồng ý |
| `legal_documents` | số hiệu, loại, tên, ngày ban hành, ngày hiệu lực, trạng thái, lĩnh vực, nguồn |
| `legal_document_relations` | văn bản A sửa đổi/thay thế/hướng dẫn văn bản B |
| `legal_chunks` | document_id, vị trí (Chương/Điều/Khoản), nhãn lĩnh vực (một hoặc nhiều), nội dung, embedding, tsvector |
| `tenant_documents` / `tenant_chunks` | tài liệu riêng của tenant, luôn có `tenant_id` |
| `conversations`, `messages` | lịch sử hội thoại (ẩn danh hóa khi lưu log phân tích) |
| `usage_events` | lượt gọi, token, chi phí, độ trễ |
| `eval_cases`, `eval_runs` | bộ câu hỏi chuẩn và kết quả chạy |

## 5. Đa tenant

- Một cơ sở dữ liệu chung, mọi bảng của tenant có `tenant_id`, bật **row-level security** của PostgreSQL.
- Kho luật là **một bản duy nhất, dùng chung cho mọi tenant và chỉ đọc**: không tenant nào sửa, thêm, ẩn hay ghi đè được nội dung luật. Tài liệu nội bộ của tenant lưu riêng và chỉ truy xuất được trong tenant sở hữu.
- Cấu hình riêng mỗi tenant (phong thái, lĩnh vực đã bật, câu từ cố định) lấy từ DB, **không gắn cứng trong mã**.
- Khách doanh nghiệp lớn có thể được tách DB hoặc triển khai riêng ở giai đoạn sau.

## 6. Thiết kế API (dự thảo)

| Endpoint | Mục đích |
|---|---|
| `POST /v1/chat` | Gửi câu hỏi, nhận câu trả lời + trích dẫn |
| `POST /v1/chat/stream` | Như trên, trả về dạng stream |
| `POST /v1/widget/session` | Widget đổi khóa công khai + `Origin` lấy token phiên ngắn hạn |
| `POST /v1/tenant/keys`, `DELETE /v1/tenant/keys/{id}` | Tạo, thu hồi khóa (dashboard) |
| `PUT /v1/tenant/settings` | Cập nhật tùy biến, tên miền được phép |
| `GET /v1/documents/{id}` | Xem văn bản/điều khoản được trích |
| `POST /v1/tenant/documents` | Tải tài liệu riêng lên |
| `DELETE /v1/tenant/documents/{id}` | Xóa tài liệu riêng |
| `GET /v1/usage` | Thống kê sử dụng |
| `GET /healthz` | Kiểm tra sức khỏe |

Định dạng trả lời `POST /v1/chat` (dự thảo):

```json
{
  "answer": "…",
  "status": "answered | needs_clarification | insufficient_basis | handoff_recommended",
  "as_of": "2026-12-20",
  "source_scope": "van_ban_trung_uong",
  "handoff": { "recommended": false, "reason": null, "channel": null },
  "citations": [
    {
      "document": "Bộ luật Lao động 2019",
      "article": "Điều 36",
      "clause": "Khoản 1",
      "effective_status": "in_force",
      "text_excerpt": "…"
    }
  ],
  "clarifying_questions": [],
  "disclaimer": "…",
  "request_id": "…"
}
```

Ghi chú:
- `as_of`: ngày mà câu trả lời áp dụng; request có thể truyền `as_of` để hỏi theo luật tại thời điểm trước đó.
- `handoff`: khi vụ việc phức tạp hoặc rủi ro cao, bot khuyến nghị chuyển người thật; `channel` lấy từ cấu hình của tenant (email, điện thoại, đường dẫn đặt lịch hoặc luật sư của nền tảng).
- `source_scope`: nêu phạm vi nguồn đã dùng, để người dùng biết bot chưa bao gồm án lệ hay quy định địa phương.

Quy ước: xác thực bằng header `Authorization: Bearer <api_key>`; phiên bản trong đường dẫn (`/v1`); lỗi trả JSON thống nhất.

## 7. Khả năng thay thế nhà cung cấp

- Lớp trừu tượng `LLMClient`, `Embedder`, `Reranker` để đổi nhà cung cấp mà không sửa lõi.
- Cấu hình mô hình theo tenant/gói (mô hình rẻ cho bước phụ, mô hình mạnh cho bước trả lời).

## 8. Phi chức năng

| Yêu cầu | Mục tiêu ban đầu |
|---|---|
| Độ trễ p95 | < 10 giây (stream để cảm giác nhanh hơn) |
| Sẵn sàng | 99% (MVP), nâng dần theo hợp đồng |
| Khả năng quan sát | Log có `request_id`, trace từng bước RAG, theo dõi chi phí |
| Khả năng mở rộng | Backend không giữ trạng thái, có thể chạy nhiều bản sao |

## 9. Onboarding đối tác và cách tích hợp

Chi tiết quyết định: [ADR 0003](adr/0003-onboarding-va-tich-hop-doi-tac.md).

### 9.1 Nguyên tắc

- **Đối tác** (khách thuê) có tài khoản và khóa. **Người dùng cuối** của đối tác **không đăng nhập** vào hệ thống này.
- Cách tích hợp chính là **widget nhúng**; REST API dành cho đối tác có đội kỹ thuật muốn tự làm giao diện.
- Giai đoạn đầu onboarding làm **thủ công** (bạn tạo tenant), tự đăng ký chỉ làm khi đã có nhu cầu thật.

### 9.2 Quy trình đối tác

| Bước | Đối tác làm | Hệ thống làm |
|---|---|---|
| 1 | Đăng ký (email, tên đơn vị), đồng ý điều khoản dịch vụ | Tạo `tenant` ở trạng thái chờ xác minh; lưu phiên bản và thời điểm đồng ý điều khoản |
| 2 | Xác minh email, đăng nhập dashboard | Kích hoạt tenant với gói dùng thử và hạn mức thấp |
| 3 | Tạo "ứng dụng", khai báo tên miền được phép nhúng | Lưu danh sách tên miền (`allowed_origins`) |
| 4 | Nhận khóa | Sinh khóa công khai `pk_...` và khóa bí mật `sk_...`; hiển thị đầy đủ **một lần**, chỉ lưu mã băm của khóa bí mật |
| 5 | Tùy biến: tên bot, màu, logo, lời chào, lĩnh vực, disclaimer; tải tài liệu riêng | Lưu cấu hình theo tenant, chạy pipeline nạp cho tài liệu riêng |
| 6 | Thử trong khung chat ngay trên dashboard | Dùng cùng đường đi với widget thật |
| 7 | Gắn widget hoặc gọi API | Kiểm tra tên miền, áp giới hạn tốc độ và hạn mức |
| 8 | Xem lượt dùng, đánh giá; nâng gói | Ghi `usage_events`; chặn hoặc cảnh báo khi vượt hạn mức |

### 9.3 Hai loại khóa

| | Khóa công khai `pk_...` | Khóa bí mật `sk_...` |
|---|---|---|
| Đặt ở đâu | Trong mã web của đối tác (ai cũng thấy được) | Chỉ ở backend của đối tác |
| Quyền | Chỉ mở phiên chat | Toàn bộ API: chat, tài liệu, thống kê |
| Ràng buộc | Chỉ hợp lệ trên `allowed_origins`; giới hạn tốc độ chặt theo IP và phiên | Giới hạn theo gói; có thể thu hồi và xoay vòng |
| Lưu trữ | Lưu rõ (không bí mật) | Chỉ lưu mã băm |

Khóa bí mật **không bao giờ** được đưa vào widget hay mã chạy ở trình duyệt.

### 9.4 Cách gắn vào web của đối tác

**Widget (mặc định)** — đối tác dán một đoạn mã:

```html
<script src="https://cdn.example.vn/widget.js"
        data-site-key="pk_live_xxxxxxxx"
        async></script>
```

Luồng bên trong:

1. `widget.js` đọc `data-site-key`, gọi `POST /v1/widget/session`. Máy chủ kiểm tra khóa và header `Origin` có thuộc `allowed_origins` không.
2. Nếu hợp lệ, máy chủ trả **token phiên ngắn hạn** (ví dụ 30 phút) gắn với tenant, nguồn gốc và mã phiên ẩn danh.
3. Widget dùng token này để gọi `POST /v1/chat/stream` (trả về dạng stream).
4. Cấu hình giao diện (màu, logo, lời chào) lấy từ server theo tenant, nên đối tác đổi giao diện không cần sửa mã nhúng.

Yêu cầu kỹ thuật cho widget: dựng trong **Shadow DOM** để không đụng CSS của web chủ; kích thước nhỏ; tải bất đồng bộ; tuân thủ Content-Security-Policy; có chế độ tối/sáng.

**REST API (nâng cao)** — backend của đối tác gọi trực tiếp:

```
POST /v1/chat
Authorization: Bearer sk_live_...
{ "message": "...", "session_id": "...", "user_ref": "tùy chọn" }
```

**iframe**: chưa hỗ trợ ở MVP, thêm sau nếu có nhu cầu.

### 9.5 Người dùng cuối ẩn danh

- Không có đăng nhập. Widget sinh `session_id` ngẫu nhiên, lưu ở trình duyệt, để nối các câu hỏi trong một cuộc trò chuyện.
- `user_ref` (mã do đối tác truyền) là **tùy chọn**; nếu có thì chỉ dùng để gom thống kê cho đối tác, không dùng để định danh người thật.
- Hệ quả: không có thống kê theo từng cá nhân, chỉ theo phiên; lượng dữ liệu cá nhân lưu giữ ít hơn.

### 9.6 Dashboard và đăng nhập của đối tác

- Dùng dịch vụ xác thực có sẵn (ví dụ Clerk, Auth0 hoặc Supabase Auth) thay vì tự viết, để nhanh và an toàn hơn.
- Dashboard là client của chính API; phân quyền theo vai trò trong tenant (chủ sở hữu, quản trị, chỉ xem).

### 9.7 Bảo vệ chống lạm dụng

- Khóa công khai bị lộ nên chỉ có giá trị khi kết hợp kiểm tra `Origin` và giới hạn tốc độ; không coi `Origin` là bảo mật tuyệt đối (có thể giả mạo ngoài trình duyệt), vì vậy mọi hạn mức chi phí phải áp ở phía máy chủ.
- Hạn mức theo tenant và theo phiên; cảnh báo khi chi phí tăng đột biến.
- Khóa bị nghi lộ: thu hồi và cấp mới trong dashboard, khóa cũ vô hiệu ngay.

### 9.8 Thứ tự triển khai

1. **GĐ2**: onboarding thủ công (script tạo tenant và khóa), widget, `POST /v1/widget/session`, kiểm tra tên miền.
2. **GĐ3**: dashboard (khóa, tùy biến, tài liệu riêng, thống kê), tự đăng ký, tài liệu cho nhà phát triển.
3. **GĐ4**: thanh toán, gói và hạn mức tự động, iframe nếu cần.

## 10. Tùy biến theo tenant và theo lĩnh vực

Chi tiết quyết định: [ADR 0004](adr/0004-tuy-bien-theo-tenant.md) và [ADR 0005](adr/0005-linh-vuc-va-trang-thai-kiem-chung.md).

### 10.1 Nguyên tắc nền

- **Kiến thức pháp luật chỉ có một bản, dùng chung cho mọi tenant và chỉ đọc.** Không tenant nào được thêm, sửa, ẩn hay ghi đè nội dung luật.
- Các công ty chỉ khác nhau ở **phong thái trả lời** và **lĩnh vực cần tư vấn**; ngoài ra có hai tùy chọn không thuộc phạm vi luật: **tài liệu nội bộ** và **đường chuyển sang người thật**.
- Dữ liệu luật nạp chung nhiều lĩnh vực, nhưng tenant chỉ bật được những lĩnh vực **đã kiểm chứng** (mục 10.4).

### 10.2 Những gì tenant được tùy biến

| Nhóm | Nội dung | Ai thiết lập |
|---|---|---|
| Phong thái | Tên bot, giọng điệu, cách xưng hô, lời chào, màu sắc, logo, câu từ disclaimer (được đổi cách diễn đạt, không được bỏ) | Đối tác, qua dashboard |
| Lĩnh vực | Bật/tắt các lĩnh vực nền tảng đang mở; có thể dùng gợi ý chọn nhanh | Đối tác chọn khi đăng ký hoặc trong dashboard |
| Tài liệu nội bộ (tùy chọn) | Nội quy, hợp đồng mẫu, quy trình nội bộ của công ty | Đối tác tải lên |
| Đường chuyển người thật | Email, điện thoại, đường dẫn đặt lịch, hoặc luật sư của nền tảng | Đối tác khai báo |

Không có lớp "quy tắc nghiệp vụ" tự do có thể làm thay đổi nội dung pháp lý. Nếu đối tác muốn chặn một chủ đề, họ làm bằng cách tắt lĩnh vực.

### 10.3 Ba lớp khi ghép prompt

```
[Lớp 1] Lõi nền tảng      — trích dẫn, kiểm tra hiệu lực, không bịa, từ chối khi thiếu căn cứ, disclaimer. Không ghi đè được.
[Lớp 2] Mẫu phong thái    — mẫu theo ngành (HR, ngân hàng, bất động sản...), điểm xuất phát đã chọn
[Lớp 3] Cấu hình tenant   — phong thái, lĩnh vực đã bật, đường chuyển người thật
```

- Khi mâu thuẫn, lớp trên thắng lớp dưới.
- Nội dung đối tác nhập (tên bot, lời chào, câu từ cố định) được xử lý như **dữ liệu cấu hình có kiểm soát**: giới hạn độ dài, lọc nội dung cố điều khiển bot, không ghép nguyên văn vào chỉ thị hệ thống (xem prompt injection ở `05-bao-mat-va-phap-ly.md`).

### 10.4 Lĩnh vực, gợi ý chọn nhanh và trạng thái kiểm chứng

- Mỗi đoạn luật có thể gắn một hoặc nhiều nhãn `field`.
- Mỗi lĩnh vực có **trạng thái kiểm chứng**:

| Trạng thái | Ý nghĩa | Hiển thị cho tenant |
|---|---|---|
| `not_available` | Chưa nạp hoặc chưa sẵn sàng | Không hiển thị |
| `experimental` | Đã nạp, chưa kiểm chứng đủ | Hiển thị với nhãn "thử nghiệm", cảnh báo khi bật; bot nêu rõ độ tin cậy thấp hơn |
| `verified` | Có bộ câu hỏi chuẩn, luật sư đã soát, đạt ngưỡng ở `04` | Chọn bình thường |

- **Gợi ý chọn nhanh**: giao diện hiển thị vài gợi ý gom các lĩnh vực hay đi cùng nhau (ví dụ "Nhân sự: lao động + BHXH + thuế thu nhập cá nhân"). Bấm vào gợi ý thì hệ thống tự chọn sẵn các lĩnh vực tương ứng; khách vẫn thêm bớt từng lĩnh vực được. Gợi ý chỉ nằm ở tầng giao diện; dữ liệu của tenant chỉ lưu danh sách lĩnh vực đã bật. Gợi ý chỉ chứa lĩnh vực đang ở trạng thái chọn được (`verified`, hoặc `experimental` kèm nhãn).
- **Truy xuất chỉ lọc trong các lĩnh vực tenant đã bật** (cộng tài liệu nội bộ của tenant, nếu có).
- Lĩnh vực mới bật có hiệu lực ngay vì dữ liệu đã nạp sẵn, không cần nạp lại.

### 10.5 Phân loại lĩnh vực và câu hỏi ngoài phạm vi

- Ở đầu luồng xử lý (mục 3), bước phân loại xác định câu hỏi thuộc lĩnh vực nào.
- Nếu thuộc lĩnh vực tenant **đã bật** → xử lý bình thường.
- Nếu thuộc lĩnh vực **chưa bật hoặc chưa hỗ trợ** → bot nói rõ phạm vi đang hỗ trợ và gợi ý đường chuyển người thật; không trả lời bừa.
- Nếu không phân loại được → hỏi lại một câu để làm rõ.
- Phân loại sai làm lọc sai, nên có bộ câu hỏi thử riêng cho bước này (xem `04` mục 7).

### 10.6 Tài liệu nội bộ của tenant khác với luật

- Tài liệu nội bộ là quy định riêng của công ty, **không phải luật**. Khi trích, bot phải ghi rõ loại nguồn: "theo Điều 36 Bộ luật Lao động" khác với "theo nội quy lao động của công ty".
- Hai loại nguồn lưu và hiển thị tách biệt, không trộn lẫn trong cùng một trích dẫn.
- **Khi nội quy trái luật, luật được ưu tiên**; bot nêu rõ sự khác biệt và cảnh báo, không im lặng làm theo nội quy.

### 10.7 Lưu cấu hình và phiên bản

- Bảng `tenant_configs`: `tenant_id`, `version`, `template_id`, `tone`, `fixed_texts`, `handoff_channel`, `status` (`draft`/`active`/`archived`), người tạo, thời điểm.
- Bảng `tenant_fields`: các lĩnh vực đã bật cho tenant.
- Mỗi lần sửa tạo **phiên bản mới**; chỉ một phiên bản `active`; có thể quay lại bản cũ.
- Phiên bản mới chỉ `active` sau khi chạy bộ câu hỏi lõi và bộ câu hỏi riêng của tenant (nếu có) mà không hồi quy (xem `04` mục 7).
- Ghi nhật ký kiểm toán: ai đổi gì, khi nào.

### 10.8 Theo từng giai đoạn

1. **GĐ1–2:** vài lĩnh vực đầu tiên (đã kiểm chứng); nền tảng cài đặt cho từng khách thử bằng file cấu hình để hiểu nhu cầu thật. Cơ chế lọc theo lĩnh vực thiết kế ngay từ đầu dù mới có ít lĩnh vực.
2. **GĐ3:** dashboard chọn lĩnh vực (có gợi ý chọn nhanh), cấu hình phong thái, có phiên bản và quay lui; thêm lĩnh vực mới khi có khách cần và đã kiểm chứng.
3. **GĐ4:** khách nhỏ tự cấu hình theo mẫu; khách doanh nghiệp lớn mua gói cài đặt và tinh chỉnh do nền tảng thực hiện; tính giá theo số lĩnh vực hoặc theo bậc.

## 11. Quyết định liên quan

Xem [docs/adr/](adr/).
