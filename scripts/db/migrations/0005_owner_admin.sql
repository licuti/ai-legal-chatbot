-- Trang quản trị của chủ hệ thống: tài khoản, phiên đăng nhập, nhật ký thao tác.
-- Vai trò legal_app không được đọc các bảng này (scripts/db/grants.sql).
CREATE TABLE admin_users (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username       text NOT NULL,
    password_hash  text NOT NULL,                  -- scrypt$salt$hash
    role           text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'viewer')),
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admin_users_username_idx ON admin_users (lower(username));

CREATE TABLE admin_sessions (
    token_hash  text PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    expires_at  timestamptz NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_log (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username    text NOT NULL,
    action      text NOT NULL,
    target      text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now()
);
