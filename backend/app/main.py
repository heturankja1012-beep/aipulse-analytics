import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import ADMIN_EMAIL, ADMIN_PASSWORD, ALLOWED_ORIGINS, ENVIRONMENT, FRONTEND_DIST
from .database import Base, SessionLocal, engine
from .models import User
from .routers import admin, api_v1, auth, dashboard, datasets, predictions, reports, trainings
from .security import hash_password

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("aipulse")


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        admin_user = db.query(User).filter(User.email == ADMIN_EMAIL).first()
        if not admin_user:
            db.add(
                User(
                    email=ADMIN_EMAIL,
                    full_name="System Administrator",
                    hashed_password=hash_password(ADMIN_PASSWORD),
                    role="admin",
                )
            )
            db.commit()
            logger.info("Created default administrator account: %s", ADMIN_EMAIL)
            if ENVIRONMENT == "production" and ADMIN_PASSWORD == "Admin@12345!":
                logger.warning("The default admin password is in use. Set ADMIN_PASSWORD before production use.")
    logger.info("AIPulse Analytics API is ready.")
    yield


app = FastAPI(
    title="AIPulse Analytics API",
    description=(
        "AI-powered prediction and analytics platform. Upload data, train and compare machine learning models, "
        "generate predictions with explanations, monitor drift, and download PDF/Excel reports."
    ),
    version="1.0.0",
    lifespan=lifespan,
    contact={"name": "AIPulse Analytics"},
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "An unexpected server error occurred. Check the server log."})


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(datasets.router)
app.include_router(trainings.router)
app.include_router(predictions.router)
app.include_router(reports.router)
app.include_router(admin.router)
app.include_router(api_v1.router)


@app.get("/api/health", tags=["System"])
def health():
    try:
        from .services.ml_engine import HAS_XGBOOST
    except Exception:
        HAS_XGBOOST = False
    dist_ready = (FRONTEND_DIST / "index.html").exists()
    return {
        "status": "ok",
        "version": app.version,
        "environment": ENVIRONMENT,
        "features": {"xgboost": HAS_XGBOOST, "frontend_built": dist_ready},
    }


# Serve the built React app in production. In development, Vite runs on port 5173 and proxies /api.
if (FRONTEND_DIST / "index.html").exists():
    assets = FRONTEND_DIST / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="API route not found.")
        candidate = (FRONTEND_DIST / full_path).resolve()
        try:
            candidate.relative_to(FRONTEND_DIST)
        except ValueError:
            raise HTTPException(status_code=404, detail="Not found.") from None
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
else:

    @app.get("/", include_in_schema=False)
    def root():
        return {
            "name": "AIPulse Analytics API",
            "version": app.version,
            "docs": "/docs",
            "message": "Frontend is not built yet. Run `bun run build` in the frontend folder, then restart the API.",
        }
