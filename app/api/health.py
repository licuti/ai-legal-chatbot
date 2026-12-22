from fastapi import APIRouter, Response, status

from app import __version__, db
from app.config import get_settings

router = APIRouter(tags=["health"])


@router.get("/healthz")
def healthz() -> dict:
    """Tiến trình còn sống (không kiểm tra phụ thuộc bên ngoài)."""
    return {"status": "ok", "version": __version__, "env": get_settings().app_env}


@router.get("/readyz")
def readyz(response: Response) -> dict:
    """Sẵn sàng phục vụ: kết nối được DB và đã chạy migration."""
    database_ok = db.check_database()
    if not database_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return {"status": "ready" if database_ok else "not_ready", "database": database_ok}
