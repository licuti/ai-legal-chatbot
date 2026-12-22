-- Lược đồ lõi: kho luật dùng chung (chỉ đọc với tenant) + tenant, khóa API, cấu hình.
-- Xem docs/01-kien-truc.md mục 4-5 và docs/02-du-lieu-phap-luat.md.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() không "immutable" nên không dùng được trong cột sinh/chỉ mục; bọc lại.
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    AS $$ SELECT public.unaccent('public.unaccent', replace(replace($1, 'đ', 'd'), 'Đ', 'D')) $$;

-- ---------------------------------------------------------------- Lĩnh vực
CREATE TABLE fields (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    status      text NOT NULL DEFAULT 'not_available'
                CHECK (status IN ('not_available', 'experimental', 'verified')),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO fields (code, name, status) VALUES
    ('lao_dong', 'Lao động', 'experimental'),
    ('bao_hiem_xa_hoi', 'Bảo hiểm xã hội', 'experimental'),
    ('thue_tncn', 'Thuế thu nhập cá nhân', 'not_available'),
    ('dat_dai', 'Đất đai', 'not_available');

-- ---------------------------------------------------------------- Kho luật (dùng chung)
CREATE TABLE documents (
    id               bigserial PRIMARY KEY,
    doc_number       text NOT NULL,                 -- ví dụ 45/2019/QH14
    title            text NOT NULL,
    doc_type         text NOT NULL DEFAULT 'luat',  -- luat, bo_luat, nghi_dinh, thong_tu, ...
    hierarchy_level  int  NOT NULL DEFAULT 3,       -- 1 = cao nhất (Hiến pháp)
    effective_from   date NOT NULL,
    effective_to     date,                          -- NULL = còn hiệu lực
    source_url       text,
    source_quality   text NOT NULL DEFAULT 'official_text'
                     CHECK (source_quality IN ('official_text', 'ocr_unverified')),
    content_hash     text NOT NULL,
    ingested_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (doc_number, effective_from)
);

CREATE TABLE document_fields (
    document_id bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    field_code  text   NOT NULL REFERENCES fields(code),
    PRIMARY KEY (document_id, field_code)
);

CREATE TABLE chunks (
    id             bigserial PRIMARY KEY,
    document_id    bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ordinal        int    NOT NULL,
    path           text[] NOT NULL DEFAULT '{}',
    article        text   NOT NULL,
    article_title  text   NOT NULL DEFAULT '',
    clauses        text[] NOT NULL DEFAULT '{}',
    part_index     int    NOT NULL DEFAULT 1,
    part_count     int    NOT NULL DEFAULT 1,
    citation       text   NOT NULL,
    text           text   NOT NULL,
    search_tsv     tsvector GENERATED ALWAYS AS (
        to_tsvector('simple', f_unaccent(article_title || ' ' || text))
    ) STORED,
    UNIQUE (document_id, ordinal)
);
CREATE INDEX chunks_tsv_idx ON chunks USING gin (search_tsv);
CREATE INDEX chunks_document_idx ON chunks (document_id);

-- ---------------------------------------------------------------- Tenant
CREATE TABLE tenants (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenant_configs (
    tenant_id   uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    tone        text NOT NULL DEFAULT 'lịch sự, rõ ràng, dễ hiểu',
    disclaimer  text,                       -- NULL = dùng câu mặc định của nền tảng
    handoff     jsonb NOT NULL DEFAULT '{}'::jsonb   -- {"channel": "...", "contact": "..."}
);

CREATE TABLE tenant_fields (
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    field_code  text NOT NULL REFERENCES fields(code),
    PRIMARY KEY (tenant_id, field_code)
);

CREATE TABLE tenant_origins (
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    origin      text NOT NULL,              -- ví dụ https://www.congty.vn
    PRIMARY KEY (tenant_id, origin)
);

CREATE TABLE api_keys (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind          text NOT NULL CHECK (kind IN ('pk', 'sk')),
    prefix        text NOT NULL,            -- vài ký tự đầu để người dùng nhận ra khóa
    key_hash      text NOT NULL UNIQUE,     -- HMAC-SHA256, không lưu khóa gốc
    label         text NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    revoked_at    timestamptz,
    last_used_at  timestamptz
);
CREATE INDEX api_keys_tenant_idx ON api_keys (tenant_id);

-- Nhật ký yêu cầu: KHÔNG lưu nội dung câu hỏi/trả lời (xem docs/05).
CREATE TABLE request_log (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    session_id  text,
    status      text NOT NULL,
    latency_ms  int  NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX request_log_tenant_time_idx ON request_log (tenant_id, created_at DESC);

-- ---------------------------------------------------------------- Row-level security
-- Ứng dụng đặt `SET LOCAL app.tenant_id = '<uuid>'` cho mỗi giao dịch của tenant.
-- Lưu ý: chủ sở hữu bảng và superuser luôn bỏ qua RLS; ở môi trường thật, ứng dụng phải
-- kết nối bằng vai trò thường (không phải superuser, không sở hữu bảng).
ALTER TABLE tenant_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_fields  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_origins ENABLE ROW LEVEL SECURITY;
ALTER TABLE request_log    ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON tenant_configs
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation ON tenant_fields
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation ON tenant_origins
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation ON request_log
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
