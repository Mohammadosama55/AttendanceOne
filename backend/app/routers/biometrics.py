"""Biometric enrollment routes (strict consent gate, private evidence storage)."""

from __future__ import annotations

import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status

from app.auth import get_current_user, require_biometric_consent, write_audit
from app.db import cache_invalidate, get_supabase, upload_evidence_bytes
from app.services.face_service import (
    average_encodings,
    extract_faces_and_encodings,
    face_engine_status,
    format_pgvector,
    normalize_image,
)
from app.services.voice_service import extract_voice_embedding, voice_engine_status

router = APIRouter(prefix="/api/biometrics", tags=["biometrics"])


@router.get("/status")
def biometrics_status(user: dict = Depends(get_current_user)):
    return {
        "face": face_engine_status(),
        "voice": voice_engine_status(),
    }


@router.post("/face/enroll")
async def enroll_face(
    request: Request,
    student_id: Optional[str] = Form(None),
    images: List[UploadFile] = File(...),
    user: dict = Depends(get_current_user),
):
    target_id = student_id or user.get("student_id")
    if not target_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="student_id is required.")
    if user["role"] == "student" and target_id != user.get("student_id"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students can only enroll their own face.")

    # Non-negotiable consent gate
    consent = require_biometric_consent(target_id, "face")

    if len(images) < 1 or len(images) > 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide 1 to 5 face captures (3 angles recommended).",
        )

    encodings = []
    first_thumb: Optional[bytes] = None
    for idx, f in enumerate(images):
        raw = await f.read()
        rgb, thumb = normalize_image(raw)
        if first_thumb is None:
            first_thumb = thumb
        faces = extract_faces_and_encodings(rgb)
        if not faces:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"No face detected in capture #{idx + 1}. Ensure good lighting and try again.",
            )
        encodings.append(faces[0]["embedding"])

    avg_vec = average_encodings(encodings)
    evidence_path = None
    if first_thumb:
        obj_path = f"face/{target_id}/{uuid.uuid4().hex}.jpg"
        evidence_path = upload_evidence_bytes(obj_path, first_thumb, "image/jpeg")

    sb = get_supabase()
    # Replace previous template for this student cleanly
    sb.table("face_embeddings").delete().eq("student_id", target_id).execute()
    res = (
        sb.table("face_embeddings")
        .insert(
            {
                "student_id": target_id,
                "consent_id": consent["id"],
                "embedding": format_pgvector(avg_vec),
                "evidence_path": evidence_path,
            }
        )
        .execute()
    )
    row = res.data[0]
    cache_invalidate("table:face_embeddings", "sess:")
    write_audit(
        action="face_enrolled",
        actor=user["id"],
        actor_role=user["role"],
        entity="face_embedding",
        entity_id=row["id"],
        detail={
            "student_id": target_id,
            "captures_averaged": len(encodings),
            "private_evidence_stored": bool(evidence_path),
        },
        request=request,
    )
    return {
        "ok": True,
        "embedding_id": row["id"],
        "captures_averaged": len(encodings),
        "evidence_stored": bool(evidence_path),
    }


@router.post("/voice/enroll")
async def enroll_voice(
    request: Request,
    student_id: Optional[str] = Form(None),
    audio: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    target_id = student_id or user.get("student_id")
    if not target_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="student_id is required.")
    if user["role"] == "student" and target_id != user.get("student_id"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students can only enroll their own voice.")

    # Non-negotiable consent gate
    consent = require_biometric_consent(target_id, "voice")

    raw = await audio.read()
    embedding = extract_voice_embedding(raw)

    obj_path = f"voice/{target_id}/{uuid.uuid4().hex}.wav"
    evidence_path = upload_evidence_bytes(obj_path, raw, "audio/wav")

    sb = get_supabase()
    sb.table("voice_embeddings").delete().eq("student_id", target_id).execute()
    res = (
        sb.table("voice_embeddings")
        .insert(
            {
                "student_id": target_id,
                "consent_id": consent["id"],
                "embedding": embedding,
                "evidence_path": evidence_path,
            }
        )
        .execute()
    )
    row = res.data[0]
    cache_invalidate("table:voice_embeddings", "sess:")
    write_audit(
        action="voice_enrolled",
        actor=user["id"],
        actor_role=user["role"],
        entity="voice_embedding",
        entity_id=row["id"],
        detail={
            "student_id": target_id,
            "dimensions": len(embedding),
            "private_evidence_stored": bool(evidence_path),
        },
        request=request,
    )
    return {
        "ok": True,
        "embedding_id": row["id"],
        "dimensions": len(embedding),
        "evidence_stored": bool(evidence_path),
    }
