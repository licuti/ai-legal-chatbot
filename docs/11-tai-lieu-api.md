# 11. Tài liệu API cho đối tác

Phiên bản hiện tại: `/v1`. Tất cả phản hồi lỗi có dạng:

```json
{"error": {"code": "rate_limited", "message": "Quá nhiều yêu cầu, thử lại sau 12 giây."}}
```

## 1. Hai loại khóa

| Khóa | Tiền tố | Dùng ở đâu | Dùng cho |
|---|---|---|---|
| Bí mật | `sk_live_...` | Chỉ máy chủ của bạn | `/v1/chat` (gói Chuyên nghiệp), `/v1/tenant/...` |
| Công khai | `pk_live_...` | Nhúng trong trang web | Chỉ `/v1/widget/session` |

Khóa gửi qua header `Authorization: Bearer <khóa>`. Khóa chỉ hiện **một lần** khi tạo; hệ thống chỉ lưu bản băm. Khóa `pk_` chỉ có tác dụng trên các domain bạn đã đăng ký (xem mục 4).

## 2. Hỏi đáp từ máy chủ — `POST /v1/chat` (khóa `sk_`)

```bash
curl -s https://API/v1/chat \
  -H "Authorization: Bearer sk_live_..." -H "Content-Type: application/json" \
  -d '{"question": "Thời giờ làm việc bình thường là bao nhiêu giờ một ngày?", "session_id": "tuy-chon", "as_of": "2026-12-21"}'
```

| Trường | Bắt buộc | Mô tả |
|---|---|---|
| `question` | có | Câu hỏi, tối đa `MAX_INPUT_CHARS` (mặc định 4000) ký tự |
| `session_id` | không | Mã phiên do bạn đặt, chỉ để thống kê; tối đa 128 ký tự |
| `user_ref` | không | Mã tham chiếu người dùng của bạn (không lưu nội dung) |
| `history` | không | Các lượt trước, cũ nhất đứng đầu: `[{"question": "...", "answer": "...", "clarifying_questions": ["..."]}]`, tối đa 20 lượt. Chỉ 3 lượt cuối được dùng để hiểu câu hỏi nối tiếp; máy chủ không lưu |
| `as_of` | không | Ngày áp dụng pháp luật (`YYYY-MM-DD`); mặc định hôm nay |

Phản hồi:

```json
{
  "answer": "…[1]",
  "status": "answered",
  "as_of": "2026-12-21",
  "source_scope": "van_ban_trung_uong",
  "citations": [{"document": "Bộ luật Lao động 2019", "doc_number": "45/2019/QH14", "article": "Điều 105",
                 "effective_status": "in_force", "effective_from": "2021-01-01", "version_from": "2026-07-01",
                 "source_quality": "official_text", "text_excerpt": "…", "chunk_id": 123}],
  "handoff": {"recommended": false, "reason": null, "channel": null},
  "clarifying_questions": [],
  "resolved_question": null,
  "warnings": [],
  "disclaimer": "Thông tin chỉ mang tính tham khảo, không thay thế tư vấn của luật sư.",
  "request_id": "…"
}
```

`status`:
- `answered`: có câu trả lời kèm trích dẫn.
- `small_talk`: người dùng chỉ chào, cảm ơn hoặc hỏi bot là ai; có câu đáp, `citations` rỗng.
- `needs_clarification`: câu hỏi quá thiếu dữ kiện để tra cứu; `citations` rỗng, hãy hiển thị `clarifying_questions`.
- `insufficient_basis`: chưa đủ căn cứ trong dữ liệu hiện có; `citations` rỗng. **Hãy hiển thị thông báo này thay vì tự trả lời thay.**
- `handoff_recommended`: vụ việc rủi ro cao (khởi kiện, hình sự…); nên chuyển người tư vấn. `handoff.channel` là kênh bạn cấu hình ở mục 5.

`clarifying_questions` (tối đa 3) cũng có thể đi kèm `answered`: bot nêu quy định chung rồi hỏi thêm dữ kiện. Khi người dùng trả lời, gửi câu đó làm `question` và gửi lượt trước trong `history`.
`resolved_question` là câu hỏi nối tiếp sau khi được viết lại cho đủ nghĩa; `null` nếu dùng nguyên câu gốc. Bước này thêm một lượt gọi mô hình, chỉ khi có `history`.

`warnings` có thể báo lĩnh vực đang thử nghiệm hoặc nguồn trích dẫn chưa đối chiếu. Bạn nên hiển thị `disclaimer` và `warnings` cho người dùng cuối.

