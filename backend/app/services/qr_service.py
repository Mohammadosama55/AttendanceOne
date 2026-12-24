"""Server-side rotating QR token generation using segno."""

from __future__ import annotations

import base64
import io
import secrets
from datetime import datetime, timedelta, timezone

from app.config import settings
from app.db import get_app_setting, get_supabase

try:
    import segno
except Exception:  # pragma: no cover
    segno = None  # type: ignore


def mint_qr_token(session_id: str, ttl_seconds: int | None = None) -> dict:
    bio_cfg = get_app_setting("biometrics", {"qr_ttl_seconds": 30})
    ttl = ttl_seconds or int(bio_cfg.get("qr_ttl_seconds", 30))
    code = secrets.token_urlsafe(18)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl)

    get_supabase().table("qr_tokens").insert(
        {
            "code": code,
            "session_id": session_id,
            "expires_at": expires_at.isoformat(),
            "redeemed_by": [],
        }
    ).execute()

    checkin_url = f"{settings.public_app_url}/checkin?token={code}"
    qr_png_b64 = ""
    if segno is not None:
        qr = segno.make(checkin_url, error="M")
        buf = io.BytesIO()
        qr.save(buf, kind="png", scale=8, border=2, dark="#1E3A2F", light="#FFFFFF")
        qr_png_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    return {
        "code": code,
        "session_id": session_id,
        "expires_at": expires_at.isoformat(),
        "ttl_seconds": ttl,
        "checkin_url": checkin_url,
        "qr_png_base64": qr_png_b64,
        "segno_available": segno is not None,
    }
