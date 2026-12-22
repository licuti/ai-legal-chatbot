# 12. Bảng kiểm tra sau cài đặt (bàn giao giữa Claude và người vận hành)

Cập nhật: 2026-12-21. Hệ thống đã được cài lên VPS bằng Docker Compose (cách cài: `deploy/README.md`).
Claude không truy cập được VPS, nên file này là **nơi trao đổi**: Claude ghi việc cần kiểm tra, người vận hành (bạn hoặc
công cụ của bạn) chạy lệnh trên VPS và **dán kết quả vào các khung ` ```text ` bên dưới**, rồi đưa lại file cho Claude đọc.

Quy tắc an toàn:
- **Không dán** khóa `sk_`, `pk_`, `LLM_API_KEY`, `EMBEDDING_API_KEY`, mật khẩu hay nội dung `.env`. Lệnh bên dưới đều
  đọc khóa từ biến môi trường để khỏi phải gõ khóa vào lệnh. Nếu kết quả lỡ có khóa, thay bằng `***` trước khi dán.
- Lệnh chạy trong thư mục dự án trên VPS (nơi có `docker-compose.yml`).
- Gặp lỗi thì dán nguyên thông báo lỗi vào khung, đừng tự sửa cấu hình hệ thống rồi bỏ qua.

---

## 1. Kiểm tra tự động toàn bộ (làm trước, chỉ cần một lệnh)

Lấy khóa `sk_` đã được in ra khi chạy `deploy/docker-setup.sh` (hoặc tạo khóa mới:
`docker compose run --rm tools python -m app.admin create-key --tenant <ID_TENANT> --kind sk`). Rồi:

```bash
read -rs SK && export SK        # gõ/dán khóa sk_ rồi Enter (không hiện trên màn hình)
docker compose run --rm -e SK="$SK" tools python -m eval.smoke --base http://api:8000
```

Script kiểm tra `/healthz`, `/readyz`, từ chối khi thiếu khóa, 21 câu hỏi mẫu (đúng Điều chưa, độ trễ), và một lượt hỏi
dạng luồng; không in khóa. **Kết quả mong đợi** khi `LLM_PROVIDER=extractive`: trong phạm vi đúng 8/15, được trả lời
13/15; ngoài phạm vi từ chối đúng 5/6; mọi lệnh HTTP 200 (thiếu khóa là 401); sự kiện luồng cuối là `final`.
Với LLM thật, số "đúng Điều" gần như không đổi (phụ thuộc tìm kiếm), nhưng câu trả lời là văn bản tổng hợp và độ trễ
tăng lên.

Kết quả (dán nguyên đầu ra):

```text
(dán vào đây)
```

## 2. Kiểm tra cấu hình và an toàn

Claude cần các kết quả sau (không chứa bí mật). Dán từng khung.

**2.1. Dịch vụ đang chạy, cổng công bố.** Mong đợi: `api` công bố cổng 8000; `db` và `redis` **không** có cổng công bố ra
ngoài; `migrate` đã thoát với mã 0.
```bash
docker compose ps -a --format 'table {{.Name}}\t{{.Status}}\t{{.Ports}}'
```
```text
(dán vào đây)
```

**2.2. Migration và dữ liệu.** Mong đợi: có `0001_core.sql` và `0002_embeddings.sql`; `chunks` khoảng 375; `tenants` ≥ 1.
```bash
docker compose exec -T db psql -U postgres -d legal_chatbot -tAc "select name from schema_migrations order by 1"
docker compose exec -T db psql -U postgres -d legal_chatbot -tAc "select (select count(*) from chunks) as chunks, (select count(*) from chunk_embeddings) as embeddings, (select count(*) from tenants) as tenants, (select count(*) from api_keys) as keys"
```
```text
(dán vào đây)
```

**2.3. API chạy bằng vai trò không phải chủ sở hữu** (nếu chạy bằng `postgres` thì cách ly dữ liệu giữa các tenant không
còn hiệu lực). Mong đợi: có dòng `legal_app`.
```bash
docker compose exec -T db psql -U postgres -d legal_chatbot -tAc "select usename, count(*) from pg_stat_activity where datname='legal_chatbot' group by 1 order by 1"
```
```text
(dán vào đây)
```

**2.4. Log của API** (chỉ dán các dòng có `WARNING`/`ERROR`/`Traceback`, bỏ khóa nếu có).
```bash
docker compose logs --tail=200 api | grep -iE "warning|error|traceback" | tail -30
```
```text
(dán vào đây; để trống nếu không có dòng nào)
```

**2.5. Tài nguyên.**
```bash
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'; df -h / | tail -1
```
```text
(dán vào đây)
```

## 3. LLM (dịch vụ `https://api.vilao.ai/v1`)

