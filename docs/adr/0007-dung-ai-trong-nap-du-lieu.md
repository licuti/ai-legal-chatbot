# ADR 0007: Dùng AI trong nạp dữ liệu — AI đề xuất, code kiểm tra, người duyệt

- Trạng thái: Đã chấp nhận (tạm thời, sau thí nghiệm nhỏ)
- Ngày: 2026-12-21

## Bối cảnh

Bộ tách bằng code (`ingest/splitter.py`) chạy đúng trên văn bản sạch (Word, PDF có chữ):
Luật BHXH 2024 141/141 Điều, Bộ luật Lao động bản Word 220/220 Điều, không cảnh báo.
Trên bản scan (OCR) code vẫn tìm đủ Điều nhưng nội dung còn lỗi dấu (đo được: ~12% từ sai ở các Điều
được chọn thử; trung bình toàn văn bản độ giống bản Word 0,95).

## Quyết định

1. **Code làm trước.** Tách, kiểm tra thứ tự, kiểm tra thiếu/trùng. Không có cảnh báo thì dùng luôn.
2. **AI chỉ đề xuất** khi nguồn xấu (OCR, bố cục lạ) hoặc cần rút metadata. Chữ trong kho luôn xuất phát từ
   nguồn gốc; AI không viết lại tự do.
3. **Code kiểm tra bản AI** (`ingest/guard.py`) trước khi nhận:
   - chỉ sửa dấu hoặc bỏ ký tự rác: tự nhận (accept);
   - đổi chữ cái gốc, thêm/bớt từ, bỏ dòng, đổi dấu câu: chuyển người duyệt (needs_review);
   - đổi bất kỳ chữ số nào: chặn (reject).
4. **Nguồn ưu tiên:** Word / PDF có chữ từ nguồn chính thống. OCR là phương án cuối và phải được đánh dấu
   "nguồn chưa đáng tin" trong metadata.
5. Không nhận dữ liệu vào kho đang phục vụ nếu còn cảnh báo chưa xử lý.

## Thí nghiệm (2026-12-21, quy mô nhỏ)

- Mẫu: 6 Điều ngắn của Bộ luật Lao động (bản scan VBHN), chọn theo độ giống bản Word thấp (0,86–0,92).
- AI (Claude) sửa mà không xem bản Word; sau đó đối chiếu với bản Word 2019.
- Kết quả: lỗi từ 54 -> 0 trên 448 từ (12,1% -> 0%). Guard: 4 Điều accept, 2 Điều needs_review
  (một dấu phẩy thừa, một tiêu đề Mục lọt vào thân Điều). Hai thử sửa sai có chủ đích (đổi "Chính phủ"
  thành "Bộ Tư pháp"; đổi chữ thành số) bị chuyển duyệt / bị chặn.

Hạn chế của thí nghiệm: mẫu nhỏ, chỉ chọn Điều ngắn, lỗi chủ yếu là sai dấu (loại dễ nhất); chưa chạy
qua API tự động (người thực hiện là phiên làm việc này, không phải một job lặp lại được); chưa thử trường
hợp OCR làm mất hoặc đổi chữ số, và chưa thử tách biệt "lỗi OCR" với "nội dung đã được luật sửa đổi".
Cần lặp lại ở quy mô lớn hơn, qua API, trước khi dựa vào kết quả này.

## Hệ quả

- Cần một bước gọi AI có cấu hình (khóa API, giới hạn chi phí), chưa làm.
- Bộ kiểm tra `guard` phải được chạy trên mọi đề xuất của AI; bổ sung test khi gặp loại lỗi mới.
