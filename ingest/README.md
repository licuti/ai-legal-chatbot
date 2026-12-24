# ingest

Pipeline thu thập → làm sạch → tách Điều/Khoản → gắn metadata → embedding → lưu.

## Đã có

| Thành phần | Mô tả |
|---|---|
| `loaders.py` | Đọc `.txt`, `.md`, `.html`, `.docx`, `.pdf` thành văn bản thuần (PDF scan cần OCR trước, loader sẽ báo lỗi rõ ràng) |
| `splitter.py` | Chuẩn hóa Unicode (NFC), bỏ số trang, nối dòng bị ngắt, tách theo Phần / Chương / Mục / Điều / Khoản; Điều quá dài được tách theo Khoản và luôn mang tiêu đề Điều + đường dẫn cấu trúc; kiểm tra số Điều (thiếu, trùng, sai thứ tự) |
| `__main__.py` | Dòng lệnh để thử với một file |
| `tests/` | Test với văn bản mẫu **hư cấu** (`tests/fixtures/sample_law.txt`), không phải luật thật |

## Chạy thử

```
pip install -r requirements-ingest.txt
python -m ingest data\raw\ten-van-ban.docx --out data\processed\ten-van-ban.jsonl
```

In ra số Điều, số đoạn và cảnh báo (ví dụ "Thiếu số Điều: 7"). Mã thoát khác 0 nếu có cảnh báo. Kết quả `.jsonl` có mỗi dòng một đoạn: đường dẫn cấu trúc, số Điều, tiêu đề, số Khoản, nội dung, `citation`.

## Quy tắc nhận dạng

- `Điều N.` hoặc `Điều N:` ở **đầu dòng** (bắt buộc có dấu chấm/hai chấm sau số, để không nhầm với câu dẫn chiếu "Điều 6 của Luật này" bị ngắt xuống đầu dòng). Hỗ trợ hậu tố chữ như `Điều 3a`.
- `Chương I`, `Mục 1`, `Phần thứ nhất`; tiêu đề chương có thể nằm cùng dòng hoặc dòng kế tiếp (chữ in hoa).
- Khoản `1.`, điểm `a)` ở đầu dòng.

## Giới hạn đã biết (cần xử lý khi có văn bản thật)

- Chưa đọc metadata (số hiệu, ngày ban hành, hiệu lực): phần này nhập tay hoặc lấy từ trang nguồn, sẽ làm ở bước tiếp theo.
- Chưa xử lý bảng, phụ lục, công thức, văn bản có đánh số Điều theo kiểu khác.
- Chưa xử lý văn bản sửa đổi, bổ sung dạng "sửa đổi, bổ sung Điều X như sau" (cần xử lý riêng, xem `docs/02` mục 3).
- Định dạng PDF trích văn bản có thể làm lệch dòng; luôn xem cảnh báo và đối chiếu mẫu 5% với bản gốc (`docs/02` mục 2.6).
- Chưa có embedding và lưu vào DB.

Xem thiết kế ở `docs/02-du-lieu-phap-luat.md`.

## Tải từ nguồn chính thức

```
python -m ingest.official ingest/catalog/thu-nghiem.json
```

Tải các văn bản trong danh mục từ Công báo điện tử (file Word .docx hoặc .doc, kể cả bản đăng qua nhiều số) và vbpl.vn, tách theo Điều, rồi in chỗ cần xem. File gốc ở `data/raw/official`, các đoạn và `bao-cao.json` ở `data/processed/official`. Lệnh này không ghi vào cơ sở dữ liệu.

- Luật đã bị sửa đổi thì dùng **văn bản hợp nhất** do Văn phòng Quốc hội xác thực. Ngày hiệu lực lấy theo lần sửa gần nhất ghi ở phần mở đầu; chú thích và phần xác thực ở cuối bị cắt khỏi nội dung.
- Phụ lục được để riêng ở `<tên>.phu-luc.txt`, chưa tách thành đoạn. Các Điều nguồn ghi "(được bãi bỏ)" được liệt kê riêng.
- Ngày hiệu lực của văn bản không phải hợp nhất lấy trong chính văn bản; khác với trang nguồn thì báo.
- Số thứ tự do Word tự đánh ("Điều 5.", "1.", "a)") không nằm trong chữ của file; bộ đọc tính lại cho cả .docx và .doc.
- Thiếu cả loạt Điều vì nguồn bỏ nguyên Chương, Mục thì cảnh báo ghi kèm dòng "(được bãi bỏ)" của nguồn.
- Lỗi mạng hoặc bị nguồn từ chối thì báo lỗi văn bản đó, không thử cách khác.

### Danh mục toàn bộ luật

`ingest/catalog/luat.json` gồm Hiến pháp, các bộ luật và luật của Quốc hội, chọn theo ngày 2026-12-25:

```
python -m ingest.official ingest/catalog/luat.json --raw data/raw/laws --out data/processed/laws
```

- `status`: `dang_ap_dung` hoặc `sap_hieu_luc`. Luật mới và bản hợp nhất đã gộp phần chưa có hiệu lực nằm riêng, có `effective_from`.
- `replaced_from`, `replaced_by`: ngày luật này bị luật khác thay thế. `upcoming_amendments`: luật sửa đổi sẽ có hiệu lực sau.
- `note`: chỗ chưa chắc chắn, luôn được báo "cần xem".
- `luat-loai.json`: luật đã bị thay thế, kèm lý do. Luật chỉ sửa đổi luật khác không có mục riêng.

Đến ngày một luật mới có hiệu lực thì phải chọn lại bản và chạy lại; danh mục không tự đổi.

## Nạp vào kho luật

Cách thường dùng: trang `/admin`, mục Văn bản luật (tải lên, rà soát, duyệt; xem `docs/adr/0012-tai-len-va-ra-soat-van-ban.md`). Các lệnh dưới đây dùng khi cần nạp nhiều phiên bản hoặc làm trên máy chủ.

Sau khi tách (`python -m ingest FILE --out X.jsonl`), nạp vào PostgreSQL:

```
python -m ingest.load X.jsonl --doc-number 45/2019/QH14 --title "Bộ luật Lao động 2019" \
    --effective-from 2021-01-01 --fields lao_dong [--source-quality ocr_unverified]
```

Bộ nạp từ chối văn bản có Điều thiếu/trùng/sai thứ tự (trừ khi `--force`), và chạy lại thì thay thế toàn bộ đoạn của văn bản đó. Nguồn OCR chưa đối chiếu nên gắn `--source-quality ocr_unverified`.

## Luật đã bị sửa đổi

Ghi từng chỗ sửa vào `ingest/amendments/<số hiệu>.json` (nội dung cũ, nội dung mới, ngày hiệu lực, căn cứ), rồi nạp mọi phiên bản một lần:

```
python -m ingest.consolidate data/processed/bo-luat-lao-dong-45-2019-qh14.chunks.jsonl \
    --amendments ingest/amendments/45-2019-qh14.json --fields lao_dong
```

Lệnh dừng nếu nội dung cũ không khớp đúng một chỗ. Chạy lại được. Lý do và cách đối chiếu: `docs/adr/0009-phien-ban-theo-thoi-gian.md`.

## Tạo embedding

Sau khi nạp luật, tạo embedding (cần `EMBEDDING_*` trong `.env`; xem `docs/adr/0008-tim-kiem-lai.md`):

```
python -m ingest.embed            # chỉ các đoạn còn thiếu (chạy lại được, tiếp tục nếu bị ngắt)
python -m ingest.embed --rebuild  # làm lại tất cả cho mô hình đang cấu hình
```
