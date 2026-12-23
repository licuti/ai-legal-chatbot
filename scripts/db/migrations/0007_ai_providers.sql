-- Nhà cung cấp AI do chủ hệ thống chọn trong /admin. Khóa API được mã hóa bằng khóa suy ra từ APP_SECRET_KEY.
-- Vai trò legal_app không được đọc các bảng này (scripts/db/grants.sql).
-- Cấu hình đã lưu không sửa được: muốn đổi thì tạo cấu hình mới, để kết quả kiểm tra luôn đúng với cấu hình đó.
CREATE TABLE ai_configs (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider          text NOT NULL CHECK (provider IN ('anthropic', 'openai', 'google', 'other')),
    base_url          text NOT NULL DEFAULT '',      -- chỉ dùng khi provider = 'other'
    model             text NOT NULL,
    key_cipher        text NOT NULL,
    key_hint          text NOT NULL,                 -- vài ký tự cuối
    timeout_seconds   int  NOT NULL DEFAULT 60,
    max_tokens        int  NOT NULL DEFAULT 4000,
    reasoning_effort  text NOT NULL DEFAULT '',
    price_in          numeric(12,4),                 -- USD cho 1 triệu token gửi đi; NULL = chưa khai
    price_out         numeric(12,4),
    check_status      text NOT NULL DEFAULT 'none' CHECK (check_status IN ('none', 'running', 'passed', 'failed')),
    check_total       int  NOT NULL DEFAULT 0,
    check_done        int  NOT NULL DEFAULT 0,
    check_beat        timestamptz,                   -- lần cuối có tiến triển; quá lâu = đã bị ngắt
    check_note        text NOT NULL DEFAULT '',
    check_results     jsonb NOT NULL DEFAULT '[]',
    checked_at        timestamptz,
    created_by        text NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    CHECK ((price_in IS NULL) = (price_out IS NULL))
);

-- Một dòng duy nhất. 'env' là cấu hình LLM_* trong .env của máy chủ, còn lại là ai_configs.id.
CREATE TABLE ai_settings (
    one                boolean PRIMARY KEY DEFAULT true CHECK (one),
    active             text NOT NULL DEFAULT 'env',
    previous           text,
    backup             text,
    monthly_limit_usd  numeric(12,2),
    warn_percent       int NOT NULL DEFAULT 80 CHECK (warn_percent BETWEEN 1 AND 100)
);
INSERT INTO ai_settings DEFAULT VALUES;

-- Số token và chi phí theo ngày (giờ Việt Nam). Không lưu nội dung câu hỏi hay câu trả lời.
CREATE TABLE ai_usage (
    day            date   NOT NULL,
    config         text   NOT NULL,
    label          text   NOT NULL,                  -- giữ tên để xem lại sau khi xóa cấu hình
    calls          int    NOT NULL DEFAULT 0,
    errors         int    NOT NULL DEFAULT 0,
    tokens_in      bigint NOT NULL DEFAULT 0,
    tokens_out     bigint NOT NULL DEFAULT 0,
    cost_usd       numeric(14,6) NOT NULL DEFAULT 0,
    unpriced       int    NOT NULL DEFAULT 0,        -- số lượt chưa tính được tiền vì chưa có đơn giá
    estimated      int    NOT NULL DEFAULT 0,        -- số lượt phải ước tính token
    last_error     text   NOT NULL DEFAULT '',
    last_error_at  timestamptz,
    PRIMARY KEY (day, config)
);
