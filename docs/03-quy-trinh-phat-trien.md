# 03. Quy trình phát triển

## 0. Mô hình phát triển

Chi tiết lý do: [ADR 0006](adr/0006-mo-hinh-phat-trien.md).

**Mô hình chọn: Agile lặp ngắn (Scrumban), kết hợp phát triển dựa trên đánh giá và các cổng go/no-go theo giai đoạn.**

| Thành phần | Nội dung | Vì sao |
|---|---|---|
| Agile lặp 1–2 tuần | Làm ngắn, cho ra kết quả chạy được và đo được rồi điều chỉnh | Yêu cầu còn chưa chắc (lĩnh vực, khách hàng chưa kiểm chứng) nên thiết kế trọn gói từ đầu (thác nước) rủi ro |
| Scrumban | Bảng Kanban có giới hạn việc đang làm + nhịp đầu/cuối vòng nhẹ; không bắt buộc họp hằng ngày hay sprint planning dài | Nhóm nhỏ hoặc làm một mình; nghi lễ Scrum đầy đủ là gánh nặng |
| Phát triển dựa trên đánh giá (eval-driven) | "Tính năng xong" phải kèm kết quả đánh giá không hồi quy ở `eval/` khi đụng vào dữ liệu, prompt, truy xuất, mô hình | Với sản phẩm AI pháp lý, chạy được chưa có nghĩa là đúng |
| Cổng go/no-go | Một số mốc bắt buộc phải đạt trước khi đi tiếp (mục 0.1) | Rủi ro pháp lý cần kiểm soát chặt, nằm trên nền Agile |

### 0.1 Các cổng go/no-go

| Cổng | Khi nào | Điều kiện |
|---|---|---|
| **A. Cho người ngoài thử** | Trước khi bất kỳ ai ngoài nhóm dùng thử | Mục P1 liên quan chất lượng và pháp lý ở `docs/08` đã xử lý; có luật sư cố vấn; đạt ngưỡng chặn ở `docs/04` mục 5; disclaimer có mặt |
| **B. Thương mại hóa** | Trước khi nhận tiền hoặc ký hợp đồng với khách | Mục C ở `docs/08` đã xử lý (pháp lý, bản quyền dữ liệu, điều khoản); checklist ở `docs/05` mục 9 đạt; có quy trình hỗ trợ và xử lý sự cố |
| **C. Mở thêm lĩnh vực** | Trước khi một lĩnh vực chuyển sang `verified` | Điều kiện ở `docs/04` mục 7.1 và ADR 0005 |
| **D. Phát hành một bản** | Mỗi lần lên production | Mục 9 của tài liệu này |

Các cổng này **không bỏ qua được** vì áp lực tiến độ; nếu cần đổi thì ghi quyết định bằng ADR.

## 1. Cách làm việc tổng thể

Làm theo **vòng lặp ngắn (1–2 tuần)**. Mỗi vòng có mục tiêu rõ, kết thúc bằng thứ chạy được và đo được, không kết thúc bằng "đã viết xong mã".

```
Chọn mục tiêu vòng → Chia việc nhỏ → Làm → Review → Chạy đánh giá → Demo/ghi nhận → Retro → Vòng sau
```

## 2. Vòng đời một tác vụ

1. **Ghi tác vụ** (issue/ghi chú) có: mô tả, tiêu chí hoàn thành, ảnh hưởng đến chất lượng trả lời hay không.
2. **Tạo nhánh** từ `main`.
3. **Làm** theo các quy ước ở dưới.
4. **Tự kiểm tra**: chạy test, lint, và bộ đánh giá nếu đụng vào dữ liệu/prompt/truy xuất.
5. **Mở Pull Request**, ghi rõ thay đổi gì, vì sao, đã kiểm tra thế nào.
6. **Review** (người khác, hoặc tự review sau một khoảng nghỉ nếu làm một mình).
7. **Gộp vào `main`**, cập nhật `CHANGELOG.md`, cập nhật tài liệu liên quan.

## 3. Quản lý nhánh (Git)

| Nhánh | Mục đích |
|---|---|
| `main` | Luôn ở trạng thái chạy được; là nguồn để triển khai |
| `feat/<ten-ngan>` | Tính năng mới |
| `fix/<ten-ngan>` | Sửa lỗi |
| `data/<ten-ngan>` | Thay đổi pipeline/dữ liệu |
| `docs/<ten-ngan>` | Chỉ sửa tài liệu |
| `exp/<ten-ngan>` | Thử nghiệm, có thể bỏ |

Quy tắc: không commit thẳng vào `main`; nhánh sống ngắn (vài ngày), gộp thường xuyên.

## 4. Quy ước commit

Theo dạng Conventional Commits:

