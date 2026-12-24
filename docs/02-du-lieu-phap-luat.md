# 02. Dữ liệu pháp luật và pipeline nạp

Mô hình AI không tự học luật. Kiến thức pháp luật đến từ **kho dữ liệu do dự án nạp và cập nhật**. Chất lượng của tài liệu này quyết định chất lượng của cả sản phẩm.

## 1. Nguồn dữ liệu

| Nguồn | Ghi chú | Trạng thái rà soát bản quyền |
|---|---|---|
| CSDL quốc gia về văn bản pháp luật (vbpl.vn) | Nguồn chính thống | Xem ngày 24/12/2026: robots.txt cho đọc trang văn bản, cấm `/api/`. Chưa thấy điều khoản riêng về dùng lại |
| Cổng thông tin điện tử Chính phủ / Công báo | Văn bản mới, bản gốc, văn bản hợp nhất | Xem ngày 24/12/2026: cho phát hành lại nếu ghi rõ nguồn 'congbao.chinhphu.vn'; robots.txt cho phép |
| Cơ sở dữ liệu thương mại (nếu có) | Có thể cần giấy phép | _Chưa rà soát_ |
| Tài liệu riêng của khách hàng | Thuộc về khách, tách biệt theo tenant | Theo hợp đồng |

> Trước khi thương mại hóa, **bắt buộc** rà soát điều khoản sử dụng và bản quyền của từng nguồn, rồi ghi kết quả vào bảng trên.

## 2. Các bước pipeline

```
Thu thập → Làm sạch → Tách theo cấu trúc → Gắn metadata → Embedding → Lưu & lập chỉ mục → Kiểm tra
```

### 2.1 Thu thập
- Lưu **bản gốc không chỉnh sửa** vào `data/raw/`, kèm URL nguồn, thời điểm tải, mã băm (hash).
- Tải có giới hạn tốc độ, tôn trọng robots.txt và điều khoản nguồn.

### 2.2 Làm sạch
- Chuyển PDF/Word/HTML sang văn bản thuần.
- Bỏ header, footer, số trang; chuẩn hóa Unicode tiếng Việt (NFC), khoảng trắng, dấu gạch.
- PDF scan: dùng OCR, đánh dấu `ocr=true` và kiểm tra thủ công mẫu vì dễ sai số điều, số tiền.

### 2.3 Tách theo cấu trúc pháp luật
- Nhận dạng Phần/Chương/Mục/Điều/Khoản/Điểm bằng quy tắc (regex) và kiểm tra tính liên tục của số điều.
- **Đơn vị lưu mặc định: một Điều** (kèm Khoản). Điều quá dài thì tách theo Khoản nhưng giữ tiêu đề Điều và đường dẫn đầy đủ.
- Mỗi đoạn phải mang ngữ cảnh: tên văn bản + đường dẫn (ví dụ "Bộ luật Lao động 2019 › Chương III › Điều 36 › Khoản 1").
- Không cắt theo số ký tự cố định, vì sẽ làm đứt điều luật.

### 2.4 Metadata bắt buộc

| Trường | Ý nghĩa |
|---|---|
| `doc_number` | Số hiệu văn bản |
| `doc_type` | Luật, Bộ luật, Nghị định, Thông tư… |
| `title` | Tên văn bản |
| `issuing_body` | Cơ quan ban hành |
| `issued_date` | Ngày ban hành |
| `effective_date` | Ngày có hiệu lực |
| `expiry_date` | Ngày hết hiệu lực (nếu có) |
| `status` | `in_force`, `expired`, `partially_amended`, `not_yet_effective` |
| `hierarchy_level` | Cấp văn bản (luật, nghị định, thông tư...) dùng khi có xung đột |
| `field` | Lĩnh vực (lao động, đất đai, thuế…); có thể nhiều nhãn, xem mục 3.4 |
| `amended_by` / `replaces` / `guides` | Quan hệ với văn bản khác |
| `source_url`, `fetched_at`, `content_hash` | Truy vết nguồn |

