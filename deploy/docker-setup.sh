#!/usr/bin/env bash
# Cài hệ thống bằng Docker trên một máy đã có Docker + Docker Compose v2:  bash deploy/docker-setup.sh
# Chạy lại được: không ghi đè .env đã có, không nạp trùng luật, chỉ tạo tenant mẫu khi chưa có tenant nào.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v docker >/dev/null || { echo "Chưa có docker."; exit 1; }
docker compose version >/dev/null || { echo "Cần Docker Compose v2 (lệnh 'docker compose')."; exit 1; }

rand() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

if [ ! -f .env ]; then
  echo "==> Tạo .env với mật khẩu ngẫu nhiên"
  umask 077
  cat > .env <<ENVEOF
APP_SECRET_KEY=$(rand)$(rand)
POSTGRES_PASSWORD=$(rand)
LEGAL_OWNER_PASSWORD=$(rand)
LEGAL_APP_PASSWORD=$(rand)
LLM_PROVIDER=extractive
LLM_API_KEY=
ENVEOF
else
  echo "==> Dùng .env đã có (không ghi đè)"
fi

echo "==> Dựng và chạy các dịch vụ (lần đầu mất vài phút)"
docker compose up -d --build

echo "==> Chờ API sẵn sàng"
for _ in $(seq 1 60); do
  if docker compose exec -T api python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/readyz', timeout=3)" >/dev/null 2>&1; then
    READY=1; break
  fi
  sleep 3
done
[ "${READY:-0}" = 1 ] || { echo "API chưa sẵn sàng. Xem: docker compose logs --tail=80 api migrate db"; exit 1; }

tools() { docker compose run --rm -T tools "$@"; }
load() { # file số_hiệu tiêu_đề hiệu_lực lĩnh_vực
  if [ -f "$1" ]; then
    tools python -m ingest.load "/app/$1" --doc-number "$2" --title "$3" --effective-from "$4" \
      --fields "$5" --hierarchy-level 2
  else
    echo "Bỏ qua (không thấy $1)"
  fi
}
echo "==> Nạp luật mẫu"
BLLD=data/processed/bo-luat-lao-dong-45-2019-qh14.chunks.jsonl
if [ -f "$BLLD" ]; then  # bản gốc 2019 + các sửa đổi hiệu lực 01/01/2026 và 01/7/2026
  tools python -m ingest.consolidate "/app/$BLLD" --amendments ingest/amendments/45-2019-qh14.json --fields lao_dong
else
  echo "Bỏ qua (không thấy $BLLD)"
fi
load data/processed/luat-bhxh-41-2024-qh15.chunks.jsonl "41/2024/QH15" "Luật Bảo hiểm xã hội 2024" 2025-07-01 bao_hiem_xa_hoi

if grep -qE '^EMBEDDING_PROVIDER=.+' .env; then
  echo "==> Tạo embedding"
  tools python -m ingest.embed || echo "Không tạo được embedding; hệ thống vẫn chạy bằng tìm từ khóa."
fi

echo "==> Tenant mẫu"
if [ "$(tools python -m app.admin list-tenants | wc -l)" -eq 0 ]; then
  OUT="$(tools python -m app.admin create-tenant --name "Tenant thử" --fields lao_dong,bao_hiem_xa_hoi --plan api)"
  TID="$(echo "$OUT" | grep -oE '[0-9a-f]{8}-[0-9a-f-]{27}' | head -1)"
  echo "$OUT"
  tools python -m app.admin create-key --tenant "$TID" --kind sk --label "khóa thử"
  echo "(Khóa chỉ hiện một lần, hãy lưu lại.)"
fi

echo
echo "Xong. Thử: curl -s localhost:8000/readyz"
echo "Xem log: docker compose logs -f api   |   Dừng: docker compose down   |   Cập nhật mã: bash deploy/docker-update.sh"
