"""Environment configuration loader (never hardcodes or prints secrets)."""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT_DIR / ".env"


def _load_dotenv_file(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


_load_dotenv_file(ENV_FILE)


class Settings:
    @property
    def supabase_url(self) -> str:
        return os.environ.get("SUPABASE_URL", "").strip()

    @property
    def supabase_service_role_key(self) -> str:
        return os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    @property
    def session_cookie_name(self) -> str:
        return "attendanceone_session"

    @property
    def session_ttl_hours(self) -> int:
        return int(os.environ.get("SESSION_TTL_HOURS", "24"))

    @property
    def session_cookie_secure(self) -> bool:
        return os.environ.get("SESSION_COOKIE_SECURE", "false").lower() == "true"

    @property
    def public_app_url(self) -> str:
        return os.environ.get("PUBLIC_APP_URL", "http://localhost:5173").rstrip("/")

    @property
    def frontend_dist_dir(self) -> Path:
        return ROOT_DIR / "frontend" / "dist"


settings = Settings()
