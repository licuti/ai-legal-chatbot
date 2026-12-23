# web

Mã nguồn hai trang viết bằng React. Web chỉ là client của API trong `app/`, không chứa logic RAG.

| Thư mục | Trang | Kết quả dựng |
|---|---|---|
| `src/admin/` | Trang quản trị của chủ hệ thống (`/admin`) | `app/static/owner/` |
| `src/partner/` | Trang đối tác (`/dashboard`) | `app/static/dashboard/` |
| `src/components/`, `src/lib/` | Phần dùng chung: khung trang, biểu mẫu, biểu đồ, gọi API | |

Trang giới thiệu và khung chat vẫn ở `app/static/`, viết bằng JavaScript thuần.

## Sửa giao diện

Cần Node.js 22.12 trở lên. Chạy API ở cổng 8000 trước, rồi:

```
cd web
npm ci
npm run dev:admin     # http://localhost:5173/admin/, tự cập nhật khi sửa
npm run dev:partner   # http://localhost:5174/dashboard/
npm test
npm run typecheck
npm run build         # dựng cả hai trang vào app/static/, phải commit cùng mã nguồn
```

- API ở cổng khác: đặt biến `API_URL`.
- Quên dựng lại thì `app/tests/test_web_build.py` báo lỗi.
- API đọc danh sách tệp lúc khởi động, nên dựng xong phải khởi động lại API mới thấy bản mới.
- Hai trang chạy dưới CSP chặt: không ghi thuộc tính `style` trong HTML, không chèn HTML thô, không tải gì từ máy chủ ngoài.
- Hai thư viện vốn chèn thẻ `<style>` lúc chạy nên bị CSP chặn, đã xử lý: `sonner` (CSS nhập trong `src/index.css`, phần chèn bị tắt trong `vite.config.ts`) và `ui/chart.tsx` (bỏ `ChartStyle`, màu đặt bằng `fill`).
- Lý do chọn công nghệ: `docs/adr/0014-trang-quan-tri-bang-react.md`.

## Dùng shadcn/ui trước, tự viết sau

- Thành phần gốc nằm ở `src/components/ui/`, lấy bằng `npx shadcn add <tên>` (kiểu `base-vega`). Hạn chế sửa các tệp này; chỗ đã sửa là chữ tiếng Việt và hai điểm CSP ở trên.
- Cần thêm gì thì tìm trong shadcn/ui trước, rồi tới class Tailwind. Chỉ tự viết khi thư viện không có.
- Màu và phông Rõ Luật đi qua biến của shadcn trong `src/index.css`, không ghi mã màu trong từng trang.
- Phần đang tự viết và lý do: khung xem trước chatbot (phải giống khung chat thật), bố cục trang đăng nhập, đầu trang, danh sách tên và giá trị (`Facts`), phần tô sáng đoạn luật.
