-- Đăng ký dùng thử (người vận hành duyệt), gói dịch vụ và hóa đơn chuyển khoản.
CREATE TABLE signup_requests (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_name          text NOT NULL,
    contact_name      text NOT NULL,
    email             text NOT NULL,
    phone             text NOT NULL DEFAULT '',
    website           text NOT NULL DEFAULT '',     -- origin đã chuẩn hóa
    fields            text[] NOT NULL DEFAULT '{}',
    note              text NOT NULL DEFAULT '',
    status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    tenant_id         uuid REFERENCES tenants(id) ON DELETE SET NULL,
    terms_accepted_at timestamptz NOT NULL DEFAULT now(),
    created_at        timestamptz NOT NULL DEFAULT now()
);
-- Gửi lại khi yêu cầu cũ còn chờ thì không tạo thêm dòng.
CREATE UNIQUE INDEX signup_pending_email_idx ON signup_requests (lower(email)) WHERE status = 'pending';

ALTER TABLE tenants ADD COLUMN plan text NOT NULL DEFAULT 'trial';

CREATE TABLE plan_requests (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plan        text NOT NULL,
    status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX plan_requests_pending_idx ON plan_requests (tenant_id) WHERE status = 'pending';

CREATE TABLE invoices (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code        text NOT NULL UNIQUE,               -- cũng là nội dung chuyển khoản
    plan        text NOT NULL,
    amount_vnd  bigint NOT NULL CHECK (amount_vnd > 0),
    status      text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'void')),
    due_on      date NOT NULL,
    paid_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_tenant_idx ON invoices (tenant_id, created_at DESC);

ALTER TABLE plan_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices      ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON plan_requests
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation ON invoices
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
