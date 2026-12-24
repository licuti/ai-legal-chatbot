# app

API và lõi trả lời (backend). Đã có luồng hoàn chỉnh theo từ khóa: nạp luật -> truy xuất -> LLM -> trích dẫn.

## Cấu trúc

```
app/
├── main.py            # điểm vào FastAPI (create_app)
├── config.py          # cấu hình từ biến môi trường / .env
├── db.py              # kết nối DB (connect, bật ngữ cảnh RLS theo tenant), check_database
├── migrate.py         # python -m app.migrate  (chạy scripts/db/migrations/*.sql)
├── admin.py           # python -m app.admin create-tenant | create-key | list-tenants
├── auth.py            # khóa API pk_/sk_, băm HMAC, xác thực Bearer
├── errors.py          # lỗi JSON thống nhất {"error": {"code", "message"}}
├── text.py            # chuẩn hóa câu hỏi, từ phổ biến, bỏ dấu
├── retrieval.py       # tìm từ khóa (full-text, không dấu), idf, lọc hiệu lực + lĩnh vực
├── llm.py             # Anthropic (API thật) và Extractive (không cần khóa, để chạy thử)
├── chat.py            # luồng trả lời, kiểm tra trích dẫn, chuyển người thật
├── service.py         # lõi một lượt hỏi đáp (dùng chung cho sk và widget)
├── quota.py           # số câu hỏi mỗi ngày và tính năng theo gói
├── ratelimit.py       # giới hạn tốc độ: bộ nhớ hoặc Redis
├── widget_token.py    # token phiên widget ký HMAC
├── origins.py, cors.py # chuẩn hóa Origin; CORS cho /v1/widget/*
├── static/widget.js   # widget nhúng (Shadow DOM)
├── api/
│   ├── health.py      # GET /healthz, GET /readyz
│   ├── chat.py        # POST /v1/chat (khóa sk_)
│   ├── widget.py      # GET /widget.js, POST /v1/widget/session, /v1/widget/chat
│   ├── tenant.py      # /v1/tenant/... (cấu hình, lĩnh vực, domain, khóa, thống kê)
│   └── dashboard.py   # GET /dashboard (+ app.js, app.css): trang quản trị đối tác, CSP chặt
└── tests/
```

## Quy tắc đã cài trong luồng trả lời

- Không đủ căn cứ (độ phủ từ khóa dưới ngưỡng) thì **không gọi LLM**, trả câu "chưa đủ căn cứ".
- Câu trả lời của LLM phải có ít nhất một trích dẫn `[n]` hợp lệ; trích dẫn trả về lấy từ đoạn luật đã truy xuất, không lấy từ chữ mô hình viết. Dấu `[n]` không tồn tại bị bỏ.
- Chỉ văn bản còn hiệu lực tại `as_of` và thuộc lĩnh vực tenant đã bật mới được dùng.
- Lĩnh vực `experimental` và nguồn `ocr_unverified` sinh cảnh báo trong kết quả.
- Từ khóa rủi ro cao (khởi kiện, tòa án, hình sự...) thì khuyến nghị chuyển người thật.
- Nhật ký yêu cầu (`request_log`) không lưu nội dung câu hỏi/trả lời.
- `/v1/chat` chỉ nhận khóa bí mật `sk_`; khóa công khai `pk_` chỉ đổi lấy token phiên qua `/v1/widget/session` và chỉ hoạt động trên domain đã đăng ký.
- Mọi truy vấn theo tenant đều có `WHERE tenant_id = ...` rõ ràng; row-level security là lớp bảo vệ thứ hai (chỉ có tác dụng khi chạy bằng vai trò không sở hữu bảng, xem `scripts/db/grants.sql`).
- Giới hạn tốc độ: 60/phút mỗi khóa hoặc phiên, 600/phút mỗi tenant; dùng `RATE_LIMIT_BACKEND=redis` khi chạy nhiều tiến trình.

## Chưa có

Chuyển chỉ mục vector sang pgvector (khi kho rất lớn); tài liệu nội bộ của tenant; dashboard giao diện; đăng ký/đăng nhập tự phục vụ cho đối tác; thanh toán; HTTPS và reverse proxy.

## Chạy

```
python -m app.migrate
python -m ingest.load data/processed/FILE.chunks.jsonl --doc-number 45/2019/QH14 \
    --title "Bộ luật Lao động 2019" --effective-from 2021-01-01 --fields lao_dong
python -m app.admin create-tenant --name "Công ty thử" --fields lao_dong --plan api
python -m app.admin create-key --tenant <uuid> --kind sk
uvicorn app.main:app --reload
python -m eval.retrieval            # đo chất lượng truy xuất
pytest                              # test cần PostgreSQL: đặt TEST_DATABASE_URL (xem app/tests/conftest.py)
ruff check .
```

Xem kiến trúc ở `docs/01-kien-truc.md` và cách cài môi trường ở `docs/07-moi-truong-va-van-hanh.md`.
- Tìm lai và luồng: xem `docs/adr/0008-tim-kiem-lai.md`, `app/embeddings.py`, `app/vector.py`, `app/service.py` (`begin_stream`, `run_stream`).
