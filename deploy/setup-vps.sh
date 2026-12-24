#!/usr/bin/env bash
# Cài và chạy thử dự án trên một VPS Debian/Ubuntu (không cần Docker).
#   unzip ai-legal-chatbot.zip && cd ai-legal-chatbot && bash deploy/setup-vps.sh
# Chạy lại được nhiều lần (idempotent). Cần quyền sudo (hoặc chạy bằng root).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
command -v apt-get >/dev/null || { echo "Script chỉ hỗ trợ Debian/Ubuntu (cần apt-get)."; exit 1; }

echo "==> 1/6 Cài gói hệ thống (PostgreSQL, Python)"
$SUDO apt-get update -y
$SUDO apt-get install -y postgresql postgresql-contrib python3 python3-venv python3-pip openssl curl

echo "==> 2/6 Khởi động PostgreSQL"
if ! $SUDO -u postgres psql -qtAc "select 1" >/dev/null 2>&1; then
  $SUDO service postgresql start || $SUDO pg_ctlcluster "$($SUDO pg_lsclusters -h | awk 'NR==1{print $1}')" main start || true
  sleep 3
fi
$SUDO -u postgres psql -qtAc "select 1" >/dev/null || { echo "Không khởi động được PostgreSQL."; exit 1; }

echo "==> 3/6 Tạo .env và cơ sở dữ liệu (hai vai trò: owner chạy migration, app chạy dịch vụ)"
if [ ! -f .env ]; then
  OWNER_PW="$(openssl rand -hex 16)"; APP_PW="$(openssl rand -hex 16)"; SECRET="$(openssl rand -hex 32)"
  cat > .env <<ENVEOF
APP_ENV=production
APP_SECRET_KEY=$SECRET
# Dịch vụ chạy bằng vai trò legal_app (không sở hữu bảng nên row-level security có hiệu lực).
DATABASE_URL=postgresql://legal_app:$APP_PW@127.0.0.1:5432/legal_chatbot
# Dùng cho migration, nạp luật, quản trị (vai trò sở hữu bảng).
ADMIN_DATABASE_URL=postgresql://legal_owner:$OWNER_PW@127.0.0.1:5432/legal_chatbot
LLM_PROVIDER=extractive
LLM_API_KEY=
ENVEOF
  chmod 600 .env
  $SUDO -u postgres psql -qc "CREATE ROLE legal_owner LOGIN PASSWORD '$OWNER_PW'" 2>/dev/null || \
    $SUDO -u postgres psql -qc "ALTER ROLE legal_owner PASSWORD '$OWNER_PW'"
  $SUDO -u postgres psql -qc "CREATE ROLE legal_app LOGIN PASSWORD '$APP_PW'" 2>/dev/null || \
    $SUDO -u postgres psql -qc "ALTER ROLE legal_app PASSWORD '$APP_PW'"
fi
$SUDO -u postgres psql -qtAc "select 1 from pg_database where datname='legal_chatbot'" | grep -q 1 || \
  $SUDO -u postgres psql -qc "CREATE DATABASE legal_chatbot OWNER legal_owner"

echo "==> 4/6 Cài thư viện Python"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q -r requirements.txt -r requirements-ingest.txt

set -a; . ./.env; set +a
as_owner() { DATABASE_URL="$ADMIN_DATABASE_URL" "$@"; }

echo "==> 5/6 Migration, phân quyền, nạp luật mẫu"
as_owner .venv/bin/python -m app.migrate
$SUDO -u postgres psql -qd legal_chatbot -f scripts/db/grants.sql

load() { # file số_hiệu tiêu_đề hiệu_lực lĩnh_vực
  [ -f "$1" ] && as_owner .venv/bin/python -m ingest.load "$1" --doc-number "$2" --title "$3" \
    --effective-from "$4" --fields "$5" --hierarchy-level 2 || echo "Bỏ qua (không thấy $1)"
}
BLLD=data/processed/bo-luat-lao-dong-45-2019-qh14.chunks.jsonl
if [ -f "$BLLD" ]; then  # bản gốc 2019 + các sửa đổi hiệu lực 01/01/2026 và 01/7/2026
  as_owner .venv/bin/python -m ingest.consolidate "$BLLD" --amendments ingest/amendments/45-2019-qh14.json \
    --fields lao_dong
else
  echo "Bỏ qua (không thấy $BLLD)"
fi
load data/processed/luat-bhxh-41-2024-qh15.chunks.jsonl "41/2024/QH15" "Luật Bảo hiểm xã hội 2024" 2025-07-01 bao_hiem_xa_hoi

# Tìm theo ngữ nghĩa (tùy chọn): chỉ chạy khi .env đã đặt EMBEDDING_PROVIDER (và khóa nếu cần)
if grep -qE '^EMBEDDING_PROVIDER=.+' .env; then
  echo "==> Tạo embedding cho các đoạn luật"
  as_owner .venv/bin/python -m ingest.embed || echo "Không tạo được embedding; hệ thống vẫn chạy bằng tìm từ khóa."
fi

echo "==> 6/6 Tạo tenant mẫu và khởi động dịch vụ"
if [ "$(as_owner .venv/bin/python -m app.admin list-tenants | wc -l)" -eq 0 ]; then
  OUT="$(as_owner .venv/bin/python -m app.admin create-tenant --name "Tenant thử" --fields lao_dong,bao_hiem_xa_hoi --plan api)"
  TID="$(echo "$OUT" | grep -oE '[0-9a-f]{8}-[0-9a-f-]{27}' | head -1)"
  echo "$OUT"
  as_owner .venv/bin/python -m app.admin create-key --tenant "$TID" --kind sk --label "khóa thử"
fi
bash deploy/run.sh restart
echo
echo "Xong. Thử: curl http://127.0.0.1:8000/readyz"
echo "Mở cổng 8000 trong tab Ports của dashboard nếu muốn gọi từ bên ngoài."
