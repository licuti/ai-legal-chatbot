-- Văn bản luật tải lên từ /admin: bản nháp, kết quả rà soát, và liên kết tới văn bản đã đưa vào sử dụng.
-- Bot chỉ đọc documents/chunks, nên bản nháp không bao giờ vào câu trả lời.
-- Vai trò legal_app không được đọc các bảng này (scripts/db/grants.sql).
CREATE TABLE law_uploads (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    filename        text NOT NULL,
    file_bytes      bytea NOT NULL,                -- file gốc, để đối chiếu khi duyệt
    file_hash       text NOT NULL,
    articles        jsonb NOT NULL,                -- [{"path": [...], "article": "36", "text": "Điều 36. ..."}]
    doc_number      text NOT NULL DEFAULT '',
    title           text NOT NULL DEFAULT '',
    doc_type        text NOT NULL DEFAULT 'luat',
    effective_from  date,
    fields          text[] NOT NULL DEFAULT '{}',
    source_url      text NOT NULL DEFAULT '',
    source_quality  text NOT NULL DEFAULT 'official_text'
                    CHECK (source_quality IN ('official_text', 'ocr_unverified')),
    status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    document_id     bigint REFERENCES documents(id) ON DELETE SET NULL,
    review_status   text NOT NULL DEFAULT 'none' CHECK (review_status IN ('none', 'running', 'done', 'partial')),
    review_total    int  NOT NULL DEFAULT 0,       -- số phần AI phải đọc
    review_done     int  NOT NULL DEFAULT 0,
    review_beat     timestamptz,                   -- lần cuối có tiến triển; quá lâu = đã bị ngắt
    uploaded_by     text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    published_at    timestamptz
);

CREATE TABLE law_findings (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    upload_id   uuid NOT NULL REFERENCES law_uploads(id) ON DELETE CASCADE,
    source      text NOT NULL CHECK (source IN ('machine', 'ai')),
    level       text NOT NULL CHECK (level IN ('must', 'check', 'safe')),  -- safe = chỉ sửa dấu
    kind        text NOT NULL,
    article     text NOT NULL DEFAULT '',          -- trống = cả văn bản
    quote       text NOT NULL DEFAULT '',
    suggestion  text NOT NULL DEFAULT '',          -- trống = phải tự sửa
    reason      text NOT NULL,
    status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'dismissed')),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX law_findings_once_idx
    ON law_findings (upload_id, source, article, md5(quote || '|' || CASE source WHEN 'ai' THEN '' ELSE reason END));
