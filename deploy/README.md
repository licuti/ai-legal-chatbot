# Triển khai lên VPS

## Cách ưu tiên: Docker Compose

```
unzip ai-legal-chatbot.zip && cd ai-legal-chatbot
bash deploy/docker-setup.sh        # lần đầu
bash deploy/docker-update.sh       # sau khi đưa mã mới lên (giữ .env và dữ liệu)
```

`docker-setup.sh` tạo `.env` với mật khẩu ngẫu nhiên (không ghi đè nếu đã có), dựng và chạy `db`, `redis`, `migrate` (migration + cấp quyền, chạy một lần mỗi lần khởi động), `api`; chờ `/readyz`; nạp hai luật mẫu; tạo tenant thử và **in khóa `sk_` một lần**.

- PostgreSQL có hai vai trò: `legal_owner` (migration, nạp luật, quản trị) và `legal_app` (API, không sở hữu bảng nên row-level security có hiệu lực).
- Chỉ cổng 8000 của API được công bố; DB và Redis nằm trong mạng nội bộ. Đặt `API_BIND=127.0.0.1` trong `.env` khi đã có reverse proxy.
- Lệnh quản trị chạy qua dịch vụ `tools` (vai trò chủ sở hữu; thư mục `data/` gắn chỉ đọc vào `/app/data`):
  ```
  docker compose run --rm tools python -m app.admin list-tenants
  docker compose run --rm tools python -m app.admin create-key --tenant <ID> --kind pk
  docker compose run --rm tools python -m ingest.load /app/data/processed/X.chunks.jsonl --doc-number ... --title ... --effective-from ... --fields ...
  docker compose run --rm tools python -m ingest.embed
  docker compose run --rm -e SK="$SK" tools python -m eval.smoke --base http://api:8000
  ```
- Cấu hình (`LLM_*`, `EMBEDDING_*`, `RERANK_*`) đặt trong `.env` rồi `docker compose up -d`.
- Điều khiển: `docker compose ps | logs -f api | restart api | down`. **`down -v` xóa cả dữ liệu.**
- Mật khẩu CSDL được ghi vào volume lần đầu; xóa `.env` rồi chạy lại script sẽ sinh mật khẩu không khớp volume cũ.
- Sao lưu: `docker compose exec -T db pg_dump -U postgres legal_chatbot > backup.sql`.
- Chưa được chạy thử trên máy thật khi viết (môi trường phát triển không có Docker daemon).

## Cách không dùng Docker (Debian/Ubuntu)


1. Đưa file `ai-legal-chatbot.zip` lên VPS (tab Filesystem của dashboard, hoặc `scp`).
2. Trong terminal của VPS:
   ```
   unzip ai-legal-chatbot.zip && cd ai-legal-chatbot
   bash deploy/setup-vps.sh
   ```
   Script cài PostgreSQL và Python, tạo `.env` với mật khẩu ngẫu nhiên, chạy migration, nạp Bộ luật Lao động 2019 và Luật BHXH 2024, tạo tenant thử và **in khóa API một lần** (hãy lưu lại), rồi chạy dịch vụ ở cổng 8000.
3. Thử:
   ```
   curl -s localhost:8000/readyz
   curl -s localhost:8000/v1/chat -H "Authorization: Bearer <khóa sk_...>" \
     -H "Content-Type: application/json" -d '{"question":"Thời giờ làm việc bình thường là bao nhiêu giờ một ngày?"}'
   ```
4. Điều khiển dịch vụ: `bash deploy/run.sh status|restart|stop|logs`. Dịch vụ chạy nền bằng `nohup`, **không tự khởi động lại khi VPS khởi động lại**; chưa có systemd/TLS/reverse proxy.

Lưu ý:
- `LLM_PROVIDER=extractive` chỉ trích nguyên văn đoạn luật. Muốn dùng Claude: sửa `.env` thành `LLM_PROVIDER=anthropic` và đặt `LLM_API_KEY`, rồi `bash deploy/run.sh restart`.
- `.env` chứa mật khẩu; đừng gửi hay đưa lên kho mã.
- Muốn gọi từ bên ngoài phải mở cổng 8000 (tab Ports) và nên đặt sau HTTPS trước khi cho người khác dùng.
- Dịch vụ chạy bằng vai trò CSDL `legal_app` (không sở hữu bảng) để row-level security có hiệu lực; migration, nạp luật và quản trị dùng `ADMIN_DATABASE_URL`.

## Trang quản trị của chủ hệ thống (/admin)

