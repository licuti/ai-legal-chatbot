#!/usr/bin/env bash
# Cập nhật sau khi đã đưa mã mới lên (giữ nguyên .env và dữ liệu):  bash deploy/docker-update.sh
# Dựng lại ảnh, chạy migration + cấp quyền (dịch vụ migrate), khởi động lại API.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Không thấy .env; đây có phải lần cài đầu? Chạy deploy/docker-setup.sh."; exit 1; }
docker compose up -d --build
docker compose ps
echo "Kiểm tra: curl -s localhost:8000/readyz"
if grep -qE '^EMBEDDING_PROVIDER=.+' .env; then
  echo "Nếu vừa nạp luật hoặc đổi mô hình embedding: docker compose run --rm tools python -m ingest.embed"
fi
