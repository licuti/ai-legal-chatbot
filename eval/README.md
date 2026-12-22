# eval

Bộ câu hỏi chuẩn và script đánh giá chất lượng.

```
eval/
├── golden/      # câu hỏi (JSONL), mỗi câu có văn bản và Điều mong đợi
│   ├── retrieval_seed.jsonl      # 21 câu đầu tiên
│   ├── retrieval_dev.jsonl       # 27 câu, dùng khi chỉnh tìm kiếm
│   └── retrieval_holdout.jsonl   # 40 câu, chỉ để đo; không chỉnh tìm kiếm theo các câu này
│   ├── conversation.jsonl        # 40 tình huống: câu nối tiếp, đổi chủ đề, lạc đề, thiếu/đủ dữ kiện
├── results/     # kết quả các lần chạy (không đưa lên git)
├── conversation.py # đo hội thoại nhiều lượt và việc hỏi lại (gọi LLM thật)
├── retrieval.py # đo bước tìm điều luật
└── smoke.py     # kiểm tra nhanh hệ thống đang chạy
```

Chạy: `python -m eval.retrieval --keyword-only --gold eval/golden/retrieval_holdout.jsonl`. Đáp án do Claude soạn, **chưa được luật sư soát**.

Xem định dạng câu hỏi, chỉ số và ngưỡng chặn phát hành ở `docs/04-danh-gia-chat-luong.md`.
