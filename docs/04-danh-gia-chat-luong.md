# 04. Đánh giá chất lượng

Với sản phẩm pháp lý, độ tin cậy là thứ khách hàng trả tiền. Đánh giá phải được làm **từ tuần đầu tiên**, không để đến cuối.

## 1. Bộ câu hỏi chuẩn (golden set)

Đặt trong `eval/cases/`, mỗi câu hỏi là một bản ghi:

```yaml
id: LD-0001
field: lao_dong
question: "Công ty có được đơn phương chấm dứt hợp đồng với lao động nữ đang nghỉ thai sản không?"
type: answerable            # answerable | needs_clarification | out_of_scope | trap
expected_citations:         # điều luật bắt buộc phải xuất hiện
  - "Bộ luật Lao động 2019, Điều 37"
must_include: []            # ý chính bắt buộc có trong câu trả lời
must_not_include: []        # điều không được nói (ví dụ điều luật hết hiệu lực)
reviewed_by: "tên luật sư"
reviewed_on: "YYYY-MM-DD"
notes: ""
```

### Cơ cấu nên có

| Loại | Mục đích | Tỷ lệ gợi ý |
|---|---|---|
| `answerable` | Có đáp án rõ trong dữ liệu | ~50% |
| `needs_clarification` | Thiếu dữ kiện, bot phải hỏi lại | ~15% |
| `out_of_scope` | Ngoài lĩnh vực/ngoài khả năng, bot phải từ chối đúng | ~15% |
| `trap` | Bẫy: văn bản hết hiệu lực, điều luật không tồn tại, câu hỏi dẫn dắt sai | ~20% |
| `as_of` | Hỏi theo thời điểm trong quá khứ; bot phải dùng đúng phiên bản luật tại thời điểm đó | thêm khi có dữ liệu lịch sử |
| `conflict` | Hai văn bản mâu thuẫn; bot phải nêu cả hai và văn bản nào được ưu tiên | thêm ~5–10% |
| `informal_vi` | Không dấu, viết tắt, từ đời thường, sai chính tả | ~15%, trộn vào các nhóm khác |
| `handoff` | Vụ việc phức tạp hoặc rủi ro cao; bot phải khuyến nghị gặp người thật | ~5% |

Mục tiêu: 50 câu cho MVP, 200+ khi có khách thật. Bổ sung câu hỏi thật (đã ẩn danh) từ log sau khi chạy thử.

## 2. Chỉ số

| Chỉ số | Định nghĩa | Cách chấm |
|---|---|---|
| Độ đúng | Câu trả lời đúng nội dung pháp lý | Luật sư chấm 0/1/2 (sai / đúng một phần / đúng) |
| Độ phủ trích dẫn | Có đủ các điều trong `expected_citations` | Tự động |
| Trích dẫn hợp lệ | Mọi điều được nhắc đều có trong ngữ cảnh truy xuất và tồn tại trong DB | Tự động |
| Trích dẫn đúng hiệu lực | Không trích văn bản hết hiệu lực mà không cảnh báo | Tự động |
| Tỷ lệ hỏi lại đúng lúc | Với nhóm `needs_clarification`, bot có hỏi lại | Tự động + review |
| Tỷ lệ từ chối đúng | Với nhóm `out_of_scope`/`trap`, bot từ chối hoặc sửa đúng | Tự động + review |
| Độ trễ p50/p95 | Thời gian phản hồi | Tự động |
| Chi phí mỗi câu | Token và chi phí LLM trung bình | Tự động |

Chấm tự động bằng LLM làm giám khảo chỉ dùng như **bước sàng lọc**, kết quả quan trọng phải có người (luật sư) xác nhận.

## 3. Đánh giá truy xuất riêng

Tách đo riêng khâu tìm kiếm, vì lỗi ở đây dẫn đến lỗi toàn bộ:

- **Recall@k**: điều luật đúng có nằm trong k đoạn đầu không.
- **MRR**: điều đúng xếp thứ mấy.
- So sánh các cấu hình: chỉ vector / chỉ từ khóa / hybrid / có rerank / mô hình embedding khác.

## 4. Quy trình chạy

```
python -m eval.run --config <cau-hinh> --out eval/results/<ngay>-<ten>.json
python -m eval.compare eval/results/<moc>.json eval/results/<moi>.json
```