Claude **chưa xác minh** được dịch vụ này tương thích OpenAI (trang gốc không có tài liệu API). Cần xác nhận bằng lệnh
dưới đây, rồi đặt `.env` (`LLM_PROVIDER=openai`, `LLM_BASE_URL=https://api.vilao.ai/v1`, `LLM_API_KEY`,
`LLM_MODEL_ANSWER=<tên mô hình>`) và `docker compose up -d`.

**3.1. Danh sách mô hình** (chỉ dán tên mô hình, không dán khóa). Nếu lỗi, dán nguyên thông báo lỗi.
```bash
set -a; . ./.env; set +a
curl -s "$LLM_BASE_URL/models" -H "Authorization: Bearer $LLM_API_KEY" | python3 -c "import sys,json; print([m.get('id') for m in json.load(sys.stdin).get('data',[])][:60])"
```
```text
(dán vào đây)
```

**3.2. Mô hình đang dùng và kiểu phản hồi.** Dán giá trị `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL_ANSWER` (không dán
khóa):
```bash
grep -E '^(LLM_PROVIDER|LLM_BASE_URL|LLM_MODEL_ANSWER)=' .env
```
```text
(dán vào đây)
```

**3.3. Một câu trả lời thật.** Mong đợi: `status: answered`, trích dẫn Điều 105, câu trả lời là văn bản tổng hợp có dấu
`[1]` (không phải kiểu "Theo ..., quy định như sau:" của chế độ trích nguyên văn).
```bash
curl -s -w '\nHTTP %{http_code} trong %{time_total}s\n' localhost:8000/v1/chat -H "Authorization: Bearer $SK" -H "Content-Type: application/json" -d '{"question":"Thời giờ làm việc bình thường là bao nhiêu giờ một ngày?"}' | head -c 1500
```
```text
(dán vào đây)
```

**3.4. Dịch vụ có endpoint embedding không?** (tùy chọn, quyết định ở mục 4). Thay `<mô hình embedding>` bằng tên trong
danh sách 3.1; nếu không có mô hình embedding thì bỏ qua.
```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$LLM_BASE_URL/embeddings" -H "Authorization: Bearer $LLM_API_KEY" -H "Content-Type: application/json" -d '{"model":"<mô hình embedding>","input":"thử"}'
```
```text
(dán vào đây: 200 = có; 404/400 = không hoặc sai tên)
```

## 4. Tìm kiếm theo ngữ nghĩa (chỉ làm khi mục 3.4 trả 200 hoặc đã có khóa Voyage)

Hiện chỉ tìm từ khóa (đúng 8/15). Muốn cải thiện, đặt trong `.env` rồi `docker compose up -d`:
```
EMBEDDING_PROVIDER=openai          # hoặc voyage
EMBEDDING_MODEL=<mô hình embedding>
EMBEDDING_BASE_URL=https://api.vilao.ai/v1   # bỏ dòng này nếu dùng voyage
EMBEDDING_API_KEY=<khóa>           # dùng chung khóa vilao thì đặt cùng giá trị với LLM_API_KEY
```
Rồi chạy và dán kết quả:
```bash
docker compose run --rm tools python -m ingest.embed
docker compose run --rm tools python -m eval.retrieval --keyword-only | tail -3
docker compose run --rm tools python -m eval.retrieval --calibrate | tail -16
```
```text
(dán vào đây)
```
Claude sẽ so hai dòng "đúng ở vị trí 1", ghi vào `docs/adr/0008-tim-kiem-lai.md` và đề xuất ngưỡng. Lưu ý: bật embedding
nghĩa là câu hỏi của người dùng được gửi tới nhà cung cấp embedding.

