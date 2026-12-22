"""Builds the app: request checks, error shapes, the background sync and the static front end."""

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from lifelog.api.routes import open_router, router
from lifelog.config import get_settings
from lifelog.db.session import migrate, unit_of_work
from lifelog.errors import LifelogError
from lifelog.services import sync

log = logging.getLogger("lifelog")
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
}


def sync_once() -> None:
    with unit_of_work() as db:
        if sync.paused(db):
            return
    try:
        workouts = sync.fitlog_source().workouts()
        with unit_of_work() as db:
            added = sync.apply_workouts(db, workouts)
        if added:
            log.info("Fitlog sync added %s entries", added)
    except LifelogError as error:
        log.warning("Fitlog sync failed: %s", error)
        with unit_of_work() as db:
            sync.record_failure(db, error)


async def _keep_syncing(minutes: int) -> None:
    while True:
        try:
            await asyncio.to_thread(sync_once)
        except Exception:
            log.exception("Fitlog sync crashed; trying again later")
        await asyncio.sleep(minutes * 60)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    migrate()
    task = asyncio.create_task(_keep_syncing(settings.sync_minutes)) if settings.fitlog_socket else None
    yield
    if task:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Lifelog", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    hosts = {h.strip() for h in settings.hosts.split(",") if h.strip()}
    origins = {f"{scheme}://{host}" for host in hosts for scheme in ("http", "https")}

    @app.middleware("http")
    async def guard(request: Request, call_next):
        """Answer only this app's own pages. Stops other sites from reaching a private address."""
        allowed = request.headers.get("host") in hosts
        origin = request.headers.get("origin")
        if origin is not None and origin not in origins:
            allowed = False
        if request.method not in ("GET", "HEAD") and request.headers.get("x-lifelog") != "1":
            allowed = False
        response = await call_next(request) if allowed else JSONResponse({"error": "Not allowed."}, 403)
        response.headers.update(HEADERS)
        immutable = request.url.path.startswith("/_next/static/")
        response.headers["Cache-Control"] = (
            "private, max-age=31536000, immutable" if immutable else "private, no-store"
        )
        return response

    @app.exception_handler(LifelogError)
    async def expected(_request: Request, error: LifelogError):
        return JSONResponse({"error": str(error)}, error.status)

    @app.exception_handler(RequestValidationError)
    async def invalid(_request: Request, error: RequestValidationError):
        first = error.errors()[0]
        where = ".".join(str(p) for p in first["loc"] if p != "body")
        return JSONResponse({"error": f"Check {where or 'the form'}: {first['msg']}"}, 422)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(open_router)
    app.include_router(router)
    if settings.web_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.web_dir, html=True))
    return app