Mã lỗi thường gặp: `401 missing_api_key | invalid_api_key`, `403 wrong_key_type`, `409 no_fields_enabled`, `422 question_too_long`, `429 rate_limited` hoặc `demo_limit_reached` (khóa hỏi thử hết lượt trong ngày), đều kèm header `Retry-After`, `502 llm_error`, `503 llm_unavailable`.

### Trả lời dạng luồng — `POST /v1/chat/stream`

Cùng tham số, cùng khóa và giới hạn như `/v1/chat`, nhưng phản hồi là Server-Sent Events
(`Content-Type: text/event-stream`):

```
event: delta
data: {"text": "Theo Bộ luật Lao động 2019 "}

event: final
data: { …đúng như phản hồi của /v1/chat… }
```

- `delta`: mẩu chữ thô của câu trả lời, phát ngay khi mô hình sinh ra. **Chưa được kiểm tra trích dẫn**, có thể
  chứa dấu `[n]` không hợp lệ. Chỉ dùng để hiển thị tạm.
- `final`: kết quả cuối, đã kiểm tra trích dẫn; **thay toàn bộ chữ đã hiển thị bằng `final.answer`** và dùng
  `citations`, `status`, `warnings`, `handoff` từ đây. Nếu không đủ căn cứ, chỉ có `final` (không có `delta`).
- `error`: lỗi giữa chừng (`{"error": {"code": "llm_error", "message": "…"}}`); không có `final` sau đó.
- Lỗi trước khi bắt đầu luồng (401, 403, 409, 422, 429) vẫn trả mã HTTP thường với JSON như `/v1/chat`.
- Đặt reverse proxy (Nginx) không đệm phản hồi: server đã gửi `X-Accel-Buffering: no`; với Caddy dùng
  `flush_interval -1`.

Widget dùng `POST /v1/widget/chat/stream` (token phiên, cùng quy tắc Origin) và tự rơi về phản hồi thường nếu
trình duyệt không hỗ trợ đọc luồng.

## 3. Widget nhúng (khóa `pk_`)

```html
<script src="https://API/widget.js" data-key="pk_live_..." async></script>
```

Tùy chọn: `data-api` (mặc định cùng máy chủ với `widget.js`), `data-title`, `data-color` (mã màu `#rrggbb`), `data-position` (`left`|`right`), `data-placeholder`, `data-welcome`, `data-suggestions` (câu gợi ý, ngăn cách bằng `|`; `off` để tắt), `data-history="off"` (không giữ hội thoại khi chuyển trang), `data-label` (chữ trên nút mở khung chat), `data-signup` (liên kết đăng ký, chỉ dùng với khóa hỏi thử). Mục Khung chat trong `/dashboard` tạo sẵn mã nhúng này.

Widget tự gọi hai endpoint dưới đây (bạn chỉ cần gọi trực tiếp nếu tự viết giao diện):

1. `POST /v1/widget/session` — header `Authorization: Bearer pk_...` và `Origin` (trình duyệt tự gửi). Body tùy chọn `{"session_id": "..."}`. Trả `{"token", "session_id", "expires_in", "disclaimer", "suggestions", "fields"}` (`fields` là tên các lĩnh vực đang bật). Token ký HMAC, gắn với Origin, mặc định sống 30 phút.
2. `POST /v1/widget/chat` — header `Authorization: Bearer <token>`, body `{"question": "...", "as_of": "...", "history": [...]}`. Phản hồi giống `/v1/chat`.
3. `POST /v1/widget/feedback` — cùng token, body `{"request_id": "...", "helpful": false, "reason": "incomplete"}`. `reason` tùy chọn: `incorrect | incomplete | unclear | other`. Chỉ đánh giá được câu trả lời của chính phiên đó (`404 answer_not_found`); gửi lại thì ghi đè.

Lỗi riêng: `403 origin_not_allowed | origin_required | origin_mismatch`, `401 invalid_session` (token hết hạn hoặc khóa đã bị thu hồi: xin lại token mới), `429 daily_quota_reached` (hết câu hỏi trong ngày, xem mục 5).

Widget lưu mã phiên ẩn danh trong `localStorage`; nội dung hội thoại chỉ nằm trong `sessionStorage` của tab đó (tối đa 20 lượt, mất khi đóng tab hoặc bấm "Cuộc trò chuyện mới"). Ba lượt gần nhất được gửi kèm câu hỏi mới để chatbot hiểu câu nối tiếp; máy chủ chuyển chúng tới nhà cung cấp mô hình và không lưu lại. Giao diện dùng Shadow DOM nên không đụng CSS của trang bạn, và mọi nội dung từ máy chủ được chèn bằng `textContent` (không chạy HTML/JS).

