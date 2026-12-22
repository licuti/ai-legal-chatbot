"""CORS cho các đường dẫn widget (/v1/widget/*).

Các endpoint này không dùng cookie; quyền truy cập do khóa/token trong header Authorization và việc
kiểm tra Origin ở phía máy chủ quyết định. Vì vậy phản hồi tiền kiểm (OPTIONS) và phản hồi thật đều
phản chiếu Origin của trình duyệt, còn việc cho phép hay không do endpoint tự kiểm tra.
"""

from __future__ import annotations

from fastapi import FastAPI, Request, Response

PREFIX = "/v1/widget/"
_ALLOW_HEADERS = "authorization, content-type"
_EXPOSE = "retry-after"


def _apply(response: Response, origin: str) -> None:
    response.headers["Access-Control-Allow-Origin"] = origin
    response.headers["Access-Control-Expose-Headers"] = _EXPOSE
    response.headers["Vary"] = "Origin"


def install_widget_cors(app: FastAPI) -> None:
    @app.middleware("http")
    async def widget_cors(request: Request, call_next):
        if not request.url.path.startswith(PREFIX):
            return await call_next(request)
        origin = request.headers.get("origin")
        if request.method == "OPTIONS":
            response = Response(status_code=204)
            response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = _ALLOW_HEADERS
            response.headers["Access-Control-Max-Age"] = "600"
        else:
            response = await call_next(request)
        if origin:
            _apply(response, origin)
        return response
