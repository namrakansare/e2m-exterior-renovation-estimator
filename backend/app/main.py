from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from vercel.headers import set_headers

from app.api.auth import require_owner
from app.api.routes.auth import router as auth_router
from app.api.routes.dashboard import router as dashboard_router
from app.api.routes.designs import router as designs_router
from app.api.routes.estimates import router as estimates_router
from app.api.routes.health import router as health_router
from app.api.routes.images import fail_interrupted_analyses
from app.api.routes.images import router as images_router
from app.api.routes.projects import router as projects_router
from app.core.config import get_settings


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    fail_interrupted_analyses()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Exterior Renovation API", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def share_headers(request: Request, call_next):
        # On Vercel the Blob token arrives in a request header, where the SDK looks for it.
        set_headers(request.headers)
        return await call_next(request)

    app.include_router(health_router, prefix="/api")
    app.include_router(auth_router, prefix="/api")
    for router in (projects_router, images_router, dashboard_router, designs_router, estimates_router):
        app.include_router(router, prefix="/api", dependencies=[Depends(require_owner)])
    return app


app = create_app()