## 4. Quản lý tenant (khóa `sk_`)

> Không muốn gọi API bằng tay: mở `https://API/dashboard`, dán khóa `sk_`, và làm các việc dưới đây trên giao diện
> (phong thái, lĩnh vực, domain, tạo/thu hồi khóa, mã nhúng widget, thống kê). Khóa chỉ nằm trong `sessionStorage` của tab.

| Method & đường dẫn | Chức năng |
|---|---|
| `GET /v1/tenant` | Tổng quan: cấu hình, danh sách lĩnh vực (kèm trạng thái và đã bật chưa), domain |
| `PUT /v1/tenant/config` | Đổi `tone` (≤200 ký tự, một dòng), `disclaimer` (≤500), `handoff` (tối đa 10 cặp khóa/giá trị). Cần gói Cơ bản trở lên; gói thấp hơn chỉ giữ hoặc xóa được giá trị cũ |
| `PUT /v1/tenant/fields` | Đặt lại danh sách lĩnh vực `{"fields": ["lao_dong", ...]}`; lĩnh vực `not_available` bị từ chối |
| `POST /v1/tenant/origins` | Thêm domain được nhúng widget `{"origin": "https://www.congty.vn"}` (scheme + host [+ cổng], không đường dẫn) |
| `DELETE /v1/tenant/origins?origin=...` | Gỡ domain |
| `GET /v1/tenant/keys` | Danh sách khóa (tiền tố, loại, nhãn, lần dùng gần nhất; không có khóa đầy đủ) |
| `POST /v1/tenant/keys` | Tạo khóa `{"kind": "pk"|"sk", "label": "..."}`; khóa đầy đủ chỉ hiện một lần |
| `DELETE /v1/tenant/keys/{id}` | Thu hồi khóa (không thu hồi được khóa đang dùng để gọi) |
| `GET /v1/tenant/billing` | Gói đang dùng, số câu đã hỏi hôm nay (`questions_today`), danh sách gói, yêu cầu đổi gói đang chờ, hóa đơn, tài khoản nhận tiền |
| `POST /v1/tenant/billing/plan-request` | Yêu cầu đổi gói `{"plan": "widget"}`; gói chỉ đổi sau khi người vận hành xác nhận |
| `GET /v1/tenant/usage?days=30` | Số yêu cầu theo ngày và trạng thái, độ trễ trung bình, số đánh giá `helpful` / `unhelpful`; `reasons` đếm lý do đánh giá chưa tốt theo ngày |

Bạn chỉ chỉnh được phong thái, câu miễn trừ, kênh chuyển người thật, lĩnh vực và domain. Quy tắc nền tảng (chỉ trả lời dựa trên nguồn, bắt buộc trích dẫn, không bịa) không thay đổi được theo tenant — xem `docs/adr/0004`.

## 5. Giới hạn và quyền riêng tư

- **Số câu hỏi mỗi ngày theo gói**, tính chung khung chat và API, tính lại từ 0 giờ Việt Nam:

  | Gói | Câu hỏi mỗi ngày (mặc định) | API từ máy chủ | Phong thái, kênh liên hệ riêng |
  |---|---|---|---|
  | Dùng thử (`trial`) | 50 | Không | Không |
  | Cơ bản (`widget`) | 300 | Không | Có |
  | Chuyên nghiệp (`api`) | 1000 | Có | Có |

  Hết lượt trả `429 daily_quota_reached` kèm `Retry-After` (số giây tới 0 giờ). Tính năng ngoài gói trả `403 plan_feature_locked`. Câu gặp lỗi khi tạo câu trả lời vẫn tính một lượt.

- Giới hạn mặc định: 60 yêu cầu/phút cho mỗi khóa `sk_` hoặc mỗi phiên widget, 600/phút cho cả tenant. Vượt quá trả `429` kèm `Retry-After`.
- Nhật ký yêu cầu chỉ lưu: tenant, mã phiên, trạng thái, độ trễ, thời điểm, đánh giá của người hỏi (hữu ích hay không, mã lý do). **Không lưu nội dung câu hỏi hay câu trả lời** (xem `docs/05`).
- Khóa `pk_` nằm trong mã nguồn trang web nên ai cũng đọc được; Origin chỉ ngăn nhúng trái phép từ trình duyệt. Lớp chống dùng ké chính là số câu hỏi mỗi ngày theo gói; hãy thu hồi khóa nếu thấy dùng bất thường, khóa ngừng ngay.