## 5. Quyết định cần chủ dự án trả lời

Đánh dấu `[x]` và ghi đáp án vào cột phải.

| Xong | Quyết định | Đáp án |
|---|---|---|
| [ ] | Tên mô hình trả lời dùng với vilao (`LLM_MODEL_ANSWER`) | |
| [ ] | Có dùng embedding không; nếu có thì nhà cung cấp và mô hình (vilao `/embeddings` hay Voyage) | |
| [ ] | Tên miền để đặt HTTPS (Nginx/Caddy) và có đặt `API_BIND=127.0.0.1` sau proxy không | |
| [ ] | Domain trang web sẽ nhúng widget đầu tiên (để đăng ký origin và thử widget) | |
| [ ] | Việc tiếp theo muốn Claude làm: dashboard cho đối tác / thêm luật (thuế TNCN, đất đai) / bot cập nhật dữ liệu / khác | |

## 6. Việc người vận hành nên làm ngoài các mục trên

- [ ] Sao lưu: `docker compose exec -T db pg_dump -U postgres legal_chatbot > backup.sql` định kỳ, thử khôi phục một lần.
- [ ] Docker tự chạy khi khởi động máy: `systemctl enable docker` (các dịch vụ đã có `restart: unless-stopped`).
- [ ] Hủy các token cũ đã lộ (SSH token Instabox trong ảnh chụp màn hình) nếu còn hiệu lực.
- [ ] Mở cổng 8000 trong firewall của VPS nếu cần gọi từ bên ngoài; khi đã có HTTPS thì đóng lại và dùng cổng 443.
- [ ] Khi đặt sau Nginx: `proxy_buffering off` cho các đường dẫn `/v1/chat/stream` và `/v1/widget/chat/stream`
  (Caddy: `flush_interval -1`), nếu không chữ không hiện dần.

## 7. Tra cứu nhanh

| Việc | Lệnh |
|---|---|
| Xem trạng thái / log | `docker compose ps` / `docker compose logs -f api` |
| Áp dụng thay đổi `.env` | `docker compose up -d` |
| Cập nhật mã mới (giữ dữ liệu) | `bash deploy/docker-update.sh` |
| Nạp thêm luật | `docker compose run --rm tools python -m ingest.load /app/data/processed/X.chunks.jsonl --doc-number ... --title ... --effective-from ... --fields ...` rồi `... ingest.embed` nếu dùng embedding |
| Tạo khóa / liệt kê tenant | `docker compose run --rm tools python -m app.admin create-key --tenant <ID> --kind sk|pk` / `list-tenants` |
| Lỗi `readyz` 503 | `docker compose logs --tail=80 migrate db api` |
| Lỗi 502 `llm_error` | Xem log API (mục 2.4); kiểm tra `LLM_BASE_URL`, khóa và tên mô hình bằng mục 3.1 |
| Widget báo "chưa được phép hoạt động trên trang này" | Đăng ký domain: `POST /v1/tenant/origins` (đúng cả giao thức và cổng) |
| `down -v` | **Xóa toàn bộ dữ liệu.** Không dùng trừ khi muốn làm lại từ đầu |

Giới hạn đã biết của tìm từ khóa (không phải lỗi cài đặt): khoảng 2/15 câu mẫu trong phạm vi bị từ chối nhầm, và câu
"Thuế thu nhập cá nhân tính thế nào?" vẫn lọt qua khi bật Luật BHXH. Cài đặt, cách chạy lệnh quản trị không Docker và
bảng lỗi chi tiết: `deploy/README.md`.