```
<loai>(<pham-vi>): <mo-ta-ngan-bang-tieng-Anh>

[thân: vì sao thay đổi, ảnh hưởng gì]
```

Loại: `feat`, `fix`, `data`, `docs`, `refactor`, `test`, `chore`, `perf`.

Ví dụ: `data(ingest): split documents by article and clause`

## 5. Chuẩn mã nguồn

- Python: định dạng bằng `ruff format`, lint bằng `ruff`, kiểu dữ liệu kiểm bằng `mypy` (mức vừa phải).
- Mọi truy cập mô hình/AI đi qua lớp trừu tượng (`LLMClient`, `Embedder`, `Reranker`), không gọi SDK rải rác.
- Cấu hình và bí mật lấy từ biến môi trường, **không** ghi khóa API vào mã hay commit.
- Prompt lưu thành file có phiên bản trong repo, không nhúng chuỗi dài trong mã.
- Log không chứa nội dung nhạy cảm của người dùng ở dạng thô.

## 6. Kiểm thử

| Loại | Phạm vi | Khi chạy |
|---|---|---|
| Unit test | Bộ tách Điều/Khoản, lọc hiệu lực, kiểm tra trích dẫn, xác thực API key | Mỗi commit |
| Integration test | API → lõi RAG → DB (dùng dữ liệu mẫu nhỏ) | Mỗi PR |
| Bộ đánh giá chất lượng (`eval/`) | Độ đúng, trích dẫn, từ chối đúng lúc | Khi đổi prompt, mô hình, dữ liệu, truy xuất |
| Kiểm thử cách ly tenant | Tenant A không bao giờ thấy dữ liệu tenant B | Mỗi PR chạm vào truy cập dữ liệu |
| Kiểm thử đối kháng (red team) | Prompt injection, cố moi dữ liệu tenant khác, yêu cầu ngoài phạm vi | Trước mỗi lần phát hành |

## 7. Definition of Done (hoàn thành một tác vụ)

- [ ] Mã chạy và đáp ứng tiêu chí đã ghi.
- [ ] Có test phù hợp; toàn bộ test hiện có vẫn qua.
- [ ] Nếu đụng vào dữ liệu/prompt/truy xuất: đã chạy `eval/`, kết quả không giảm so với mốc gần nhất (hoặc giảm có lý do được ghi nhận).
- [ ] Không có bí mật trong mã/commit.
- [ ] Tài liệu liên quan đã cập nhật; có ADR nếu là quyết định kiến trúc.
- [ ] `CHANGELOG.md` đã cập nhật.
- [ ] CI qua (lint, test, quét bí mật, quét thư viện, build; xem mục 15).
- [ ] Đã được review.
- [ ] Nếu đụng vào cấu hình tenant hoặc ghép prompt: đã kiểm tra rằng cấu hình tenant không ghi đè được lõi nền tảng.

## 8. Quy trình thay đổi prompt hoặc mô hình

Đây là thay đổi dễ làm hỏng chất lượng mà không ai nhận ra, nên có quy trình riêng:

1. Sửa trên nhánh riêng, ghi rõ giả thuyết ("kỳ vọng cải thiện X").
2. Chạy `eval/` trên toàn bộ bộ câu hỏi chuẩn, so sánh với mốc gần nhất.
3. Đọc thủ công các câu bị **tệ đi**, không chỉ nhìn điểm trung bình.
4. Chỉ gộp khi tổng thể tốt hơn hoặc ngang bằng và không có hồi quy ở nhóm câu hỏi quan trọng (hiệu lực, trích dẫn, từ chối).
5. Ghi kết quả vào PR và `CHANGELOG.md`.

## 9. Phát hành

- Môi trường: `local` → `staging` → `production`.
- Mỗi bản phát hành gắn tag phiên bản (`v0.1.0`...), theo Semantic Versioning.
- Phát hành lên production chỉ khi: test qua, `eval/` đạt ngưỡng, đã kiểm tra thủ công một số hội thoại thật trên staging.
- Có kế hoạch quay lui (rollback) cho mỗi bản phát hành. Xem [07](07-moi-truong-va-van-hanh.md).

## 10. Nhịp họp/rà soát (nếu làm nhóm)

| Nhịp | Nội dung |
|---|---|
| Đầu vòng | Chọn mục tiêu, chia việc |
| Giữa vòng | Kiểm tra tiến độ, gỡ vướng (15 phút) |
| Cuối vòng | Demo, xem chỉ số, retro, cập nhật lộ trình |

Nếu làm một mình: ghi nhật ký ngắn cuối mỗi tuần (đã làm gì, chỉ số thay đổi ra sao, vướng gì, vòng sau làm gì).

## 11. Quản lý quyết định

