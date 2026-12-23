# 07. Môi trường phát triển và vận hành

## 1. Môi trường

| Môi trường | Mục đích | Dữ liệu |
|---|---|---|
| `local` | Phát triển trên máy (Windows + Laragon) | Dữ liệu mẫu nhỏ |
| `staging` | Thử nghiệm bản phát hành, chạy `eval/` đầy đủ | Bản sao dữ liệu luật, khách giả lập |
| `production` | Phục vụ khách thật | Dữ liệu thật |

## 2. Cài đặt môi trường local (Windows)

Dự án nằm trong `C:\laragon\www\ai-legal-chatbot`. Laragon tiện cho PHP/web nhưng **lõi dự án dùng Python và PostgreSQL**, nên cần cài thêm:

| Công cụ | Ghi chú |
|---|---|
| Git | Quản lý mã nguồn |
| Python 3.11+ | Cho `app/`, `ingest/`, `eval/`; dùng virtualenv (`python -m venv .venv`) |
| PostgreSQL 15+ có extension `pgvector` | Cách dễ nhất trên Windows là chạy bằng **Docker** (ảnh `pgvector/pgvector`) thay vì cài tay |
| Docker Desktop (khuyến nghị) | Chạy PostgreSQL + Redis đồng nhất với server |
| Node.js 22.12+ | Chỉ khi sửa `web/` (trang quản trị, trang đối tác) |
| Tesseract OCR (tùy chọn) | Khi cần đọc PDF scan |

> Laragon có thể dùng để chạy web server/PostgreSQL nếu đã quen, nhưng cần kiểm tra bản PostgreSQL có hỗ trợ `pgvector`. Nếu không chắc, dùng Docker.

Các bước (PowerShell hoặc CMD):

```
cd C:\laragon\www\ai-legal-chatbot
git init
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
pip install -r requirements-ingest.txt   # chỉ cần khi chạy bộ tách văn bản (ingest)
copy .env.example .env              # điền thông tin DB, khóa API khi cần
docker compose up -d                # PostgreSQL (pgvector) + Redis
uvicorn app.main:app --reload       # chạy API tại http://localhost:8000
```

Kiểm tra:

- `http://localhost:8000/healthz` → `{"status":"ok",...}`
- `http://localhost:8000/readyz` → `{"status":"ready","database":true}` khi DB và pgvector đã sẵn sàng (trả 503 nếu chưa).
- `http://localhost:8000/docs` → tài liệu API tự sinh.
- `pytest` chạy test, `ruff check .` kiểm tra lint.

Lưu ý: cổng `5432` có thể bị chiếm nếu máy đã chạy PostgreSQL/Laragon. Khi đó đổi cổng bên trái trong `docker-compose.yml` (ví dụ `"5433:5432"`) và sửa `DATABASE_URL` trong `.env` cho khớp.

## 3. Biến môi trường

Xem `.env.example`. Nguyên tắc: không commit `.env`; mỗi môi trường có bộ giá trị riêng; khóa production chỉ nằm ở nơi quản lý bí mật của server.

## 4. Triển khai

- Đóng gói bằng Docker; cùng một ảnh chạy ở staging và production, khác nhau ở cấu hình.
- Quy trình: PR qua → gộp `main` → tự động build + test → triển khai staging → chạy `eval/` + kiểm tra thủ công → gắn tag → triển khai production.
- Thay đổi DB qua **migration** có phiên bản; migration phải tương thích ngược khi có thể.
- Nạp lại dữ liệu lớn hoặc đổi mô hình embedding: làm trên staging, chuyển bằng cách đổi chỉ mục (blue/green), không sửa trực tiếp production.

## 5. Quay lui (rollback)

- Mỗi bản phát hành giữ ảnh Docker bản trước; quay lui = triển khai lại bản trước.
- Migration phá hủy dữ liệu chỉ thực hiện sau khi bản mới đã ổn định và có sao lưu.
- Với thay đổi dữ liệu/mô hình embedding: giữ chỉ mục cũ cho tới khi chắc chắn.

## 6. Giám sát

| Loại | Theo dõi |
|---|---|
| Sức khỏe | `/healthz`, tình trạng DB, hàng đợi job |
| Hiệu năng | Độ trễ p50/p95 từng bước RAG, tỷ lệ lỗi |
| Chi phí | Token và tiền theo tenant/ngày; cảnh báo vượt ngưỡng |
| Chất lượng | Tỷ lệ 👎, tỷ lệ "không đủ căn cứ", tỷ lệ cảnh báo trích dẫn |
| Dữ liệu | Job cập nhật luật chạy thành công không; số văn bản chờ review |
| Bảo mật | Số lần xác thực sai, đột biến lượt gọi bất thường |

Công cụ gợi ý: Sentry (lỗi), Prometheus/Grafana (chỉ số), Langfuse hoặc tương đương (trace LLM).

## 7. Sao lưu và khôi phục

- Sao lưu DB hằng ngày, giữ tối thiểu 14 ngày, mã hóa.
- Thử khôi phục định kỳ (ít nhất mỗi quý), ghi lại thời gian khôi phục.
- Dữ liệu gốc `data/raw/` có bản sao ở nơi lưu trữ riêng.

## 8. Quy trình xử lý sự cố

| Mức | Ví dụ | Phản hồi |
|---|---|---|
| P1 | Rò rỉ dữ liệu giữa tenant; hệ thống ngừng hoàn toàn; trả lời sai hàng loạt | Xử lý ngay, tắt tính năng nếu cần, thông báo khách |
| P2 | Một tenant lỗi; độ trễ cao kéo dài; job cập nhật luật hỏng | Xử lý trong ngày |
| P3 | Lỗi nhỏ, ảnh hưởng ít | Đưa vào vòng phát triển kế tiếp |

Sau mỗi sự cố P1/P2: viết biên bản ngắn (chuyện gì xảy ra, nguyên nhân gốc, đã sửa gì, phòng ngừa) lưu trong `docs/incidents/`.

## 9. Việc cần làm đầu tiên

- [ ] Cài Git, Python, Docker, Node.js trên máy.
- [ ] `git init` và commit đầu tiên với bộ tài liệu và khung kỹ thuật này.
- [x] `docker-compose.yml` cho PostgreSQL + pgvector và Redis.
- [x] `requirements.txt` và khung `app/` (FastAPI + `/healthz`, `/readyz`).
- [ ] Chạy thử khung trên máy theo các bước ở mục 2.
- [ ] Thêm hệ thống migration (Alembic) và tạo các bảng đầu tiên.
