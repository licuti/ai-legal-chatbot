-- Quyền cho vai trò chạy dịch vụ (legal_app). Vai trò này KHÔNG sở hữu bảng nên row-level security có hiệu lực.
-- Chạy bằng vai trò sở hữu bảng hoặc superuser, sau mỗi lần migration thêm bảng mới.
GRANT USAGE ON SCHEMA public TO legal_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO legal_app;
GRANT INSERT, UPDATE ON api_keys TO legal_app;
GRANT INSERT ON request_log TO legal_app;
GRANT UPDATE (feedback, feedback_reason) ON request_log TO legal_app;
GRANT UPDATE ON tenant_configs TO legal_app;
-- Thông tin liên hệ người đăng ký: dịch vụ chỉ ghi, không đọc lại được.
REVOKE SELECT ON signup_requests FROM legal_app;
GRANT INSERT ON signup_requests TO legal_app;
-- Tài khoản, phiên và nhật ký của chủ hệ thống: dịch vụ công khai không được đụng tới.
REVOKE ALL ON admin_users, admin_sessions, admin_log FROM legal_app;
-- Bản nháp văn bản luật: chỉ trang /admin.
REVOKE ALL ON law_uploads, law_findings FROM legal_app;
-- Khóa API và cấu hình nhà cung cấp AI: chỉ trang /admin và app/ai.py (ADMIN_DATABASE_URL).
REVOKE ALL ON ai_configs, ai_settings, ai_usage FROM legal_app;
GRANT INSERT, UPDATE ON plan_requests TO legal_app;
GRANT INSERT, DELETE ON tenant_fields, tenant_origins TO legal_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO legal_app;
