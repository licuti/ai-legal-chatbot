# ADR 0008: Tìm kiếm lai (từ khóa + vector + rerank), vector lưu trong PostgreSQL dạng bytea

- Trạng thái: Đã chấp nhận (tạm thời; xem "Khi nào xem lại")
- Ngày: 2026-12-21

## Bối cảnh

Tìm từ khóa đã chạm trần: bộ 15 câu mẫu chỉ đúng ở vị trí đầu 8/15 và có trong top-5 10/15. Lỗi điển hình là câu hỏi
dùng từ khác với luật ("sa thải" so với "đơn phương chấm dứt hợp đồng") hoặc từ phổ biến trong nhiều văn bản.

## Quyết định

1. **Tìm lai.** Lấy ứng viên từ hai nguồn (từ khóa, vector), trộn bằng Reciprocal Rank Fusion
   (`RETRIEVAL_RRF_K`, mặc định 60), tùy chọn rerank `RERANK_TOP_N` đoạn đầu bằng API rerank.
2. **Mọi thành phần đều tùy chọn.** Không cấu hình embedding, hoặc dịch vụ embedding/rerank lỗi hay hết hạn,
   hệ thống tự lùi về tìm từ khóa như trước. Sự cố nhà cung cấp không được làm hỏng việc trả lời.
3. **Cổng "đủ căn cứ" giữ nguyên mặc định** (độ phủ từ khóa >= `RETRIEVAL_MIN_COVERAGE`). Điểm vector và điểm
   rerank phụ thuộc mô hình nên chỉ được dùng làm cổng bổ sung khi đặt `RETRIEVAL_MIN_SIMILARITY` /
   `RETRIEVAL_MIN_RERANK_SCORE`, sau khi đo bằng `python -m eval.retrieval --calibrate`. Lý do: cổng này là
   hàng rào chống trả lời khi không có căn cứ; không đổi nó dựa trên điểm chưa được đo.
4. **Lưu vector trong bảng `chunk_embeddings` dạng bytea (float32, đã chuẩn hóa), tính cosine bằng numpy
   trong tiến trình API**, không dùng pgvector. Lý do: chạy trên mọi PostgreSQL (kể cả Laragon trên Windows)
   mà không cài extension; không cố định số chiều nên đổi mô hình không cần migration; kiểm thử được đầy đủ.
   Chỉ mục tự nạp lại khi số lượng hoặc id lớn nhất của embedding thay đổi.
5. **Nhà cung cấp:** Voyage (embedding + rerank) hoặc API tương thích OpenAI (chỉ embedding). Voyage được chọn làm
   mặc định gợi ý vì có mô hình đa ngôn ngữ và rerank; chưa đo trên tiếng Việt pháp lý, nên mô hình cuối cùng
   do kết quả đo quyết định. Bộ nhúng `hash` chỉ để thử luồng, không có ngữ nghĩa.

## Hệ quả

- Mỗi câu hỏi tốn thêm một lần gọi embedding (và một lần rerank nếu bật): thêm độ trễ và chi phí.
- Mỗi tiến trình API giữ ma trận vector trong RAM: khoảng `số đoạn x số chiều x 4` byte
  (50.000 đoạn x 1024 chiều ~ 200 MB mỗi tiến trình). Có thể giảm bằng `EMBEDDING_DIMENSION=512`.
- Sau mỗi lần nạp luật mới phải chạy `python -m ingest.embed`; đoạn chưa có embedding vẫn được tìm bằng từ khóa.
- Việc gửi nội dung câu hỏi tới nhà cung cấp embedding/rerank là một luồng dữ liệu mới ra ngoài hệ thống
  (câu hỏi người dùng có thể chứa thông tin cá nhân): cần ghi vào `docs/05` và thỏa thuận xử lý dữ liệu.

## Kết quả đo

Cơ chế (trộn, lùi về từ khóa khi lỗi, lọc theo hiệu lực và lĩnh vực, nạp lại chỉ mục) đã kiểm tra bằng test. Với bộ nhúng
`hash` (không có ngữ nghĩa) trên 375 đoạn: 7/15 đúng vị trí đầu, đúng như kỳ vọng.

**Đo với mô hình thật** (2026-12-21, VPS, `text-embedding-3-small` qua dịch vụ tương thích OpenAI, 375/375 đoạn đã
nhúng, chưa có rerank; bộ 15 câu trong phạm vi và 6 câu ngoài phạm vi trong `eval/`):

| | Chỉ từ khóa | Hybrid (từ khóa + vector, RRF) |
|---|---|---|
| Đúng ở vị trí 1 (15 câu) | 8/15 | 7/15 |
| Có trong top-5 | 10/15 | 10/15 |
| Được trả lời | 13/15 | 12/15 |
| Ngoài phạm vi, từ chối đúng (6 câu) | 5/6 | 5/6 |

Điểm tương đồng của đoạn đứng đầu: trong phạm vi nhỏ nhất 0,320, trung vị 0,619; ngoài phạm vi lớn nhất 0,508, trung vị
0,373. Hai khoảng chồng nhau.

Kết luận: với mô hình này, hybrid **không cải thiện** so với tìm từ khóa (chênh 1 câu trên 15 nằm trong nhiễu của mẫu nhỏ,
nên chưa chứng tỏ hybrid kém hơn). Không đặt `RETRIEVAL_MIN_SIMILARITY` vì điểm trong và ngoài phạm vi chồng nhau; cổng
"đủ căn cứ" giữ nguyên theo độ phủ từ khóa. Khuyến nghị vận hành: để embedding tắt cho đến khi có kết quả tốt hơn. Chưa
đo: rerank, mô hình embedding khác (ví dụ Voyage đa ngôn ngữ), và bộ câu hỏi lớn hơn. Chưa tìm ra nguyên nhân
(mô hình yếu với tiếng Việt pháp lý, văn bản nhúng có tiền tố tiêu đề, hay trọng số RRF); cần thử từng yếu tố trước khi kết luận.

## Khi nào xem lại

- Kho vượt khoảng 50.000 đoạn, hoặc cần nhiều tiến trình API cùng giữ ma trận lớn: chuyển sang pgvector
  (HNSW) và giữ `chunk_embeddings` làm nguồn.
- Nếu `--calibrate` cho thấy điểm trong và ngoài phạm vi chồng lên nhau: không dùng điểm đó làm cổng.
