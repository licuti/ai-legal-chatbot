# ADR 0012: Tải văn bản luật lên từ trang /admin, máy và AI rà soát, người duyệt

- Trạng thái: Đề xuất (chờ chủ dự án xem)
- Ngày: 2026-12-23
- Liên quan: ADR 0007 (AI đề xuất, code kiểm tra, người duyệt), ADR 0009 (phiên bản theo thời gian)

## Quyết định

1. **Bản nháp tách khỏi kho luật.** File tải lên nằm ở `law_uploads`; bot chỉ đọc `documents`/`chunks`. Vai trò
   `legal_app` không đọc được bản nháp.
2. **Đơn vị sửa là một Điều.** Tách ra bản nháp theo Điều, chỉ cắt thành đoạn lúc đưa vào sử dụng. Đã đối chiếu
   trên 5 file thật: kết quả giống hệt `python -m ingest`.
3. **Ba mức kết quả rà soát.** `must` (thiếu/trùng Điều, Điều chỉ có tiêu đề, văn bản sửa đổi, luật bị thay thế còn đang
   dùng) phải xử lý mới đưa vào sử dụng được. `check` nên xem. `safe` là sửa dấu, nhận được một lần.
4. **AI không tự sửa.** Câu AI trích phải có nguyên văn trong Điều, không thì bỏ. Đề xuất đổi chữ số luôn phải sửa tay.
   Đề xuất đổi chữ chỉ áp dụng khi khớp đúng một chỗ.
5. **Không ghi đè.** Trùng số hiệu và ngày hiệu lực thì từ chối. Khác ngày thì phiên bản trước tự kết thúc đúng ngày
   bản mới bắt đầu; gỡ bản mới thì phiên bản trước được dùng tiếp.
6. **AI chạy nền trong tiến trình API**, 3 phần cùng lúc. Máy chủ khởi động lại giữa chừng thì sau 6 phút trang cho rà
   lại. Đủ dùng khi chỉ có một người quản trị; nhiều người dùng thì cần hàng đợi riêng.

## Kết quả đo (2026-12-23, mô hình đang dùng trên VPS)

`python -m eval.law_review` cài lỗi vào 60 Điều của Bộ luật Lao động (bản Word sạch): tìm được 15/15 chỗ sai dấu, 14/15
câu bị cụt, 4/4 con số vô lý; không báo nhầm chỗ nào. Các lỗi cài vào khá lộ và chỉ có 4 lỗi về số.

Bản quét thật của Bộ luật Lao động, 18 Điều, so với bản Word: từ sai giảm từ 206 xuống 78 trên 3.971 từ sau khi nhận
mọi đề xuất sửa dấu. Bản quét là văn bản hợp nhất nên một phần của 78 từ còn lại là nội dung khác thật.

## Giới hạn

- AI không có bản gốc. Con số sai mà vẫn hợp lý (ví dụ 30 ngày thành 45 ngày) thì không phát hiện được.
- PDF scan phải nhận dạng chữ trước. Nội dung trong bảng của file Word không được đọc (có cảnh báo).
- Chưa tạo embedding sau khi đưa vào sử dụng; nếu bật `EMBEDDING_PROVIDER` thì chạy thêm `python -m ingest.embed`.
- Lĩnh vực đang ở trạng thái `not_available` (thuế, đất đai) thì khách chưa bật được, nên bot chưa dùng luật thuộc
  lĩnh vực đó.