### 2.5 Embedding và lập chỉ mục
- Embedding đa ngôn ngữ có hỗ trợ tiếng Việt tốt; **chọn mô hình dựa trên thử nghiệm với bộ câu hỏi chuẩn**, không chọn theo cảm tính.
- Lập chỉ mục kép: vector (ý nghĩa) và từ khóa/full-text (bắt đúng "Điều 36", số hiệu văn bản).
- Ghi lại tên và phiên bản mô hình embedding đã dùng; đổi mô hình = phải nạp lại toàn bộ.

### 2.6 Kiểm tra sau nạp
- Số điều trích ra khớp với số điều của văn bản gốc.
- Không có điều trùng hoặc thiếu số.
- Mẫu ngẫu nhiên 5% đoạn được đối chiếu thủ công với bản gốc.
- Báo cáo nạp lưu lại để truy vết.

## 3. Xử lý hiệu lực (điểm rủi ro số một)

- Mỗi truy vấn mặc định chỉ lấy văn bản `in_force` tại thời điểm hỏi.
- Văn bản hết hiệu lực **không xóa**, chỉ đổi trạng thái, vì có thể cần tra cứu theo thời điểm xảy ra sự việc.
- Văn bản sửa đổi, bổ sung: ghi quan hệ `amended_by`; khi trích điều đã bị sửa phải trích kèm văn bản sửa đổi hoặc cảnh báo.
- Nếu không xác định được hiệu lực → câu trả lời phải nói rõ "chưa xác định được hiệu lực".

### 3.1 Hỏi theo thời điểm (`as_of`)

Người dùng thường hỏi về việc đã xảy ra ("hợp đồng ký năm 2021"), khi đó luật áp dụng có thể khác luật hiện hành.

- API nhận tham số tùy chọn `as_of` (ngày). Không truyền thì dùng ngày hiện tại.
- Truy xuất lọc văn bản có `effective_date <= as_of` và (`expiry_date` trống hoặc `expiry_date > as_of`), đồng thời chọn đúng **phiên bản của điều luật tại thời điểm đó** (cần lưu lịch sử sửa đổi, không ghi đè).
- Khi câu hỏi nhắc một mốc thời gian trong quá khứ mà người dùng không truyền `as_of`, bot hỏi lại hoặc nêu rõ đang trả lời theo luật hiện hành.
- Câu trả lời luôn ghi rõ mốc thời gian đã áp dụng.

### 3.2 Thứ bậc và xung đột giữa các văn bản

- Lưu `hierarchy_level` cho mỗi văn bản (Hiến pháp, Bộ luật/Luật, Pháp lệnh/Nghị quyết, Nghị định, Quyết định của Thủ tướng, Thông tư, văn bản địa phương).
- Quy tắc ưu tiên cần mã hóa, và luật sư xác nhận: văn bản cấp cao hơn thắng cấp thấp hơn; cùng cấp thì văn bản ban hành sau thắng văn bản ban hành trước; quy định chuyên ngành thắng quy định chung khi luật cho phép.
- Khi hai đoạn truy xuất mâu thuẫn, bot **nêu rõ cả hai và nói văn bản nào được ưu tiên**, không chọn ngầm. Trường hợp không chắc về thứ bậc thì dùng trạng thái `insufficient_basis` và khuyến nghị gặp luật sư.
- Thêm nhóm câu hỏi "xung đột" vào bộ đánh giá (xem `04`).

### 3.3 Nguồn ngoài văn bản luật

Công văn hướng dẫn, án lệ, bản án và văn bản địa phương có thể ảnh hưởng đến câu trả lời.