---

## 8. Báo cáo kết quả kiểm tra thực tế trên VPS (2026-12-21)

- **Môi trường:** Instabox Debian 13 (`/data/workspace/ai-legal-chatbot`), `db` (`pgvector/pgvector:pg16`) và `redis` (`redis:7-alpine`) chạy bằng Docker Compose; `uvicorn` chạy từ `.venv` trên host (cổng `8000`).
- **Mục 1 (`eval.smoke`):** Tạm bỏ qua do `deepseek/deepseek-v4.1-flash-1214-free` mất ~`46.55s`/câu (21 câu sẽ mất ~16 phút).
- **Mục 2.1 (dịch vụ đang chạy):**
  ```text
  NAME                  STATUS                  PORTS
  legal_chatbot_db      Up 23 hours (healthy)   0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp
  legal_chatbot_redis   Up 23 hours (healthy)   0.0.0.0:6379->6379/tcp, [::]:6379->6379/tcp
  ```
- **Mục 2.2 (migration và dữ liệu):**
  ```text
  0001_core.sql
  0002_embeddings.sql
  375|375|1|1
  ```
- **Mục 2.3 (`pg_stat_activity`):** `postgres|1` (API mở kết nối theo từng request nên lúc kiểm tra không có session idle; `DATABASE_URL` trong `.env` đang trỏ vai trò `legal_app`).
- **Mục 2.4 (log API):** Không có dòng `WARNING`/`ERROR`/`Traceback`.
- **Mục 2.5 (tài nguyên):**
  ```text
  NAME                  MEM USAGE / LIMIT     CPU %
  legal_chatbot_redis   7.309MiB / 3.844GiB   0.30%
  legal_chatbot_db      70.2MiB / 3.844GiB    0.02%
  /dev/root        16G  5.5G  9.3G  38% /
  /dev/vdb         20G  4.6G   15G  24% /data
  ```
- **Mục 3.1 (`/models`):** `HTTP 200 ['deepseek/deepseek-v4.1-flash-1214-free', 'z-ai/glm-5.3-flash', 'text-embedding-3-small']`
- **Mục 3.2 (cấu hình, không kèm khóa):**
  ```text
  LLM_PROVIDER=openai
  LLM_BASE_URL=https://api.vilao.ai/v1
  LLM_MODEL_ANSWER=deepseek/deepseek-v4.1-flash-1214-free
  EMBEDDING_PROVIDER=openai
  EMBEDDING_BASE_URL=https://api.vilao.ai/v1
  EMBEDDING_MODEL=emb/text-embedding-3-small
  ```
- **Mục 3.3 (`/v1/chat` mẫu — *"Thời giờ làm việc bình thường là bao nhiêu giờ một ngày?"*):** `HTTP 200 in 46.55s`, `"status": "answered"`, trích dẫn đúng Điều 105 Bộ luật Lao động 2019 (`[1]`), kèm lưu ý `[2]`, `[3]`.
- **Mục 3.4 (`/embeddings`):** `HTTP 200` (đã tạo đủ `375/375` embeddings).
- **Mục 4 (đánh giá tìm kiếm):**
  ```text
  --keyword-only:
  Trong phạm vi (15 câu): đúng ở vị trí 1 = 8/15, có trong top-5 = 10/15, được trả lời = 13/15
  Ngoài phạm vi (6 câu): từ chối đúng = 5/6

  --calibrate (emb/text-embedding-3-small, chưa có rerank):
  Trong phạm vi (15 câu): đúng ở vị trí 1 = 7/15, có trong top-5 = 10/15, được trả lời = 12/15
  Ngoài phạm vi (6 câu): từ chối đúng = 5/6

  Điểm sim của đoạn đứng đầu:
    trong phạm vi : min 0.320, trung vị 0.619
    ngoài phạm vi : max 0.508, trung vị 0.373
  ```
  Hai khoảng `sim` (`[0.320, 0.508]`) chồng nhau nên không nên đặt `RETRIEVAL_MIN_SIMILARITY` làm cổng.

