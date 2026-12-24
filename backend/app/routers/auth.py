"""Authentication & registration routes (cookie sessions + bcrypt + optional biometrics)."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, Field

from app.auth import (
    clear_session,
    create_session,
    enrich_user,
    get_current_user,
    hash_password,
    require_biometric_consent,
    verify_password,
    write_audit,
)
from app.db import cache_invalidate, get_app_setting, get_supabase
from app.services.face_service import (
    extract_faces_and_encodings,
    face_engine_status,
    match_face_embeddings,
    normalize_image,
)
from app.services.voice_service import (
    extract_voice_embedding,
    match_voice_embedding,
    voice_engine_status,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str
    role: Optional[str] = None


class LookupRequest(BaseModel):
    email: str
    role: Optional[str] = None


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str
    password: str = Field(min_length=6, max_length=128)
    class_id: str
    roll_no: str = Field(min_length=1, max_length=32)


@router.get("/engines")
def auth_engines():
    return {
        "face": face_engine_status(),
        "voice": voice_engine_status(),
    }


@router.get("/me")
def me(request: Request):
    user = get_current_user(request)
    return {"user": user}


@router.post("/lookup")
def lookup_account(body: LookupRequest):
    """Checks whether an account has granted-consent face/voice enrollment for login flow."""
    email = body.email.strip().lower()
    sb = get_supabase()
    res = sb.table("users").select("id, role, email").eq("email", email).limit(1).execute()
    if not res.data:
        return {
            "exists": False,
            "role": body.role,
            "has_face": False,
            "has_voice": False,
            "face_engine": face_engine_status(),
            "voice_engine": voice_engine_status(),
        }
    u = res.data[0]
    profile = enrich_user(u)
    return {
        "exists": True,
        "role": u["role"],
        "name": profile["name"],
        "has_face": profile["has_face"],
        "has_voice": profile["has_voice"],
        "face_engine": face_engine_status(),
        "voice_engine": voice_engine_status(),
    }


@router.post("/login")
def login(body: LoginRequest, request: Request, response: Response):
    email = body.email.strip().lower()
    sb = get_supabase()
    res = sb.table("users").select("*").eq("email", email).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    u = res.data[0]
    if not verify_password(body.password, u["password_hash"]):
        write_audit(
            action="login_failed",
            actor=u["id"],
            actor_role=u["role"],
            entity="user",
            entity_id=u["id"],
            detail={"method": "password", "reason": "wrong_password"},
            request=request,
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if body.role and body.role != u["role"] and not (body.role == "admin" and u["role"] == "auditor"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account belongs to role '{u['role']}', not '{body.role}'.",
        )
    create_session(u["id"], request, response)
    write_audit(
        action="login_succeeded",
        actor=u["id"],
        actor_role=u["role"],
        entity="user",
        entity_id=u["id"],
        detail={"method": "password"},
        request=request,
    )
    return {"user": enrich_user(u)}


@router.post("/login/face")
async def login_face(
    request: Request,
    response: Response,
    email: str = Form(...),
    image: UploadFile = File(...),
):
    sb = get_supabase()
    email_norm = email.strip().lower()
    u_res = sb.table("users").select("*").eq("email", email_norm).limit(1).execute()
    if not u_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    u = u_res.data[0]
    if u["role"] != "student":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Face login is currently enabled for students.")

    s_res = sb.table("students").select("id").eq("user_id", u["id"]).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found.")
    student_id = s_res.data[0]["id"]

    # Non-negotiable consent gate
    require_biometric_consent(student_id, "face")

    emb_res = sb.table("face_embeddings").select("*").eq("student_id", student_id).execute()
    candidates = emb_res.data or []
    if not candidates:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No face enrollment found for this account.")

    raw = await image.read()
    rgb, _ = normalize_image(raw)
    faces = extract_faces_and_encodings(rgb)
    if not faces:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No face detected in the camera frame.")

    bio_cfg = get_app_setting("biometrics", {"face_distance_threshold": 0.6})
    match = match_face_embeddings(
        faces[0]["embedding"],
        candidates,
        distance_threshold=float(bio_cfg.get("face_distance_threshold", 0.6)),
    )
    if not match:
        write_audit(
            action="login_failed",
            actor=u["id"],
            actor_role=u["role"],
            entity="user",
            entity_id=u["id"],
            detail={"method": "face", "reason": "threshold_not_met"},
            request=request,
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Face did not match enrolled template.")

    create_session(u["id"], request, response)
    write_audit(
        action="login_succeeded",
        actor=u["id"],
        actor_role=u["role"],
        entity="user",
        entity_id=u["id"],
        detail={"method": "face", "confidence": match["confidence"]},
        request=request,
    )
    return {"user": enrich_user(u), "confidence": match["confidence"]}


@router.post("/login/voice")
async def login_voice(
    request: Request,
    response: Response,
    email: str = Form(...),
    audio: UploadFile = File(...),
):
    sb = get_supabase()
    email_norm = email.strip().lower()
    u_res = sb.table("users").select("*").eq("email", email_norm).limit(1).execute()
    if not u_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    u = u_res.data[0]
    if u["role"] != "student":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Voice login is currently enabled for students.")

    s_res = sb.table("students").select("id").eq("user_id", u["id"]).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found.")
    student_id = s_res.data[0]["id"]

    # Non-negotiable consent gate
    require_biometric_consent(student_id, "voice")

    emb_res = sb.table("voice_embeddings").select("*").eq("student_id", student_id).execute()
    candidates = emb_res.data or []
    if not candidates:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No voice enrollment found for this account.")

    raw = await audio.read()
    query_vec = extract_voice_embedding(raw)
    bio_cfg = get_app_setting("biometrics", {"voice_cosine_threshold": 0.50})
    thresh = float(bio_cfg.get("voice_cosine_threshold", 0.50))
    match = match_voice_embedding(
        query_vec,
        candidates,
        threshold=thresh,
        return_best_score=True,
    )
    if not match or not match.get("matched"):
        best_score = match["cosine_similarity"] if match else 0.0
        write_audit(
            action="login_failed",
            actor=u["id"],
            actor_role=u["role"],
            entity="user",
            entity_id=u["id"],
            detail={"method": "voice", "reason": "threshold_not_met", "best_similarity": best_score, "threshold": thresh},
            request=request,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=(
                f"Voiceprint did not match enrolled sample "
                f"(score: {best_score * 100:.1f}%, required: {thresh * 100:.1f}%)."
            ),
        )

    create_session(u["id"], request, response)
    write_audit(
        action="login_succeeded",
        actor=u["id"],
        actor_role=u["role"],
        entity="user",
        entity_id=u["id"],
        detail={"method": "voice", "confidence": match["confidence"]},
        request=request,
    )
    return {"user": enrich_user(u), "confidence": match["confidence"]}


@router.post("/register")
def register_student(body: RegisterRequest, request: Request, response: Response):
    sb = get_supabase()
    email = body.email.strip().lower()
    existing = sb.table("users").select("id").eq("email", email).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    cls_res = sb.table("classes").select("id").eq("id", body.class_id).limit(1).execute()
    if not cls_res.data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected class section does not exist.")

    pw_hash = hash_password(body.password)
    u_res = sb.table("users").insert({"role": "student", "email": email, "password_hash": pw_hash}).execute()
    user_row = u_res.data[0]

    s_res = sb.table("students").insert(
        {
            "user_id": user_row["id"],
            "name": body.name.strip(),
            "roll_no": body.roll_no.strip().upper(),
            "class_id": body.class_id,
        }
    ).execute()
    student_row = s_res.data[0]

    # Create pending consent records (biometrics remain disabled until granted)
    sb.table("consent_records").insert(
        [
            {"student_id": student_row["id"], "biometric_type": "face", "status": "pending"},
            {"student_id": student_row["id"], "biometric_type": "voice", "status": "pending"},
        ]
    ).execute()
    cache_invalidate("table:students", "table:users", "table:consent_records", "resp:classes")

    create_session(user_row["id"], request, response)
    write_audit(
        action="student_registered",
        actor=user_row["id"],
        actor_role="student",
        entity="student",
        entity_id=student_row["id"],
        detail={"roll_no": student_row["roll_no"], "class_id": body.class_id},
        request=request,
    )
    return {"user": enrich_user(user_row)}


@router.post("/logout")
def logout(request: Request, response: Response):
    try:
        u = get_current_user(request)
        write_audit(action="logout", actor=u["id"], actor_role=u["role"], entity="user", entity_id=u["id"], request=request)
    except Exception:
        pass
    clear_session(request, response)
    return {"ok": True}
