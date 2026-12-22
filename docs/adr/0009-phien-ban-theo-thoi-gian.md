# ADR 0009: Nạp luật đã sửa đổi thành nhiều phiên bản theo thời gian

- Trạng thái: Đã chấp nhận
- Ngày: 2026-12-22

## Bối cảnh

Kho đang dùng Bộ luật Lao động bản gốc 2019. Văn bản hợp nhất 18/VBHN-VPQH đã có trong `data/raw`, nhưng chỉ là ảnh quét và bản OCR của nó không nạp thẳng được:

- File PDF thiếu trang 33 và 34 nên mất Điều 76–79; trang 15 và 16 bị đảo nên nội dung Điều 34, 35, 36 lẫn vào nhau.
- Chú thích sửa đổi nằm ở cuối trang nên OCR gắn vào Điều cuối trang (60, 62, 156), trong khi Điều thật sự được sửa là 59, 61, 154. Chú thích của Điều 139 cũng bị trộn vào nội dung.
- Nhiều lỗi dấu ("chỉ phí", "thâm quyên").

## Quyết định

1. Giữ văn bản gốc sạch (file Word) làm nền và áp từng sửa đổi ghi trong `ingest/amendments/45-2019-qh14.json`. Bốn sửa đổi được chép từ ảnh quét của đúng trang và đối chiếu bằng mắt.
2. Mỗi ngày hiệu lực sinh một phiên bản đầy đủ trong `documents` (cùng số hiệu, khác `effective_from`): 01/01/2021, 01/01/2026, 01/7/2026. Câu hỏi có `as_of` trong quá khứ vẫn nhận đúng luật lúc đó.
3. Bộ dựng dừng nếu nội dung cũ không khớp đúng một chỗ.

## Kiểm tra đã làm

So từng Điều giữa bản gốc và bản OCR (bỏ dấu, bỏ khác biệt nhỏ do OCR): ngoài bốn Điều trên không thấy khác biệt lớn về nội dung. Điều 76–79 không đối chiếu được vì thiếu trang. Chưa có luật sư xác nhận.

## Việc còn lại

- Luật số 52/2026/QH16 sửa nhiều Điều của Bộ luật Lao động, hiệu lực 01/3/2027 (theo luatvietnam.vn và vasep.com.vn; chưa đọc bản chính thức). Cần thêm vào file sửa đổi trước ngày đó.
- Luật Dân số 113/2025/QH15 chưa có trong kho; theo nguồn báo chí, luật này còn quy định lao động nam nghỉ 10 ngày làm việc khi vợ sinh con thứ hai.
