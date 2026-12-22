# ADR 0011: Hội thoại nhiều lượt và hỏi lại khi thiếu dữ kiện

- Trạng thái: Đã chấp nhận
- Ngày: 2026-12-23

## Bối cảnh

Mỗi câu hỏi được trả lời độc lập, nên câu nối tiếp như "còn ngày lễ?" bị từ chối hoặc tìm sai điều luật. Bot cũng chưa bao giờ hỏi lại, dù kết quả thường phụ thuộc loại hợp đồng hay thời gian làm việc.

## Quyết định

1. **Client giữ hội thoại, máy chủ không lưu.** Client gửi `history`; máy chủ dùng 3 lượt cuối, cắt ngắn, rồi bỏ. Giữ được cam kết không lưu nội dung câu hỏi và câu trả lời. Các lượt này có được chuyển tới nhà cung cấp mô hình.
2. **Viết lại câu mới thành câu đủ nghĩa** bằng một lượt gọi LLM (`app/conversation.py`), chỉ khi có `history`. Câu viết lại dùng để tra cứu và trả lời; lời bot nói trước đó không được dùng làm căn cứ. Lỗi hoặc sai định dạng thì dùng câu gốc.
3. **Ngưỡng "đủ căn cứ" của câu nối tiếp bằng 0,75 lần ngưỡng thường**, vì câu viết lại mang thêm lời kể. Câu độc lập giữ ngưỡng cũ.
4. **Hỏi lại nằm trong câu trả lời:** mô hình nêu quy định chung có trích dẫn rồi thêm phần `HỎI LẠI:`, máy chủ tách sang `clarifying_questions`. Chỉ có câu hỏi lại mà không có trích dẫn thì trạng thái là `needs_clarification` và mọi lời không có căn cứ bị bỏ.

## Kết quả đo (`python -m eval.conversation`, 23/12/2026, deepseek-v4.1-flash)

| | Trước | Sau |
|---|---|---|
| Câu nối tiếp: đúng ở vị trí 1 | 5/12 | 8/12 |
| Câu nối tiếp: có trong top 5 | 8/12 | 11/12 |
| Câu nối tiếp: được trả lời có trích dẫn | không đo | 11/12 |
| Đổi chủ đề: đúng ở vị trí 1 | 4/4 | 4/4 |
| Thiếu dữ kiện: có hỏi lại | chưa có chức năng | 8/8 |
| Đủ dữ kiện: hỏi thừa | chưa có chức năng | 0/8 |
| Câu lạc đề sau một câu hợp lệ: vượt qua cổng | không đo | 1/8 |

Hạn chế: bộ câu hỏi nhỏ, do Claude soạn, chưa được luật sư soát. Ngưỡng ở mục 3 được thêm sau khi đã xem kết quả bộ holdout, nên số của câu nối tiếp có thể lạc quan. Bước viết lại không cho kết quả giống hệt giữa các lần chạy; lệch 1–2 câu ở vị trí 1 là bình thường.

## Hệ quả

- Câu nối tiếp chậm thêm khoảng 2–5 giây.
- Client không gửi `history` hoạt động như trước. `LLM_PROVIDER=extractive` không hiểu câu nối tiếp.
