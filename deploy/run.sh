#!/usr/bin/env bash
# Điều khiển dịch vụ API: bash deploy/run.sh start|stop|restart|status|logs
cd "$(dirname "$0")/.."
PID=run/api.pid; LOG=run/api.log; PORT="${PORT:-8000}"
mkdir -p run
running() { [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; }
case "${1:-status}" in
  start)
    running && { echo "Đang chạy (pid $(cat $PID))."; exit 0; }
    set -a; . ./.env; set +a
    nohup .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT" >>"$LOG" 2>&1 &
    echo $! > "$PID"; sleep 2
    running && echo "Đã chạy ở cổng $PORT (pid $(cat $PID))." || { echo "Không chạy được, xem $LOG"; exit 1; } ;;
  stop)
    running && kill "$(cat "$PID")" && rm -f "$PID" && echo "Đã dừng." || echo "Không chạy." ;;
  restart) bash "$0" stop; bash "$0" start ;;
  status) running && echo "Đang chạy (pid $(cat $PID))." || echo "Không chạy." ;;
  logs) tail -n 100 -f "$LOG" ;;
  *) echo "Dùng: $0 start|stop|restart|status|logs"; exit 2 ;;
esac
