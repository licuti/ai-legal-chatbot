# ADR 0015: Tra cứu được phụ lục của Luật Đầu tư

- **Trạng thái:** Đề xuất (chưa làm, chờ Licuti quyết định)
- **Ngày:** 2026-12-25
- **Người quyết định:** Licuti

## Bối cảnh

Luật Đầu tư 143/2025/QH15 có bốn phụ lục: I chất ma túy cấm, II hóa chất và khoáng vật cấm, III loài hoang dã cấm khai thác từ tự nhiên để kinh doanh, IV ngành, nghề đầu tư kinh doanh có điều kiện. Bộ tách hiện để phụ lục ở file riêng (623 dòng), bot chưa tìm được. Người hỏi hay hỏi đúng phần này: "mở tiệm cầm đồ có cần điều kiện không?".

Bảng `chunks` bắt buộc có số Điều, và câu trả lời trích dẫn theo Điều. Các dòng phụ lục rất ngắn (tên chất, tên loài) nên nếu trộn thẳng vào kho, chúng dễ lấn các Điều khi tìm theo từ khóa.

## Các lựa chọn đã cân nhắc

1. **Mỗi phụ lục là một đoạn dài.** Dễ làm nhất, nhưng đoạn quá dài: tìm kém và tốn tiền gửi cho AI.
2. **Mỗi dòng là một đoạn.** Tìm chính xác, nhưng thêm hàng trăm đoạn vài chữ, thiếu ngữ cảnh "cấm" hay "có điều kiện".
3. **Gộp 15 đến 25 dòng liền nhau thành một đoạn, lặp lại tên phụ lục và tiêu đề cột ở đầu.** Đoạn có ngữ cảnh, độ dài gần bằng một Điều. Cần quy ước trích dẫn cho phụ lục.

## Đề xuất

Chọn cách 3, theo từng bước:

1. Tách theo dòng "Phụ lục I…IV", giữ tiêu đề nhóm (họ, lớp, mục A/B) làm `path`.
2. Ghi `article` là `PL4`, `citation` là "Phụ lục IV, mục 7 Luật Đầu tư"; không cần đổi cấu trúc bảng. Chỗ kiểm tra số Điều khi nạp phải chấp nhận tiền tố `PL`.
3. Khi tìm thấy một dòng của Phụ lục IV thì đưa kèm Điều 7 (điều kiện kinh doanh); Phụ lục I đến III thì kèm Điều 6 (ngành, nghề cấm). Câu trả lời nêu cả hai căn cứ.
4. Không thấy trong Phụ lục IV thì không được kết luận "không cần điều kiện": bot nói chưa thấy trong danh mục và khuyên kiểm tra lại, vì tên ngành trong luật có thể khác cách gọi thường ngày.
5. Đo trước khi bật: khoảng 30 câu hỏi (ngành có điều kiện, ngành cấm, ngành không có trong danh mục), và chạy lại bộ câu hỏi hiện có để chắc các Điều khác không bị đẩy xuống.

Cách này dùng lại được cho phụ lục của Luật Phí và lệ phí, Luật Giá, Luật Quy hoạch, Luật Thống kê và các nghị định.

## Hệ quả

- Danh mục có phiên bản theo ngày: từ 01/03/2027 và 31/03/2027 có luật sửa Luật Đầu tư (24/2026/QH16, 34/2026/QH16), phải nạp thêm bản mới.
- Danh mục chỉ nói ngành nào có điều kiện; điều kiện cụ thể nằm ở nghị định từng ngành, chưa có trong kho.
