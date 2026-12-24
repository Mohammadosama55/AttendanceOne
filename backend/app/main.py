"""AttendanceOne FastAPI server (single-URL production host on port 8000)."""

from __future__ import annotations

import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.db import fetch_all, get_app_setting
from app.routers import attendance, auth, biometrics, consent, directory, reports


def _warm_caches_bg() -> None:
    """Pre-warm Supabase read caches in a background thread so first clicks are instant."""
    try:
        fetch_all("classes", "id, grade, section", cache_ttl=120.0)
        fetch_all("staff", "id, name, title", cache_ttl=120.0)
        fetch_all("students", "id, user_id, name, roll_no, class_id", cache_ttl=120.0)
        fetch_all("students", "id, name, roll_no, class_id", cache_ttl=120.0)
        fetch_all("users", "id, email", cache_ttl=120.0)
        fetch_all("consent_records", "biometric_type, status", cache_ttl=120.0)
        fetch_all("consent_records", "student_id, biometric_type, status", cache_ttl=120.0)
        fetch_all("attendance_sessions", "id, class_id, held_on, closed_at", cache_ttl=120.0)
        fetch_all("attendance_records", "session_id, student_id, status, method, marked_at", cache_ttl=120.0)
        get_app_setting("bell_schedule", {"at_risk_threshold_pct": 85})
        get_app_setting("biometrics", {"face_distance_threshold": 0.6, "voice_cosine_threshold": 0.50})
    except Exception:
        pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    threading.Thread(target=_warm_caches_bg, daemon=True).start()
    yield


app = FastAPI(
    title="AttendanceOne API",
    description="Green Valley High School multi-modal attendance, consent & audit platform.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "app": "AttendanceOne",
        "school": "Green Valley High School",
        "supabase_configured": bool(
            settings.supabase_url
            and settings.supabase_service_role_key
            and settings.supabase_service_role_key != "your-service-role-key-here"
        ),
    }


app.include_router(auth.router)
app.include_router(directory.router)
app.include_router(consent.router)
app.include_router(biometrics.router)
app.include_router(attendance.router)
app.include_router(reports.router)

# Serve built Vite frontend (frontend/dist) as static files on port 8000 for single-URL deployment
dist_dir = settings.frontend_dist_dir
if dist_dir.exists() and (dist_dir / "index.html").exists():
    assets_dir = dist_dir / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = (dist_dir / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(dist_dir.resolve())):
            return FileResponse(str(candidate))
        return FileResponse(str(dist_dir / "index.html"))