- Quyết định kiến trúc quan trọng ghi thành ADR theo mẫu `docs/adr/0000-template.md`.
- ADR không sửa lại khi đã chấp nhận; nếu đổi hướng thì tạo ADR mới và đánh dấu ADR cũ là "bị thay thế".

## 12. Vai trò (điền khi có nhóm)

| Vai trò | Người | Trách nhiệm |
|---|---|---|
| Chủ sản phẩm | _(chưa phân công)_ | Ưu tiên, khách hàng, lộ trình |
| Kỹ sư backend/AI | _(chưa phân công)_ | Lõi RAG, API, pipeline |
| Frontend | _(chưa phân công)_ | Dashboard, widget |
| Cố vấn pháp lý | _(chưa phân công)_ | Review dữ liệu, bộ đánh giá, disclaimer |

## 13. Quản lý yêu cầu và backlog

### 13.1 Bảng công việc (Kanban)

```
Backlog → Ready → Doing → Review → Eval → Done
```

- **Giới hạn việc đang làm (WIP):** tối đa 3 việc ở cột `Doing` cho nhóm, 2 cho một người. Chưa xong việc cũ thì không kéo việc mới.
- Cột `Eval` chỉ dành cho việc đụng vào dữ liệu, prompt, truy xuất hoặc mô hình: chờ chạy `eval/` và xác nhận không hồi quy.

### 13.2 Phân loại tác vụ

`feature` · `data` · `quality` · `security` · `tech-debt` · `spike` · `docs` · `bug` · `incident`

Mỗi tác vụ ghi: mô tả, tiêu chí hoàn thành, loại, ảnh hưởng đến chất lượng trả lời (có/không), liên kết tới mục ở `docs/` hoặc `docs/08` nếu có.

### 13.3 Thứ tự ưu tiên

1. Sự cố và lỗi gây trả lời sai pháp lý hoặc lộ dữ liệu.
2. Việc đang chặn một cổng go/no-go (mục 0.1), nhất là mục P1 ở `docs/08`.
3. Việc giúp khách thử hoặc khách thật dùng được.
4. Cải thiện chất lượng đã đo (từ phản hồi 👎, bộ đánh giá).
5. Tính năng mới.
6. Nợ kỹ thuật (nhưng có phần thời gian cố định mỗi vòng, xem mục 18).

### 13.4 Definition of Ready (đủ rõ để bắt đầu)

- [ ] Mục tiêu và tiêu chí hoàn thành viết được thành câu kiểm tra được.
- [ ] Biết có đụng vào dữ liệu, prompt, truy xuất, cách ly tenant hoặc bảo mật hay không (để biết cần `eval` hay kiểm thử cách ly).
- [ ] Kích thước đủ nhỏ để xong trong vài ngày; nếu lớn hơn thì tách.
- [ ] Phụ thuộc đã biết (cần luật sư xác nhận, cần dữ liệu từ khách, cần quyết định).

## 14. Thử nghiệm có giới hạn (spike)

Phần AI cần thử nhiều hướng (mô hình embedding, cách tách, prompt, rerank). Để không sa lầy:

- Mỗi spike ghi **câu hỏi cần trả lời** và **thời hạn** (1–3 ngày). Hết hạn thì dừng và ghi kết luận, dù chưa chắc chắn.
- Đo bằng bộ đánh giá (`docs/04` mục 3 cho truy xuất), không đánh giá cảm tính.
- Kết quả ghi lại thành ghi chú ngắn hoặc ADR (nếu dẫn đến quyết định); mã spike nằm ở nhánh `exp/`, không gộp thẳng vào `main`: muốn dùng thì viết lại theo chuẩn và có test.

## 15. CI/CD

### 15.1 Mỗi lần mở hoặc cập nhật Pull Request

| Bước | Công cụ gợi ý | Chặn gộp nếu lỗi |
|---|---|---|
| Lint và định dạng | `ruff` | Có |
| Kiểm thử đơn vị và tích hợp | `pytest` | Có |
| Kiểm thử cách ly tenant (khi PR chạm truy cập dữ liệu) | `pytest` | Có |
| Quét bí mật lộ trong mã | `gitleaks` hoặc tương đương | Có |
| Quét lỗ hổng thư viện | `pip-audit` | Có với mức cao; cảnh báo với mức thấp |
| Build ảnh Docker | `docker build` | Có |
| Tập con bộ đánh giá nhanh (khi PR đụng dữ liệu, prompt, truy xuất, mô hình) | `eval/` (tập rút gọn) | Có nếu hồi quy |

### 15.2 Sau khi gộp vào `main`

- Tự động triển khai lên **staging**.
- Chạy **bộ đánh giá đầy đủ** (có thể theo đêm nếu chạy lâu); kết quả lưu để so với mốc chuẩn.

### 15.3 Lên production