- MVP: chỉ nạp văn bản quy phạm pháp luật trung ương trong lĩnh vực đã chọn.
- Bot phải **nêu rõ phạm vi nguồn** khi trả lời ("dựa trên các văn bản pháp luật trung ương đã được nạp, chưa bao gồm án lệ và quy định địa phương").
- Các loại nguồn khác chỉ nạp ở giai đoạn sau, mỗi loại là một quyết định riêng (ghi vào `docs/08`, mục A4).

### 3.4 Lĩnh vực, gợi ý chọn nhanh và trạng thái kiểm chứng

- **Một kho luật chung cho nhiều lĩnh vực.** Việc nạp dữ liệu rộng không đồng nghĩa với việc mở lĩnh vực đó cho khách.
- Mỗi đoạn luật mang một hoặc nhiều nhãn `field` (một bộ luật có thể thuộc nhiều lĩnh vực).
- Danh mục lĩnh vực quản lý riêng, mỗi lĩnh vực có trạng thái `not_available` / `experimental` / `verified` (định nghĩa ở `01-kien-truc.md` mục 10.4).
- Chuyển sang `verified` chỉ khi đạt điều kiện ở `04-danh-gia-chat-luong.md` mục 7.1 và có luật sư xác nhận.
- Các lĩnh vực hay đi cùng nhau được đưa vào **gợi ý chọn nhanh** trên giao diện (chỉ là lối tắt, không ảnh hưởng đến dữ liệu hay truy xuất). Việc đầu tiên là chọn những lĩnh vực mở đầu và 10–20 văn bản chính của chúng (xem mục 7).
- Nhãn lĩnh vực là dữ liệu do nền tảng gán và duyệt, tenant không sửa được.

## 4. Cập nhật dữ liệu

| Việc | Tần suất | Cách làm |
|---|---|---|
| Quét văn bản mới/thay đổi | Hằng ngày hoặc hằng tuần | Job nền, so sánh `content_hash` |
| Cập nhật trạng thái hiệu lực | Cùng lần quét | Tự động + hàng đợi review cho văn bản sửa đổi |
| Nạp lại toàn bộ | Khi đổi mô hình embedding hoặc đổi cách tách | Chạy ở môi trường staging, so sánh bằng `eval/` rồi mới chuyển |

Mọi thay đổi dữ liệu lớn phải chạy lại bộ đánh giá ([04](04-danh-gia-chat-luong.md)) trước khi đưa lên production.

## 5. Tài liệu riêng của khách hàng

- Tài liệu nội bộ là **quy định riêng của công ty, không phải luật**. Lưu tách biệt khỏi kho luật, gắn nhãn loại nguồn `internal`; khi trích dẫn phải ghi rõ là nội quy/quy trình của công ty.
- Khi nội dung nội bộ trái luật, bot ưu tiên luật và cảnh báo sự khác biệt.
- Tải lên qua API, chạy cùng pipeline, lưu với `tenant_id`.
- Không dùng dữ liệu của tenant để huấn luyện hoặc phục vụ tenant khác.
- Khi khách xóa tài liệu hoặc chấm dứt hợp đồng: xóa dữ liệu và embedding tương ứng theo chính sách ở [05](05-bao-mat-va-phap-ly.md).

## 6. Phân vai dữ liệu

| Việc | Người phụ trách |
|---|---|
| Chọn nguồn, rà soát bản quyền | _(chưa phân công)_ |
| Viết và bảo trì pipeline | _(chưa phân công)_ |
| Review nội dung pháp lý, xác nhận hiệu lực | Luật sư cố vấn _(chưa có)_ |

## 7. Việc cần làm đầu tiên

- [x] Lĩnh vực đầu tiên đã chốt tạm: lao động, bảo hiểm xã hội, thuế thu nhập cá nhân (`00` mục 5.2).
- [ ] Chốt danh sách 10–20 văn bản chính (liệt kê ở `data/raw/README.md`).
- [ ] Rà soát bản quyền nguồn.
- [ ] Viết bộ tách Điều/Khoản và test với 3 văn bản mẫu.
- [ ] Dựng bảng `legal_documents`, `legal_chunks`.
