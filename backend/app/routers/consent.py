"""Consent management routes (non-negotiable biometric gate + 24h deletion queue)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.auth import get_current_user, require_roles, write_audit
from app.db import cache_invalidate, fetch_all, get_supabase

router = APIRouter(prefix="/api/consent", tags=["consent"])


class ConsentGrantBody(BaseModel):
    student_id: str
    biometric_type: str = Field(pattern="^(face|voice)$")
    guardian_name: str = Field(min_length=2, max_length=120)


class ConsentActionBody(BaseModel):
    student_id: str
    biometric_type: str = Field(pattern="^(face|voice)$")
    guardian_name: Optional[str] = None


@router.get("")
def list_consent(
    class_id: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    user: dict = Depends(get_current_user),
):
    sb = get_supabase()
    students = fetch_all("students", "id, name, roll_no, class_id", cache_ttl=30.0)
    if user["role"] == "student":
        students = [s for s in students if s["id"] == user.get("student_id")]
    if class_id:
        students = [s for s in students if s.get("class_id") == class_id]
    if search:
        q = search.strip().lower()
        students = [s for s in students if q in s["name"].lower() or q in s["roll_no"].lower()]

    classes = {c["id"]: f"{c['grade']}{c['section']}" for c in fetch_all("classes", "id, grade, section", cache_ttl=30.0)}
    student_map = {s["id"]: s for s in students}
    records = fetch_all("consent_records", "*", cache_ttl=20.0)
    face_ids = {r["student_id"] for r in fetch_all("face_embeddings", "student_id", cache_ttl=15.0)}
    voice_ids = {r["student_id"] for r in fetch_all("voice_embeddings", "student_id", cache_ttl=15.0)}

    summary = {"granted": 0, "pending": 0, "declined": 0, "withdrawn": 0}
    rows = []
    for r in records:
        st = student_map.get(r["student_id"])
        if not st:
            continue
        summary[r["status"]] = summary.get(r["status"], 0) + 1
        if status_filter and r["status"] != status_filter:
            continue
        rows.append(
            {
                **r,
                "student_name": st["name"],
                "roll_no": st["roll_no"],
                "class_id": st.get("class_id"),
                "class_label": classes.get(st.get("class_id"), "—"),
                "has_embedding": (r["student_id"] in face_ids) if r["biometric_type"] == "face" else (r["student_id"] in voice_ids),
            }
        )
    rows.sort(key=lambda x: (x["roll_no"], x["biometric_type"]))
    return {"records": rows, "summary": summary}


def _assert_can_manage(user: dict, student_id: str) -> None:
    if user["role"] == "student" and user.get("student_id") != student_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students can only manage their own consent.")
    if user["role"] not in ("student", "teacher", "admin", "auditor"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized.")


@router.post("/grant")
def grant_consent(body: ConsentGrantBody, request: Request, user: dict = Depends(get_current_user)):
    _assert_can_manage(user, body.student_id)
    guardian = body.guardian_name.strip()
    if len(guardian) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Guardian name is required for minors.")

    sb = get_supabase()
    now_iso = datetime.now(timezone.utc).isoformat()
    res = (
        sb.table("consent_records")
        .upsert(
            {
                "student_id": body.student_id,
                "biometric_type": body.biometric_type,
                "status": "granted",
                "guardian_name": guardian,
                "granted_at": now_iso,
                "withdrawn_at": None,
                "deletion_scheduled_at": None,
            },
            on_conflict="student_id,biometric_type",
        )
        .execute()
    )
    rec = res.data[0]
    cache_invalidate("table:consent_records", "sess:")
    write_audit(
        action="consent_granted",
        actor=user["id"],
        actor_role=user["role"],
        entity="consent_record",
        entity_id=rec["id"],
        detail={
            "student_id": body.student_id,
            "biometric_type": body.biometric_type,
            "guardian_name": guardian,
        },
        request=request,
    )
    return {"record": rec}


@router.post("/decline")
def decline_consent(body: ConsentActionBody, request: Request, user: dict = Depends(get_current_user)):
    _assert_can_manage(user, body.student_id)
    sb = get_supabase()
    res = (
        sb.table("consent_records")
        .upsert(
            {
                "student_id": body.student_id,
                "biometric_type": body.biometric_type,
                "status": "declined",
                "guardian_name": body.guardian_name,
            },
            on_conflict="student_id,biometric_type",
        )
        .execute()
    )
    rec = res.data[0]
    cache_invalidate("table:consent_records", "sess:")
    write_audit(
        action="consent_declined",
        actor=user["id"],
        actor_role=user["role"],
        entity="consent_record",
        entity_id=rec["id"],
        detail={"student_id": body.student_id, "biometric_type": body.biometric_type},
        request=request,
    )
    return {"record": rec}


@router.post("/withdraw")
def withdraw_consent(body: ConsentActionBody, request: Request, user: dict = Depends(get_current_user)):
    _assert_can_manage(user, body.student_id)
    sb = get_supabase()
    now = datetime.now(timezone.utc)
    deletion_due = now + timedelta(hours=24)

    res = (
        sb.table("consent_records")
        .upsert(
            {
                "student_id": body.student_id,
                "biometric_type": body.biometric_type,
                "status": "withdrawn",
                "withdrawn_at": now.isoformat(),
                "deletion_scheduled_at": deletion_due.isoformat(),
            },
            on_conflict="student_id,biometric_type",
        )
        .execute()
    )
    rec = res.data[0]

    # Immediately delete active embeddings for immediate safety + audit both events
    table = "face_embeddings" if body.biometric_type == "face" else "voice_embeddings"
    del_res = sb.table(table).delete().eq("student_id", body.student_id).execute()
    deleted_count = len(del_res.data or [])
    cache_invalidate("table:consent_records", f"table:{table}", "sess:")

    write_audit(
        action="consent_withdrawn",
        actor=user["id"],
        actor_role=user["role"],
        entity="consent_record",
        entity_id=rec["id"],
        detail={
            "student_id": body.student_id,
            "biometric_type": body.biometric_type,
            "biometric_disabled_immediately": True,
            "deletion_scheduled_at": deletion_due.isoformat(),
        },
        request=request,
    )
    write_audit(
        action="embedding_deletion_queued",
        actor=user["id"],
        actor_role=user["role"],
        entity=table,
        entity_id=body.student_id,
        detail={
            "student_id": body.student_id,
            "biometric_type": body.biometric_type,
            "purged_immediately": deleted_count,
            "sla_hours": 24,
        },
        request=request,
    )
    return {"record": rec, "purged_immediately": deleted_count, "deletion_scheduled_at": deletion_due.isoformat()}


@router.post("/purge-due")
def purge_due_deletions(request: Request, user: dict = Depends(require_roles("admin", "auditor"))):
    sb = get_supabase()
    now_iso = datetime.now(timezone.utc).isoformat()
    due = (
        sb.table("consent_records")
        .select("*")
        .eq("status", "withdrawn")
        .lte("deletion_scheduled_at", now_iso)
        .execute()
        .data
        or []
    )
    purged = 0
    for rec in due:
        tbl = "face_embeddings" if rec["biometric_type"] == "face" else "voice_embeddings"
        d = sb.table(tbl).delete().eq("student_id", rec["student_id"]).execute()
        count = len(d.data or [])
        if count:
            purged += count
            write_audit(
                action="embedding_deleted",
                actor=user["id"],
                actor_role=user["role"],
                entity=tbl,
                entity_id=rec["student_id"],
                detail={"biometric_type": rec["biometric_type"], "deleted_count": count},
                request=request,
            )
    return {"checked": len(due), "purged": purged}
