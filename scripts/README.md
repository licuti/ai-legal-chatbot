# scripts

Script tiện ích.

- `db/init.sql`: chạy tự động khi container PostgreSQL được tạo lần đầu, bật các extension `vector`, `pg_trgm`, `unaccent`. Bảng dữ liệu sẽ được tạo bằng migration, không đặt ở đây.

Lưu ý: `init.sql` chỉ chạy khi volume dữ liệu còn trống. Nếu đã tạo container trước đó mà thiếu extension, chạy `docker compose down -v` (xóa dữ liệu dev) rồi `docker compose up -d`.
