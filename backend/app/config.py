import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "storage"))).resolve()
UPLOAD_DIR = STORAGE_DIR / "uploads"
MODEL_DIR = STORAGE_DIR / "models"
REPORT_DIR = STORAGE_DIR / "reports"
for folder in (STORAGE_DIR, UPLOAD_DIR, MODEL_DIR, REPORT_DIR):
    folder.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(STORAGE_DIR / 'app.db').as_posix()}")
SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-this-in-production-please-32chars")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "720"))
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "15"))
MAX_DATASET_ROWS = int(os.getenv("MAX_DATASET_ROWS", "50000"))
MAX_BATCH_ROWS = int(os.getenv("MAX_BATCH_ROWS", "2000"))
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", str(BASE_DIR.parent / "frontend" / "dist"))).resolve()
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@aipulse.ai").lower()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "Admin@12345!")
ENVIRONMENT = os.getenv("ENVIRONMENT", "development")
