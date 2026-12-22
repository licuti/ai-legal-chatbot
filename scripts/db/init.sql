-- Chỉ dùng cho môi trường phát triển cũ (một vai trò postgres duy nhất). Docker Compose hiện dùng
-- scripts/db/docker-init.sh; các extension pg_trgm và unaccent do migration 0001 tự tạo.
-- pgvector KHÔNG còn cần (xem docs/adr/0008).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
