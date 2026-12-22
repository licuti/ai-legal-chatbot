#!/bin/bash
# Chạy một lần khi volume PostgreSQL còn trống (docker-entrypoint-initdb.d).
# Tạo hai vai trò: legal_owner (sở hữu bảng: migration, nạp luật, quản trị) và legal_app (chạy API,
# không sở hữu bảng nên row-level security có hiệu lực).
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<EOSQL
CREATE ROLE legal_owner LOGIN PASSWORD '${LEGAL_OWNER_PASSWORD}';
CREATE ROLE legal_app LOGIN PASSWORD '${LEGAL_APP_PASSWORD}';
ALTER DATABASE ${POSTGRES_DB} OWNER TO legal_owner;
EOSQL
