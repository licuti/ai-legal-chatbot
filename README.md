# AI Legal Chatbot — Nền tảng hỏi đáp pháp luật tích hợp (B2B/API)

Nền tảng chatbot AI cung cấp thông tin pháp luật Việt Nam, có trích dẫn nguồn, cho phép nhiều đơn vị thuê và tích hợp qua API hoặc widget nhúng.

> Tên dự án tạm thời. Trạng thái: **giai đoạn 0 – khởi tạo & lập kế hoạch**.

## Mục tiêu

- Trả lời câu hỏi pháp luật dựa trên **kho văn bản pháp luật đã nạp** (RAG), luôn kèm trích dẫn Điều/Khoản và tình trạng hiệu lực.
- Cho phép **nhiều khách hàng (tenant)** dùng chung lõi, có cấu hình và kho tài liệu riêng.
- Tích hợp qua **REST API** và **widget chat nhúng**.

## Nguyên tắc cốt lõi

1. AI **không tự học**; kiến thức đến từ kho dữ liệu được nạp và cập nhật có kiểm soát.
2. **Không có nguồn thì không trả lời chắc chắn.** Mọi nhận định pháp lý phải có trích dẫn.
3. Làm **hẹp mà sâu**: bắt đầu một lĩnh vực, một nhóm khách hàng.
4. Thiết kế **API-first** ngay từ đầu, giao diện web chỉ là một client.
5. Đây là **thông tin pháp luật tham khảo**, không thay thế tư vấn của luật sư.

## Bản đồ tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/00-tong-quan-va-pham-vi.md](docs/00-tong-quan-va-pham-vi.md) | Tầm nhìn, đối tượng, phạm vi MVP, chỉ số thành công |
| [docs/01-kien-truc.md](docs/01-kien-truc.md) | Kiến trúc hệ thống, thành phần, đa tenant, API |
| [docs/02-du-lieu-phap-luat.md](docs/02-du-lieu-phap-luat.md) | Pipeline nạp, tách, cập nhật dữ liệu luật |
| [docs/03-quy-trinh-phat-trien.md](docs/03-quy-trinh-phat-trien.md) | Quy trình làm việc, nhánh git, commit, review, Definition of Done |
| [docs/04-danh-gia-chat-luong.md](docs/04-danh-gia-chat-luong.md) | Bộ câu hỏi chuẩn, chỉ số, quy trình đánh giá |
| [docs/05-bao-mat-va-phap-ly.md](docs/05-bao-mat-va-phap-ly.md) | Bảo mật, dữ liệu cá nhân, bản quyền, disclaimer, trách nhiệm |
| [docs/06-lo-trinh.md](docs/06-lo-trinh.md) | Lộ trình theo giai đoạn, mốc, tiêu chí chuyển giai đoạn |
| [docs/07-moi-truong-va-van-hanh.md](docs/07-moi-truong-va-van-hanh.md) | Cài đặt môi trường dev, triển khai, giám sát, sự cố |
| [docs/08-rui-ro-va-viec-con-ton-dong.md](docs/08-rui-ro-va-viec-con-ton-dong.md) | Danh sách rủi ro và việc chưa quyết, theo mức ưu tiên |
| [docs/09-kich-ban-phong-van-khach-hang.md](docs/09-kich-ban-phong-van-khach-hang.md) | Kịch bản và mẫu ghi chép phỏng vấn khách tiềm năng |
| [docs/10-dan-y-thoa-thuan-co-van-phap-ly.md](docs/10-dan-y-thoa-thuan-co-van-phap-ly.md) | Dàn ý thỏa thuận với luật sư cố vấn |
| [docs/11-tai-lieu-api.md](docs/11-tai-lieu-api.md) | Tài liệu API cho đối tác: khóa, `/v1/chat`, widget, quản lý tenant |
| [docs/12-huong-dan-setup.md](docs/12-huong-dan-setup.md) | Bảng việc kiểm tra/bàn giao giữa Claude và người vận hành VPS (lệnh cần chạy, kết quả mong đợi, chỗ dán kết quả) |
| [deploy/README.md](deploy/README.md) | Cách cài đặt: Docker Compose (ưu tiên) và không dùng Docker |
| [docs/adr/](docs/adr/) | Nhật ký các quyết định kiến trúc (ADR) |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Lịch sử thay đổi dự án |

## Cấu trúc thư mục

```
ai-legal-chatbot/
├── README.md
├── .env.example
├── .gitignore
├── docs/              # Toàn bộ tài liệu dự án
│   └── adr/           # Quyết định kiến trúc
├── app/               # API + lõi RAG (backend)
├── ingest/            # Pipeline thu thập, làm sạch, tách, nạp dữ liệu luật
├── eval/              # Bộ câu hỏi chuẩn và script đánh giá
├── web/               # Mã nguồn giao diện React (trang quản trị, trang đối tác)
├── data/
│   ├── raw/           # Văn bản gốc tải về (không đưa lên git)
│   └── processed/     # Dữ liệu đã tách/làm sạch (không đưa lên git)
└── scripts/           # Script tiện ích
```

## Bắt đầu nhanh (khi đã có mã nguồn)

Xem [docs/07-moi-truong-va-van-hanh.md](docs/07-moi-truong-va-van-hanh.md). Sao chép `.env.example` thành `.env` và điền khóa API.

## Quy ước

- Ngôn ngữ tài liệu: tiếng Việt. Tên biến, hàm, commit: tiếng Anh.
- Mọi thay đổi kiến trúc quan trọng phải có một ADR trong `docs/adr/`.
- Mọi thay đổi ảnh hưởng chất lượng trả lời phải chạy lại bộ đánh giá trong `eval/`.
