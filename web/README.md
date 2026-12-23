# web

Mã nguồn các trang viết bằng React. Web chỉ là client của API trong `app/`, không chứa logic RAG.

| Thư mục | Trang | Kết quả dựng |
|---|---|---|
| `admin/` | Trang quản trị của chủ hệ thống (`/admin`) | `app/static/owner/` |

Trang đối tác, trang giới thiệu và khung chat vẫn ở `app/static/`, viết bằng JavaScript thuần.

## Sửa trang quản trị

Cần Node.js 22.12 trở lên. Chạy API ở cổng 8000 trước, rồi:

```
cd web/admin
npm ci
npm run dev        # mở http://localhost:5173/admin/, tự cập nhật khi sửa
npm test
npm run typecheck
npm run build      # ghi vào app/static/owner/, phải commit cùng mã nguồn
```

- API ở cổng khác: đặt biến `API_URL`.
- Quên dựng lại thì `app/tests/test_owner_admin.py` báo lỗi.
- API đọc danh sách tệp lúc khởi động, nên dựng xong phải khởi động lại API mới thấy bản mới.
- Trang chạy dưới CSP chặt: không dùng thuộc tính `style`, không chèn HTML thô, không tải gì từ máy chủ ngoài.
- Lý do chọn công nghệ: `docs/adr/0014-trang-quan-tri-bang-react.md`.