1. Cần `ADMIN_DATABASE_URL` trong `.env` (script cài đặt đã tạo sẵn); thiếu thì `/admin` bị tắt.
2. Tạo tài khoản trên máy chủ, lệnh sẽ hỏi mật khẩu (ít nhất 12 ký tự):
   ```
   .venv/bin/python -m app.admin create-admin --username <tên>              # toàn quyền
   .venv/bin/python -m app.admin create-admin --username <tên> --role viewer # chỉ xem
   ```
   Quên mật khẩu: `reset-admin-password --username <tên>`. Bỏ tài khoản: `remove-admin --username <tên>`.
3. Trang chỉ cho đăng nhập qua HTTPS. Khi chưa có HTTPS, mở đường hầm SSH từ máy của bạn rồi vào `http://localhost:8010/admin`:
   ```
   ssh -L 8010:127.0.0.1:8000 <máy chủ>
   ```
4. Khi đặt sau reverse proxy cùng máy, proxy phải gửi `X-Forwarded-Proto` và `X-Forwarded-For` (uvicorn chỉ tin proxy ở 127.0.0.1; ở nơi khác thì đặt `FORWARDED_ALLOW_IPS`).

Giao diện `/admin` và `/dashboard` đã dựng sẵn trong `app/static/`, máy chủ không cần Node.js. Cập nhật mã xong chỉ cần khởi động lại dịch vụ. Muốn sửa giao diện thì xem `web/README.md`.

## Nhúng thử widget

1. Đăng ký domain trang thử: `curl -X POST localhost:8000/v1/tenant/origins -H "Authorization: Bearer <sk_...>" -H "Content-Type: application/json" -d '{"origin":"http://localhost:8080"}'`
2. Tạo khóa công khai: `curl -X POST localhost:8000/v1/tenant/keys -H "Authorization: Bearer <sk_...>" -H "Content-Type: application/json" -d '{"kind":"pk","label":"web"}'`
3. Sửa `deploy/widget-demo.html` (địa chỉ API và `pk_...`), mở bằng một máy chủ tĩnh ở `http://localhost:8080` (ví dụ `python3 -m http.server 8080 --directory deploy`).

## Nút chat hỏi thử trên trang giới thiệu

Trang chủ hiện nút chat và ô "Hỏi thử ngay" khi có `PUBLIC_DEMO_KEY`. Dùng một khách hàng riêng cho việc này để số liệu và khóa không lẫn với khách thật.

1. Tạo khách và khóa. `--origins` là địa chỉ người xem gõ để vào trang, gồm cả cổng, nhiều địa chỉ thì ngăn bằng dấu phẩy:
   ```
   python -m app.admin create-tenant --name "Hỏi thử trang chủ" --fields lao_dong --origins https://tenmien.vn
   python -m app.admin create-key --tenant <id> --kind pk --label trang-chu
   ```
2. Đặt `PUBLIC_DEMO_KEY=pk_...` trong `.env` rồi khởi động lại.
3. Giới hạn mỗi ngày: `DEMO_VISITOR_DAILY_LIMIT` (mặc định 10 câu mỗi người) và `DEMO_TOTAL_DAILY_LIMIT` (mặc định 200 câu cho mọi người). Hết lượt thì khung chat mời đăng ký.

Đếm theo địa chỉ IP, nên người cùng một mạng dùng chung lượt. Reverse proxy phải gửi `X-Forwarded-For`; thiếu thì máy chủ đếm theo phiên trình duyệt, dễ lách hơn, và chỉ còn trần tổng là chắc chắn. Dùng `RATE_LIMIT_BACKEND=redis` để số đếm không mất khi khởi động lại.

## Số câu hỏi mỗi ngày theo gói

`PLAN_TRIAL_DAILY_LIMIT` (50), `PLAN_WIDGET_DAILY_LIMIT` (300), `PLAN_API_DAILY_LIMIT` (1000) trong `.env`, đổi xong thì khởi động lại. Số đếm nằm trong Redis (`RATE_LIMIT_BACKEND=redis`); dùng `memory` thì khởi động lại là đếm lại từ đầu.

Chỉ gói `api` gọi được `/v1/chat`. Trước khi cập nhật lên bản này, chạy `list-tenants` và đổi gói cho khách đang dùng API: `python -m app.admin set-plan --tenant <id> --plan api`.

## Các cách chạy khác

- **systemd:** `deploy/legal-chatbot.service` (tự khởi động lại; sửa đường dẫn và User trước).
- **Docker Compose:** xem đầu file này. Chưa được chạy thử trên máy thật (môi trường phát triển không có Docker daemon).
- Sau khi thêm migration mới: chạy lại `python -m app.migrate` bằng vai trò chủ sở hữu và `scripts/db/grants.sql`.
