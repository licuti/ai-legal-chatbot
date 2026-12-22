# 00. Tổng quan và phạm vi

## 1. Tầm nhìn

Trở thành lớp "hỏi đáp pháp luật có trích dẫn" mà các phần mềm và doanh nghiệp khác có thể thuê và tích hợp, thay vì tự xây từ đầu.

## 2. Vấn đề cần giải quyết

- Người dùng cuối (nhân viên, khách hàng, người dân) có câu hỏi pháp luật nhưng tra cứu văn bản khó và chậm.
- Doanh nghiệp muốn thêm tính năng hỏi đáp luật vào sản phẩm của mình nhưng thiếu dữ liệu và chuyên môn AI.
- AI tổng quát (chatbot phổ thông) dễ bịa điều luật, không biết luật đã hết hiệu lực, không có nguồn kiểm chứng.

## 3. Định vị

"AI pháp lý as a service": API và widget hỏi đáp pháp luật, **có trích dẫn, có kiểm tra hiệu lực, có thể gắn kho tài liệu riêng của từng khách**.

## 4. Đối tượng

| Nhóm | Ví dụ | Nhu cầu chính |
|---|---|---|
| Khách thuê (B2B) | Phần mềm HR/kế toán, công ty luật, phòng pháp chế, ngân hàng | Nhúng tính năng hỏi đáp luật, tùy biến theo nội quy riêng |
| Người dùng cuối | Nhân viên, khách hàng của đơn vị thuê | Câu trả lời nhanh, rõ nguồn |

**Nhóm khách mục tiêu ban đầu (tạm thời):** phần mềm và đơn vị làm nhân sự, tiền lương, bảo hiểm (phù hợp lĩnh vực mở đầu ở mục 5.2). _Chờ xác nhận sau phỏng vấn thị trường._

## 5. Phạm vi MVP

**Trong phạm vi**
- Các lĩnh vực mở đầu: lao động, bảo hiểm xã hội, thuế thu nhập cá nhân (mục 5.2, quyết định tạm thời), khoảng 10–20 văn bản chính.
- Hỏi đáp một lượt và nhiều lượt, trả lời tiếng Việt, có trích dẫn Điều/Khoản.
- Hiển thị tình trạng hiệu lực của văn bản được trích.
- REST API có API key, một widget chat nhúng cơ bản.
- Bot hỏi lại khi thiếu dữ kiện, và từ chối khi không đủ căn cứ.
- Ghi log (ẩn danh) và bộ đánh giá chất lượng.

**Ngoài phạm vi MVP**
- Soạn thảo hợp đồng, đơn từ.
- Tra cứu án lệ, bản án.
- Thanh toán tự động, hóa đơn tự động.
- Ứng dụng di động riêng.
- Tư vấn cá biệt hóa như luật sư (đánh giá rủi ro vụ việc cụ thể).

## 5.1 Nguyên tắc về kiến thức pháp luật và lĩnh vực

- **Kiến thức pháp luật chỉ có một bản, dùng chung và chỉ đọc.** Các đối tác chỉ khác nhau ở phong thái trả lời và lĩnh vực tư vấn; thêm vào đó là hai tùy chọn không thuộc phạm vi luật: tài liệu nội bộ của công ty và đường chuyển sang người thật.
- **Nạp dữ liệu chung, mở theo lĩnh vực đã kiểm chứng.** Dữ liệu có thể nạp rộng dần, nhưng khách chỉ chọn được những lĩnh vực đã đạt ngưỡng kiểm chứng ở `04-danh-gia-chat-luong.md` mục 7.1.
- **Khi chọn lĩnh vực, giao diện có sẵn vài gợi ý chọn nhanh** (ví dụ "Nhân sự: lao động + BHXH + thuế TNCN"); bấm vào gợi ý thì tự chọn sẵn các lĩnh vực tương ứng, khách vẫn thêm bớt được. Gợi ý chỉ là lối tắt trên giao diện, không phải một thực thể riêng trong dữ liệu.
- **MVP chỉ mở một vài lĩnh vực đầu tiên** (chốt tạm ở mục 5.2), nhưng cơ chế lọc theo lĩnh vực được thiết kế từ đầu.
- Câu hỏi ngoài lĩnh vực đã bật: bot nói rõ phạm vi đang hỗ trợ, không trả lời bừa.

## 5.2 Lĩnh vực mở đầu và gợi ý chọn nhanh (quyết định tạm thời)