---

## 9. Nhận xét của Claude về báo cáo mục 8 và việc cần làm tiếp

Cập nhật: 2026-12-21. Đọc báo cáo thì thấy môi trường thật khác tài liệu: API chạy bằng `uvicorn` từ `.venv` trên host
(không phải container `api`), DB dùng ảnh `pgvector/pgvector:pg16`. Cách này dùng được, nhưng một số kiểm tra trong
file này phải đổi cho khớp. Các kết luận dưới đây chỉ dựa trên những gì báo cáo ghi.

### 9.1. Cần xử lý ngay: PostgreSQL và Redis đang mở ra internet

Mục 2.1 cho thấy `0.0.0.0:5432` và `0.0.0.0:6379`. Docker tự thêm quy tắc iptables nên **tường lửa `ufw` không chặn được
cổng này**. Bất kỳ ai biết IP của VPS đều kết nối tới được Postgres (chứa khóa API đã băm, câu hỏi người dùng) và Redis
(thường không có mật khẩu). Cách sửa: trong `docker-compose.yml` trên VPS, đổi thành
`"127.0.0.1:5432:5432"` và `"127.0.0.1:6379:6379"` (uvicorn trên host vẫn kết nối được qua localhost), rồi
`docker compose up -d`. Nếu mật khẩu `postgres` từng là mật khẩu mặc định hoặc dễ đoán, **đổi mật khẩu**, và xem log
Postgres/Redis có kết nối lạ không.

Dán kết quả (chạy sau khi sửa; mong đợi: cả hai cổng chỉ nghe `127.0.0.1`, và kiểm tra từ máy khác thất bại):
```bash
docker compose ps --format 'table {{.Name}}\t{{.Ports}}'
ss -tlnp | grep -E ':(5432|6379|8000)\b'
# chạy trên một máy KHÁC (ví dụ laptop của bạn), thay IP_VPS:
#   PowerShell: Test-NetConnection IP_VPS -Port 5432
```
```text
(dán vào đây)
```

### 9.2. Mục 2.3 chưa chứng minh được API dùng vai trò `legal_app`

Dòng `postgres|1` chính là kết nối của lệnh `psql -U postgres` vừa chạy, nên nó không nói gì về API. Cần chứng minh
trực tiếp rằng vai trò API không phải chủ bảng và bị ràng buộc bởi RLS (nếu API chạy bằng `postgres` thì cách ly dữ liệu
giữa các tenant không còn tác dụng):
```bash
docker compose exec -T db psql -U postgres -d legal_chatbot -tAc "select rolname, rolsuper, rolbypassrls from pg_roles where rolname in ('postgres','legal_owner','legal_app')"
docker compose exec -T db psql -U postgres -d legal_chatbot -tAc "select distinct tableowner from pg_tables where schemaname='public'"
docker compose exec -T db psql -U postgres -d legal_chatbot -tAc "select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('api_keys','request_log','tenants')"
# đăng nhập bằng đúng DATABASE_URL của API và đếm hàng khi chưa chọn tenant (mong đợi 0):
set -a; . ./.env; set +a
docker compose exec -T db psql "$DATABASE_URL" -tAc "select current_user, (select count(*) from api_keys)"
```
Mong đợi: `legal_app` có `rolsuper=f`, `rolbypassrls=f`; chủ bảng là `legal_owner` (hoặc vai trò khác `legal_app`);
dòng cuối là `legal_app|0`. Nếu `DATABASE_URL` có mật khẩu, kết quả lệnh cuối không chứa mật khẩu nên dán được; đừng dán
chính biến `DATABASE_URL`.
```text
(dán vào đây)
```

### 9.3. Độ trễ 46,55 giây mỗi câu là quá chậm để dùng thật

