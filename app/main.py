import logging

from fastapi import FastAPI

from app import __version__
from app.api import ai, billing, brand, chat, dashboard, health, laws, owner, site, tenant, widget
from app.config import get_settings
from app.cors import install_widget_cors
from app.errors import install_error_handlers


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=settings.log_level)

    application = FastAPI(
        title="AI Legal Chatbot",
        version=__version__,
        description="API hỏi đáp pháp luật có trích dẫn. Thông tin tham khảo, "
        "không thay thế tư vấn của luật sư.",
    )
    install_error_handlers(application)
    install_widget_cors(application)
    application.include_router(health.router)
    application.include_router(chat.router)
    application.include_router(widget.router)
    application.include_router(tenant.router)
    application.include_router(billing.router)
    application.include_router(dashboard.router)
    application.include_router(owner.router)
    application.include_router(brand.router)
    application.include_router(laws.router)
    application.include_router(ai.router)
    application.include_router(site.router)
    return application


app = create_app()
