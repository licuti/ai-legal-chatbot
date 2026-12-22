-- Embedding của từng đoạn luật. Mỗi (đoạn, mô hình) một vector; đổi mô hình thì nạp thêm, không ghi đè.
-- Vector lưu dạng bytea (float32 little-endian, đã chuẩn hóa độ dài 1) để không cần extension pgvector;
-- việc tính độ tương đồng làm trong tiến trình API (xem docs/adr/0008). Khi kho vượt vài chục nghìn đoạn
-- thì chuyển sang pgvector.
CREATE TABLE chunk_embeddings (
    chunk_id  bigint NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
    model     text   NOT NULL,
    dim       integer NOT NULL CHECK (dim > 0),
    embedding bytea  NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (chunk_id, model),
    CHECK (octet_length(embedding) = dim * 4)
);
CREATE INDEX chunk_embeddings_model_idx ON chunk_embeddings (model);