Với `LLM_TIMEOUT_SECONDS` mặc định 60 giây, câu chậm hơn một chút sẽ lỗi 502. Số này là của mô hình
`deepseek/deepseek-v4.1-flash-1214-free` qua vilao (tìm kiếm trong hệ thống chỉ mất khoảng 50 ms). Đo riêng từng mô hình
để biết lỗi nằm ở đâu (thay `<mô hình>`; chạy hai lần, một lần cho mỗi mô hình trong 3.1):
```bash
set -a; . ./.env; set +a
for M in deepseek/deepseek-v4.1-flash-1214-free z-ai/glm-5.3-flash; do
  echo "== $M"
  curl -s -o /dev/null -w 'HTTP %{http_code} trước byte đầu %{time_starttransfer}s, tổng %{time_total}s\n' \
    "$LLM_BASE_URL/chat/completions" -H "Authorization: Bearer $LLM_API_KEY" -H "Content-Type: application/json" \
    -d "{\"model\":\"$M\",\"max_tokens\":300,\"messages\":[{\"role\":\"user\",\"content\":\"Giờ làm việc bình thường một ngày là mấy giờ? Trả lời một câu.\"}]}"
done
```
```text
(dán vào đây)
```
Sau đó đặt `LLM_MODEL_ANSWER` sang mô hình nhanh hơn, `docker compose up -d` (hoặc khởi động lại `uvicorn`), và chạy
bản kiểm tra rút gọn (5 câu thay vì 21 để không mất 16 phút):
```bash
SK=<khóa sk_> python -m eval.smoke --base http://localhost:8000 --limit 5
```
```text
(dán vào đây)
```
Mô hình "free" thường bị giới hạn tốc độ và hàng đợi; nếu mô hình trả phí cũng chậm thì nên bật `/v1/chat/stream` ở các
nơi gọi (widget đã dùng sẵn) để người dùng thấy chữ hiện dần thay vì chờ cả câu.

### 9.4. Tìm kiếm ngữ nghĩa với `text-embedding-3-small`: chưa cải thiện

Đã ghi số đo vào `docs/adr/0008-tim-kiem-lai.md`. Tóm tắt: hybrid 7/15 đúng ở vị trí 1 (từ khóa: 8/15), top-5 vẫn 10/15,
được trả lời 12/15 (từ khóa: 13/15), điểm tương đồng trong và ngoài phạm vi chồng nhau (0,320 đến 0,508) nên không đặt
được ngưỡng. Mẫu chỉ 15 câu nên chênh 1 câu không đủ để nói hybrid kém hơn, nhưng cũng không có bằng chứng nó tốt hơn.
**Khuyến nghị: tắt embedding** (xóa `EMBEDDING_PROVIDER` khỏi `.env`) cho đến khi có mô hình hoặc rerank cho kết quả tốt
hơn; việc này bớt một lần gọi API mỗi câu hỏi (giảm độ trễ và chi phí) và tránh gửi câu hỏi người dùng ra nhà cung cấp
thứ hai khi không có lợi ích. Dữ liệu đã nạp (`375/375`) giữ nguyên, bật lại bất cứ lúc nào.
Một chi tiết cần xác nhận: `/models` liệt kê `text-embedding-3-small` nhưng `.env` đặt
`EMBEDDING_MODEL=emb/text-embedding-3-small`. Cả hai cùng chạy được thì bỏ qua; nếu chỉ một tên đúng, ghi vào đây:
```text
(dán vào đây)
```

### 9.5. Mục 5 (quyết định): còn trống

Vẫn cần bạn điền tên mô hình trả lời chốt (sau 9.3), tên miền HTTPS, domain trang nhúng widget đầu tiên và việc tiếp theo.
Gợi ý của Claude cho việc tiếp theo, theo thứ tự: (1) sửa 9.1 và 9.2, (2) chốt mô hình nhanh, (3) chọn một trong
"thêm luật thuế TNCN" hoặc "dashboard cho đối tác".
