# ADR 0010: Tìm từ khóa bằng BM25 trong bộ nhớ, có dấu và có từ đồng nghĩa

- Trạng thái: Đã chấp nhận
- Ngày: 2026-12-22
- Thay phần tìm từ khóa của ADR 0008; phần vector, RRF và rerank giữ nguyên

## Bối cảnh

Đo lại trước khi sửa: 8/15 câu gốc đúng ở vị trí 1. Nguyên nhân tìm thấy:

- So khớp bỏ dấu làm "phép" (nghỉ phép) trùng "pháp", nên câu về phép năm ra các Điều không liên quan.
- 30 ứng viên được chọn bằng `ts_rank_cd`, vốn ưu tiên đoạn dài lặp nhiều từ phổ biến, nên Điều đúng có khi không vào danh sách.
- Luật không dùng từ đời thường: "nghỉ phép" là "nghỉ hằng năm", "tăng ca" là "làm thêm giờ".

## Quyết định

1. `app/lexical.py`: BM25 trên từ và cặp từ liền nhau, tiêu đề Điều có trọng số cao hơn; thưởng khi câu hỏi nhắc đủ các từ của tiêu đề. Chỉ mục nằm trong bộ nhớ, tự nạp lại khi bảng `chunks` đổi, giống chỉ mục vector.
2. Câu hỏi có dấu thì so khớp có dấu; câu không dấu thì so khớp không dấu.
3. `app/synonyms.py`: bảng từ đời thường -> cách viết trong luật, sửa bằng tay.
4. Cổng "đủ căn cứ" giữ ngưỡng 0,6; độ phủ nay tính theo các ý của câu hỏi (có đồng nghĩa và cặp từ).

## Kết quả đo (chỉ từ khóa, ngày hỏi 22/12/2026)

| Bộ câu hỏi | Vị trí 1 | Top 5 | Từ chối đúng câu ngoài phạm vi |
|---|---|---|---|
| Gốc (15 + 6 câu) | 8 -> 13 | 10 -> 15 | 5 -> 5 |
| Chỉnh (22 + 5 câu) | 7 -> 20 | 13 -> 22 | 2 -> 4 |
| Giữ riêng (32 + 8 câu) | 10 -> 22 | 16 -> 26 | 3 -> 7 |

Bộ giữ riêng gần với thực tế nhất: các tham số được chọn trên hai bộ kia. Tuy vậy câu hỏi và bảng đồng nghĩa do cùng một người soạn nên con số này vẫn có thể lạc quan. Trên hai bộ chỉnh, đổi các tham số trong khoảng đã thử chỉ làm lệch tối đa 1–2 câu.

## Hệ quả

- Mỗi tiến trình API giữ chỉ mục trong RAM; câu hỏi đầu tiên sau khi nạp luật chậm hơn vì phải dựng lại.
- Bốn trong 32 câu giữ riêng bị từ chối nhầm và ba câu ngoài phạm vi trên cả ba bộ vẫn lọt qua cổng.
- Chưa đo lại phần vector và rerank với cách tìm từ khóa mới.
