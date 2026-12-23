# ADR 0002: Công nghệ đề xuất cho giai đoạn đầu

- **Trạng thái:** Đề xuất (chờ xác nhận theo kỹ năng của người làm)
- **Ngày:** 2026-12-20
- **Người quyết định:** _(chưa ghi)_

## Bối cảnh

Cần stack ít thành phần, dễ vận hành, dễ thuê người, hỗ trợ tốt hệ sinh thái AI. Máy phát triển là Windows có Laragon.

## Quyết định (đề xuất)

| Lớp | Lựa chọn | Ghi chú |
|---|---|---|
| Backend/API | Python + FastAPI | Hệ sinh thái AI mạnh, tự sinh tài liệu API |
| CSDL | PostgreSQL | Dữ liệu quan hệ + row-level security cho đa tenant |
| Vector search | pgvector | Một DB làm cả hai việc; xem xét Qdrant khi quy mô lớn |
| Tìm từ khóa | PostgreSQL full-text (OpenSearch nếu cần sau) | Cho hybrid search |
| LLM | Qua API, đặt sau lớp `LLMClient` | Dễ đổi nhà cung cấp |
| Embedding/rerank | Mô hình đa ngôn ngữ, chọn bằng thực nghiệm trên `eval/` | Ghi lại phiên bản |
| Job nền | Celery/RQ + Redis | Cập nhật luật định kỳ |
| Frontend | Next.js (dashboard, đã thay bằng React + Vite ở ADR 0014) + widget JS thuần | Widget nhúng được vào web khách |
| Đóng gói | Docker | Đồng nhất local/staging/production |

## Hệ quả

- Cần cài thêm Python, Docker, Node.js trên máy (ngoài Laragon).
- Nếu người làm quen PHP/Laravel hơn Python, có thể giữ Laravel cho dashboard và quản trị, còn lõi RAG vẫn nên là dịch vụ Python riêng. Khi đó cần ADR mới.
- Mọi lựa chọn mô hình (LLM, embedding, rerank) phải được xác nhận bằng bộ đánh giá, không chọn theo cảm tính.