- **Thủ công, có phê duyệt**, từ một tag phiên bản đã qua staging; tuân thủ cổng D ở mục 0.1.
- Có sẵn kế hoạch quay lui (`docs/07` mục 5).

_(Pipeline cụ thể sẽ được viết khi dự án có kho mã trên dịch vụ lưu trữ; hiện chưa có.)_

## 16. Bảo mật trong quy trình phát triển

- Không đưa khóa, mật khẩu, dữ liệu thật của khách vào mã, test hay ví dụ; dùng dữ liệu hư cấu hoặc đã ẩn danh.
- Tác vụ chạm cách ly tenant, xác thực, khóa API, hoặc xử lý prompt do đối tác cung cấp: **ghi rõ rủi ro trong PR** và có người khác review.
- Mỗi tính năng mới tự hỏi: dữ liệu của tenant A có thể lọt sang tenant B không? Nội dung do người dùng hoặc đối tác nhập có thể điều khiển bot không?
- Chạy bộ kiểm thử đối kháng (prompt injection, thử moi dữ liệu tenant khác) trước mỗi lần phát hành (`docs/05` mục 3).
- Cập nhật thư viện định kỳ (ít nhất mỗi vòng) và ngay khi có lỗ hổng mức cao.

## 17. Sửa lỗi khẩn và sự cố dữ liệu luật sai

### 17.1 Hotfix mã

1. Tạo nhánh `hotfix/<ten>` từ tag đang chạy ở production.
2. Sửa tối thiểu, có test tái hiện lỗi; chạy `eval/` ở nhóm liên quan.
3. Review nhanh (ít nhất một người khác nếu có), phát hành, rồi gộp ngược vào `main`.
4. Viết biên bản ngắn nếu là sự cố P1/P2 (`docs/07` mục 8).

### 17.2 Dữ liệu luật sai hoặc lỗi thời (sự cố nghiêm trọng)

1. **Khoanh vùng ngay:** đánh dấu văn bản hoặc đoạn bị nghi sai là cách ly (không được truy xuất); nếu rộng thì hạ lĩnh vực về `experimental`.
2. **Xác nhận:** đối chiếu bản gốc; nhờ luật sư xác nhận nếu liên quan đến nội dung pháp lý.
3. **Sửa dữ liệu** và nạp lại ở staging; chạy bộ đánh giá nhóm liên quan.
4. **Đưa lên production**, mở lại phần đã cách ly.
5. **Đánh giá hậu quả:** từ nhật ký, tìm các câu trả lời đã dùng dữ liệu sai; thông báo khách bị ảnh hưởng nếu cần.
6. **Phòng ngừa:** thêm câu hỏi vào bộ chuẩn, thêm kiểm tra vào pipeline nạp.

## 18. Nợ kỹ thuật

- Ghi mỗi khoản nợ thành tác vụ loại `tech-debt`, nêu rõ rủi ro nếu không trả.
- Dành khoảng **20% thời gian mỗi vòng** cho nợ kỹ thuật và sửa chất lượng.
- Rà lại danh sách nợ mỗi quý; khoản nào không còn liên quan thì đóng.
- Đường tắt tạm thời phải có ghi chú trong mã (`TODO(ten, ngay)`) và tác vụ tương ứng.

## 19. Chỉ số quy trình

Xem lại mỗi cuối vòng (ghi vào nhật ký tiến độ ở `docs/06`):

| Chỉ số | Ý nghĩa |
|---|---|
| Thời gian từ bắt đầu đến gộp một tác vụ (lead time) | Quy trình có chậm không |
| Số bản phát hành mỗi vòng | Có ra sản phẩm đều đặn không |
| Số lần hồi quy chất lượng bị bắt ở `Eval` so với lọt ra production | Bộ đánh giá có hiệu quả không |
| Thời gian xử lý sự cố P1 và P2 | Khả năng phản ứng |
| Tỷ lệ 👎 và "không đủ căn cứ" trong vận hành | Chất lượng thực tế |
| Chi phí trung bình mỗi câu trả lời | Sức khỏe tài chính |
| Số việc P1 còn mở ở `docs/08` | Mức sẵn sàng qua các cổng |

## 20. Hướng dẫn cho người mới tham gia

1. Đọc theo thứ tự: `README.md` → `docs/00` → `docs/01` → `docs/02` → tài liệu này → `docs/08`.
2. Cài môi trường theo `docs/07` mục 2 và chạy được `pytest`.
3. Nhận một việc nhỏ loại `docs` hoặc `bug` để làm quen quy trình đến khi gộp.
4. Đọc các ADR trong `docs/adr/` để hiểu lý do các quyết định.
5. Biết rõ ba điều: cổng go/no-go (mục 0.1), nguyên tắc "không có nguồn thì không trả lời chắc chắn" (`README.md`), và không bao giờ đưa dữ liệu thật hoặc khóa vào mã.
