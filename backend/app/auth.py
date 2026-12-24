"""Cookie session authentication, bcrypt password hashing, and audit logging."""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import bcrypt
from fastapi import HTTPException, Request, Response, status

from app.config import settings
from app.db import cache_get, cache_invalidate, cache_set, get_supabase


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=10)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def get_client_meta(request: Request) -> tuple[str, str]:
    ua = request.headers.get("user-agent", "Unknown device")
    device = _summarize_device(ua)
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
    return device, ip


def _summarize_device(ua: str) -> str:
    ua_l = ua.lower()
    browser = "Browser"
    if "edg/" in ua_l:
        browser = "Edge"
    elif "chrome/" in ua_l:
        browser = "Chrome"
    elif "firefox/" in ua_l:
        browser = "Firefox"
    elif "safari/" in ua_l:
        browser = "Safari"
    os_name = "Unknown OS"
    if "windows" in ua_l:
        os_name = "Windows"
    elif "mac os" in ua_l or "macintosh" in ua_l:
        os_name = "macOS"
    elif "android" in ua_l:
        os_name = "Android"
    elif "iphone" in ua_l or "ipad" in ua_l:
        os_name = "iOS"
    elif "linux" in ua_l:
        os_name = "Linux"
    return f"{browser} • {os_name}"


def write_audit(
    action: str,
    actor: Optional[str] = None,
    actor_role: Optional[str] = None,
    entity: Optional[str] = None,
    entity_id: Optional[str] = None,
    detail: Optional[dict[str, Any]] = None,
    request: Optional[Request] = None,
    device: Optional[str] = None,
    ip: Optional[str] = None,
) -> None:
    if request is not None and (device is None or ip is None):
        d, i = get_client_meta(request)
        device = device or d
        ip = ip or i
    try:
        get_supabase().table("audit_log").insert(
            {
                "actor": actor,
                "actor_role": actor_role,
                "action": action,
                "entity": entity,
                "entity_id": entity_id,
                "detail": detail or {},
                "device": device or "Server",
                "ip": ip or "127.0.0.1",
            }
        ).execute()
    except Exception:
        pass


def create_session(user_id: str, request: Request, response: Response) -> str:
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=settings.session_ttl_hours)
    device, ip = get_client_meta(request)
    get_supabase().table("sessions").insert(
        {
            "token": token,
            "user_id": user_id,
            "device": device,
            "ip": ip,
            "expires_at": expires_at.isoformat(),
        }
    ).execute()
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )
    return token


def clear_session(request: Request, response: Response) -> None:
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        cache_invalidate(f"sess:{token}")
        try:
            get_supabase().table("sessions").delete().eq("token", token).execute()
        except Exception:
            pass
    response.delete_cookie(key=settings.session_cookie_name, path="/")


def enrich_user(user_row: dict[str, Any]) -> dict[str, Any]:
    sb = get_supabase()
    uid = user_row["id"]
    role = user_row["role"]
    profile: dict[str, Any] = {
        "id": uid,
        "role": role,
        "email": user_row["email"],
        "name": user_row["email"].split("@")[0].replace(".", " ").title(),
        "student_id": None,
        "staff_id": None,
        "class_id": None,
        "class_label": None,
        "roll_no": None,
        "title": None,
        "has_face": False,
        "has_voice": False,
    }
    if role == "student":
        s_res = sb.table("students").select("id, name, roll_no, class_id").eq("user_id", uid).limit(1).execute()
        if s_res.data:
            s = s_res.data[0]
            profile["name"] = s["name"]
            profile["student_id"] = s["id"]
            profile["roll_no"] = s["roll_no"]
            profile["class_id"] = s["class_id"]
            if s.get("class_id"):
                c_res = sb.table("classes").select("grade, section").eq("id", s["class_id"]).limit(1).execute()
                if c_res.data:
                    c = c_res.data[0]
                    profile["class_label"] = f"{c['grade']}{c['section']}"
            # Check active biometric enrollment ONLY if consent is granted
            c_rows = sb.table("consent_records").select("biometric_type, status").eq("student_id", s["id"]).execute().data or []
            granted = {r["biometric_type"] for r in c_rows if r["status"] == "granted"}
            if "face" in granted:
                fe = sb.table("face_embeddings").select("id").eq("student_id", s["id"]).limit(1).execute().data or []
                profile["has_face"] = len(fe) > 0
            if "voice" in granted:
                ve = sb.table("voice_embeddings").select("id").eq("student_id", s["id"]).limit(1).execute().data or []
                profile["has_voice"] = len(ve) > 0
    else:
        st_res = sb.table("staff").select("id, name, title").eq("user_id", uid).limit(1).execute()
        if st_res.data:
            st = st_res.data[0]
            profile["name"] = st["name"]
            profile["staff_id"] = st["id"]
            profile["title"] = st["title"]
    return profile


def get_current_user(request: Request) -> dict[str, Any]:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated.")
    cache_key = f"sess:{token}"
    hit, cached_profile = cache_get(cache_key)
    if hit:
        return cached_profile
    sb = get_supabase()
    s_res = sb.table("sessions").select("token, user_id, expires_at").eq("token", token).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or invalid.")
    sess = s_res.data[0]
    exp = datetime.fromisoformat(sess["expires_at"].replace("Z", "+00:00"))
    if exp < datetime.now(timezone.utc):
        sb.table("sessions").delete().eq("token", token).execute()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please sign in again.")
    u_res = sb.table("users").select("id, role, email, created_at").eq("id", sess["user_id"]).limit(1).execute()
    if not u_res.data:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account not found.")
    profile = enrich_user(u_res.data[0])
    return cache_set(cache_key, profile, ttl_seconds=60.0)


def require_roles(*roles: str):
    def checker(request: Request) -> dict[str, Any]:
        user = get_current_user(request)
        if user["role"] not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"This action requires role: {', '.join(roles)}.",
            )
        return user
    return checker


def require_biometric_consent(student_id: str, biometric_type: str) -> dict[str, Any]:
    """Non-negotiable consent gate. Refuses enrollment or matching with HTTP 403."""
    sb = get_supabase()
    res = (
        sb.table("consent_records")
        .select("*")
        .eq("student_id", student_id)
        .eq("biometric_type", biometric_type)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"No {biometric_type} biometric consent record found. Grant consent on /consent before proceeding.",
        )
    rec = res.data[0]
    if rec["status"] != "granted":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"{biometric_type.capitalize()} biometric consent is currently '{rec['status']}'. "
                "Processing is blocked until a guardian grants consent on /consent."
            ),
        )
    return rec
