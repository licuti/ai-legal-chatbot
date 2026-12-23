# ADR 0014: Trang quản trị và trang đối tác viết bằng React, dựng sẵn thành tệp tĩnh

- Trạng thái: Chấp nhận (Licuti đồng ý ngày 2026-12-23)
- Ngày: 2026-12-23
- Liên quan: thay dòng "Frontend" của ADR 0002 (trước đây ghi Next.js cho dashboard)

## Bối cảnh

`/admin` viết bằng JavaScript thuần đã có tám mục và còn thêm. Mỗi màn hình tự dựng HTML và tự giữ trạng thái, nên
càng thêm càng dễ sai và khó dùng lại.

## Quyết định

1. **React, TypeScript, Vite, Tailwind và thành phần kiểu shadcn/ui** cho `/admin` và `/dashboard`. Mã nguồn
   ở `web/`, hai trang dùng chung khung trang, biểu mẫu và biểu đồ. Trang giới thiệu và khung chat nhúng giữ nguyên: chúng cần nhẹ và không cần thư viện.
2. **Không dùng Next.js.** Trang nằm sau đăng nhập nên không cần dựng phía máy chủ. VPS không phải chạy thêm dịch vụ.
3. **Kết quả dựng được commit** vào `app/static/owner/` và `app/static/dashboard/`, FastAPI phục vụ như trước. Máy chủ không cần Node.js. Đổi lại,
   mỗi lần sửa `web/` phải dựng lại; `source.sha256` lưu dấu của mã nguồn và một test so lại để không ai quên.
4. **Base UI thay cho Radix** ở phần lõi của thành phần. CSP của hai trang chỉ cho phép CSS từ chính máy chủ, còn Radix
   chèn thẻ `<style>` lúc chạy. Không nới CSP để chiều thư viện.
5. **Giữ giao diện Rõ Luật:** dùng lại `app/static/brand/brand.css`, không đặt bảng màu riêng.
6. **Dùng thẳng thành phần gốc của shadcn/ui** (bổ sung 2026-12-23): menu bên, bảng, biểu mẫu, biểu đồ, thông báo, hộp xác nhận.
   Chỉ tự viết khi thư viện không có; danh sách ở `web/README.md`. Cỡ chữ, khoảng cách theo mặc định của thư viện, màu và phông vẫn là Rõ Luật.

## Hệ quả

- Người sửa giao diện cần Node.js 22.12 trở lên. Người chỉ sửa Python thì không.
- Mỗi trang tải khoảng 280 đến 290 kB JavaScript đã nén (120 đến 135 kB trước khi dùng biểu đồ và menu của thư viện), nhiều hơn bản cũ. Chấp nhận được vì chỉ người vận hành và
  đối tác dùng; khách hỏi luật chỉ tải khung chat.
- Tệp dựng sẵn làm diff dài hơn; `.gitattributes` đánh dấu chúng là tệp sinh ra.
- Hai nhánh cùng sửa `web/` sẽ xung đột ở tệp dựng sẵn: gộp mã nguồn trước rồi dựng lại, không gộp tay.