Chốt tạm để có thể bắt đầu nạp dữ liệu và soạn bộ câu hỏi; **xác nhận hoặc đổi sau khi phỏng vấn khách** (`docs/08` mục D1).

**Lĩnh vực mở đầu (làm và kiểm chứng trước):**

| Lĩnh vực | Lý do chọn |
|---|---|
| Lao động | Câu hỏi lặp lại nhiều, tình huống rõ, nhiều tổ chức cần |
| Bảo hiểm xã hội | Hay được hỏi cùng lao động (thai sản, nghỉ việc, thất nghiệp) |
| Thuế thu nhập cá nhân | Hay đi kèm câu hỏi về lương, thưởng, bồi thường |

Ba lĩnh vực này cùng xoay quanh quan hệ người lao động - người sử dụng lao động nên dùng chung nhóm khách (phần mềm nhân sự, phòng nhân sự, công ty luật lao động) và một luật sư cố vấn có thể bao quát.

**Gợi ý chọn nhanh trên giao diện:**

| Gợi ý | Các lĩnh vực được chọn sẵn | Trạng thái khi ra mắt |
|---|---|---|
| Nhân sự | Lao động + Bảo hiểm xã hội + Thuế thu nhập cá nhân | Mở (mục tiêu `verified` ở MVP) |
| Doanh nghiệp nhỏ | Doanh nghiệp + Thuế + Hóa đơn + Hợp đồng thương mại cơ bản | Chưa mở (`not_available`), mở khi có khách cần |
| Cá nhân và gia đình | Hôn nhân gia đình + Dân sự + Nhà ở/đất đai | Chưa mở (`not_available`), mở khi có khách cần |

**Lĩnh vực chưa làm:** hình sự, tố tụng, đầu tư, sở hữu trí tuệ, và các lĩnh vực khác. Lý do: rủi ro hậu quả cao hơn, hoặc chưa có khách và chưa có người kiểm chứng.

**Điều kiện mở thêm một lĩnh vực hoặc gợi ý mới:** có ít nhất một khách thật cần, có người chuyên môn xác nhận, và đạt ngưỡng ở `04-danh-gia-chat-luong.md` mục 7.1.

## 6. Chỉ số thành công

| Chỉ số | Mục tiêu MVP | Cách đo |
|---|---|---|
| Độ đúng của câu trả lời (luật sư chấm) | ≥ 85% trên bộ câu hỏi chuẩn | `eval/` + chấm thủ công |
| Tỷ lệ câu trả lời có trích dẫn hợp lệ | 100% | Kiểm tra tự động |
| Tỷ lệ trích dẫn văn bản hết hiệu lực không cảnh báo | 0% | Kiểm tra tự động |
| Tỷ lệ "bịa" điều luật | 0 trường hợp | Kiểm tra tự động + review |
| Thời gian phản hồi (p95) | < 10 giây | Giám sát |
| Số khách thử nghiệm | ≥ 3 | Theo dõi bán hàng |

_Các ngưỡng là giả định ban đầu, điều chỉnh sau khi có dữ liệu thật._

## 7. Giả định và rủi ro lớn nhất

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Dữ liệu luật sai/lỗi thời → trả lời sai | Cao | Pipeline cập nhật, kiểm tra hiệu lực, luật sư review |
| Chưa có khách hàng thật | Cao | Đi tìm khách song song với xây; demo sớm |
| Bản quyền/điều khoản nguồn dữ liệu | Trung bình | Rà soát điều khoản từng nguồn trước khi thương mại hóa |
| Chi phí LLM cao hơn doanh thu | Trung bình | Cache, mô hình nhỏ cho bước phụ, giới hạn lượt |
| Trách nhiệm pháp lý khi trả lời sai | Cao | Disclaimer, hợp đồng, chuyển luật sư khi cần |

## 8. Câu hỏi còn mở

- [x] Những lĩnh vực pháp luật đầu tiên và gợi ý chọn nhanh: đã chốt tạm ở mục 5.2, chờ xác nhận sau phỏng vấn khách.
- [x] Nhóm khách hàng đầu tiên: chốt tạm (phần mềm/đơn vị nhân sự), chờ xác nhận.
- [ ] Có luật sư cố vấn để review dữ liệu và bộ đánh giá không?
- [ ] Có yêu cầu lưu dữ liệu trong nước không?
- [ ] Mô hình giá ban đầu (theo lượt hay theo gói)?
