from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Cấu hình đọc từ biến môi trường / file .env (xem .env.example)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    app_env: str = "local"  # local | staging | production
    app_secret_key: str = "change-me"
    log_level: str = "INFO"

    database_url: str = "postgresql://postgres:postgres@localhost:5432/legal_chatbot"
    # Vai trò sở hữu bảng: cho migration và trang /admin. Trống thì /admin bị tắt.
    admin_database_url: str = ""
    redis_url: str = "redis://localhost:6379/0"

    rate_limit_per_minute: int = 60  # mỗi khóa API (sk) hoặc mỗi phiên widget
    rate_limit_tenant_per_minute: int = 600  # tổng của một tenant
    rate_limit_backend: str = "memory"  # memory (một tiến trình) | redis (nhiều tiến trình)
    # Số câu hỏi mỗi ngày (giờ Việt Nam) của một tenant theo gói, tính chung widget và API.
    plan_trial_daily_limit: int = 50
    plan_widget_daily_limit: int = 300
    plan_api_daily_limit: int = 1000
    max_input_chars: int = 4000
    widget_token_ttl_seconds: int = 1800

    # Trang công khai: khóa pk_ của tenant chạy thử (domain của trang phải được đăng ký cho tenant đó).
    public_demo_key: str = ""
    demo_visitor_daily_limit: int = 10  # số câu hỏi thử mỗi người mỗi ngày (theo địa chỉ IP)
    demo_total_daily_limit: int = 200  # tổng số câu hỏi thử mỗi ngày của mọi người, để chặn trên chi phí AI
    # Tài khoản nhận chuyển khoản, hiện trên hóa đơn; thiếu một trong ba thì không hiện.
    bank_name: str = ""
    bank_account_number: str = ""
    bank_account_name: str = ""

    # LLM: "anthropic" | "openai" (tương thích OpenAI, đặt LLM_BASE_URL) | "extractive" (không cần khóa).
    llm_provider: str = "extractive"
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_model_answer: str = "claude-sonnet-5-5"
    llm_timeout_seconds: float = 60.0
    # Gồm cả phần suy nghĩ của mô hình suy luận: đặt thấp thì câu trả lời bị cắt hoặc rỗng.
    llm_max_tokens: int = 4000
    # Chỉ gửi khi có giá trị (low/medium/high) và LLM_PROVIDER=openai; không phải mô hình nào cũng nhận.
    llm_reasoning_effort: str = ""

    # Truy xuất
    retrieval_top_k: int = 5
    retrieval_min_coverage: float = 0.6  # độ phủ từ khóa (có trọng số idf) tối thiểu của đoạn đứng đầu
    # Ngưỡng bổ sung cho tìm theo ngữ nghĩa; None = không dùng (cổng "đủ căn cứ" chỉ xét độ phủ từ khóa).
    # Giá trị phụ thuộc mô hình embedding/rerank: đo bằng `python -m eval.retrieval --calibrate`.
    retrieval_min_similarity: float | None = None
    retrieval_min_rerank_score: float | None = None
    retrieval_pool: int = 30  # số ứng viên lấy từ mỗi nguồn (từ khóa, vector) trước khi trộn
    retrieval_rrf_k: int = 60  # hằng số của Reciprocal Rank Fusion
    rerank_top_n: int = 20  # số ứng viên đầu đưa vào rerank

    # Embedding (tìm theo ngữ nghĩa). Để trống = chỉ tìm từ khóa.
    # voyage | openai (API tương thích OpenAI, đặt EMBEDDING_BASE_URL) | hash (chỉ để thử, không có ngữ nghĩa)
    embedding_provider: str = ""
    embedding_model: str = ""  # ví dụ voyage-3.5 (voyage) hoặc text-embedding-3-small (openai)
    embedding_api_key: str = ""
    embedding_base_url: str = ""  # trống = địa chỉ mặc định của nhà cung cấp
    embedding_dimension: int | None = None  # chỉ gửi nếu nhà cung cấp hỗ trợ rút gọn chiều
    embedding_timeout_seconds: float = 15.0
    # Rerank: voyage | để trống = tắt
    rerank_provider: str = ""
    rerank_model: str = ""  # ví dụ rerank-2.5
    rerank_api_key: str = ""  # trống = dùng EMBEDDING_API_KEY


@lru_cache
def get_settings() -> Settings:
    return Settings()