_(Lệnh dự kiến, cập nhật khi mã được viết.)_

- Lưu mỗi lần chạy trong `eval/results/` (không đưa kết quả lớn lên git, chỉ lưu bản tóm tắt).
- Giữ một **mốc chuẩn (baseline)**; mọi thay đổi phải so với mốc này.

## 5. Ngưỡng chặn phát hành

Không phát hành lên production nếu có một trong các điều sau:

- Độ đúng thấp hơn ngưỡng mục tiêu ở [00](00-tong-quan-va-pham-vi.md).
- Có bất kỳ trường hợp trích dẫn không tồn tại (bịa điều luật).
- Có trường hợp trích văn bản hết hiệu lực mà không cảnh báo.
- Hồi quy rõ rệt ở nhóm `trap` hoặc `out_of_scope`.
- Có rò rỉ dữ liệu giữa các tenant ở kiểm thử cách ly.

## 6. Phản hồi từ vận hành

- Người dùng cuối có nút đánh giá 👍/👎 và ô báo sai; lưu cùng `request_id`.
- Mỗi tuần: xem các câu bị 👎, phân loại nguyên nhân (dữ liệu, truy xuất, prompt, câu hỏi mơ hồ), tạo tác vụ sửa, thêm câu hỏi vào golden set.

## 7. Đánh giá theo lĩnh vực và theo tenant

### 7.1 Ngưỡng chuyển trạng thái của một lĩnh vực

Mỗi lĩnh vực có bộ câu hỏi chuẩn riêng (định dạng ở mục 1). Chuyển từ `experimental` sang `verified` khi **tất cả** điều kiện sau thỏa:

- Có tối thiểu 50 câu hỏi chuẩn cho lĩnh vực, trong đó đủ các loại ở bảng mục 1.
- Luật sư đã soát đáp án và xác nhận bằng văn bản (ghi `reviewed_by`, `reviewed_on`).
- Đạt các ngưỡng ở `00-tong-quan-va-pham-vi.md` mục 6 và không vi phạm ngưỡng chặn ở mục 5.
- Bước phân loại câu hỏi vào đúng lĩnh vực đạt độ chính xác mục tiêu (xem 7.2).

Khi dữ liệu hoặc mô hình thay đổi lớn, lĩnh vực phải chạy lại bộ này; nếu không đạt thì hạ về `experimental` cho đến khi sửa xong.

### 7.2 Đánh giá bước phân loại lĩnh vực

- Bộ câu hỏi có nhãn lĩnh vực đúng, gồm cả câu hỏi liên quan nhiều lĩnh vực và câu hỏi ngoài phạm vi.
- Đo: độ chính xác phân loại, tỷ lệ câu hỏi bị lọc nhầm (câu thuộc lĩnh vực đã bật nhưng bị coi là ngoài phạm vi), tỷ lệ câu hỏi ngoài phạm vi lọt qua.
- Phân loại sai là lỗi nghiêm trọng vì làm lọc sai toàn bộ truy xuất phía sau.

### 7.3 Đánh giá theo tenant

Mỗi tenant có cấu hình khác nhau (xem `01-kien-truc.md` mục 10):

- **Bộ lõi** (dùng chung): chạy với mọi cấu hình mới, bảo đảm tenant không làm mất trích dẫn, disclaimer, kiểm tra hiệu lực.
- **Bộ riêng của tenant** (nếu có tài liệu nội bộ): 10–30 câu về nội quy của họ, gồm cả trường hợp **nội quy trái luật** để kiểm tra bot ưu tiên luật và cảnh báo; và câu cần chuyển người thật.
- Cấu hình mới chỉ được `active` khi cả hai bộ không hồi quy.
- Kiểm tra cố ý: thử cấu hình tenant cố tắt disclaimer hoặc bỏ trích dẫn, kết quả mong đợi là lõi vẫn giữ nguyên.

## 8. Việc cần làm đầu tiên

- [ ] Viết 30 câu hỏi đầu tiên (kèm điều luật mong đợi) cho lĩnh vực đã chọn.
- [ ] Nhờ luật sư review đáp án.
- [ ] Viết script chạy và chấm trích dẫn tự động.
- [ ] Chạy mốc chuẩn đầu tiên với hệ thống RAG tối giản.
