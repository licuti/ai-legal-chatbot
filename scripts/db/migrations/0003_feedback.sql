-- Đánh giá câu trả lời của người dùng cuối. Gắn vào dòng nhật ký có sẵn; KHÔNG lưu nội dung câu hỏi/trả lời.
ALTER TABLE request_log
    ADD COLUMN feedback        smallint CHECK (feedback IN (-1, 1)),
    ADD COLUMN feedback_reason text CHECK (feedback_reason IN ('incorrect', 'incomplete', 'unclear', 'other'));
