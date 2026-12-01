from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError

from app.api.docs import router as docs_router
from app.api.routes.analytics import router as analytics_router
from app.api.routes.exports import router as exports_router
from app.api.routes.foods import router as foods_router
from app.api.routes.imports import router as imports_router
from app.api.routes.recipes import router as recipes_router
from app.api.routes.templates import router as templates_router
from app.api.routes.trips import router as trips_router
from app.core.config import settings
from app.db.session import engine

app = FastAPI(title=settings.app_name, docs_url=None, openapi_url='/api/openapi.json', redoc_url=None)
app.include_router(docs_router)
app.include_router(foods_router, prefix="/api")
app.include_router(exports_router, prefix="/api")
app.include_router(imports_router, prefix="/api")
app.include_router(recipes_router, prefix="/api")
app.include_router(templates_router, prefix="/api")
app.include_router(trips_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException):
    detail = exc.detail if isinstance(exc.detail, dict) else {"message": exc.detail}
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"error": {
        "message": "Check the highlighted values.",
        "fields": [{"path": ".".join(map(str, e["loc"])), "message": e["msg"]} for e in exc.errors()],
    }})


@app.exception_handler(IntegrityError)
async def integrity_error(_: Request, exc: IntegrityError):
    return JSONResponse(status_code=409, content={"error": {
        "message": "This change violates a data constraint; reload and check referenced records."
    }})


@app.get("/api/health")
def health() -> dict[str, str]:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except OperationalError as exc:
        raise HTTPException(503, "Database unavailable. Check PostgreSQL and migrations.") from exc
    return {"status": "ok"}
