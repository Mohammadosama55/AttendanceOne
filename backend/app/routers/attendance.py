"""Attendance capture (5 mixable methods), QR redemption, group photo review, and history."""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel, Field

from app.auth import get_current_user, require_biometric_consent, require_roles, write_audit
from app.db import cache_invalidate, fetch_all, get_app_setting, get_supabase
from app.services.attendance_service import record_attendance
from app.services.face_service import (
    extract_faces_and_encodings,
    face_engine_status,
    match_face_embeddings,
    normalize_image,
)
from app.services.qr_service import mint_qr_token
from app.services.voice_service import extract_voice_embedding, match_voice_embedding, voice_engine_status

router = APIRouter(prefix="/api/attendance", tags=["attendance"])


class CreateSessionBody(BaseModel):
    class_id: str
    held_on: Optional[str] = None
    period: int = Field(default=1, ge=1, le=8)


class ManualEntry(BaseModel):
    student_id: str
    status: str = Field(pattern="^(present|late|absent|excused)$")


class ManualBatchBody(BaseModel):
    entries: list[ManualEntry]


class QrRedeemBody(BaseModel):
    code: str


class GroupPhotoCommitEntry(BaseModel):
    student_id: str
    confidence: float


class GroupPhotoCommitBody(BaseModel):
    matches: list[GroupPhotoCommitEntry]
    duplicate_student_ids: list[str] = []


def _session_payload(session_id: str) -> dict[str, Any]:
    sb = get_supabase()
    s_res = sb.table("attendance_sessions").select("*").eq("id", session_id).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attendance session not found.")
    sess = s_res.data[0]
    cls = sb.table("classes").select("*").eq("id", sess["class_id"]).limit(1).execute().data
    cls_obj = cls[0] if cls else {"grade": 0, "section": "?"}
    students = (
        sb.table("students")
        .select("id, name, roll_no, class_id")
        .eq("class_id", sess["class_id"])
        .order("roll_no")
        .execute()
        .data
        or []
    )
    records = (
        sb.table("attendance_records")
        .select("*")
        .eq("session_id", session_id)
        .execute()
        .data
        or []
    )
    rec_map = {r["student_id"]: r for r in records}
    consents = fetch_all("consent_records", "student_id, biometric_type, status", cache_ttl=20.0)
    consent_map: dict[str, dict[str, str]] = {}
    for c in consents:
        consent_map.setdefault(c["student_id"], {})[c["biometric_type"]] = c["status"]
    face_ids = {r["student_id"] for r in fetch_all("face_embeddings", "student_id", cache_ttl=15.0)}
    voice_ids = {r["student_id"] for r in fetch_all("voice_embeddings", "student_id", cache_ttl=15.0)}

    roster = []
    tally = {"present": 0, "late": 0, "absent": 0, "excused": 0, "unmarked": 0}
    for st in students:
        r = rec_map.get(st["id"])
        cmap = consent_map.get(st["id"], {})
        if r:
            tally[r["status"]] = tally.get(r["status"], 0) + 1
        else:
            tally["unmarked"] += 1
        roster.append(
            {
                **st,
                "record": r,
                "face_consent": cmap.get("face", "pending"),
                "voice_consent": cmap.get("voice", "pending"),
                "face_enrolled": st["id"] in face_ids,
                "voice_enrolled": st["id"] in voice_ids,
            }
        )

    # Latest QR feed entries (most recent first)
    qr_feed = [
        {
            "student_id": r["student_id"],
            "student_name": next((s["name"] for s in students if s["id"] == r["student_id"]), "Student"),
            "roll_no": next((s["roll_no"] for s in students if s["id"] == r["student_id"]), "—"),
            "marked_at": r["marked_at"],
            "status": r["status"],
        }
        for r in sorted(records, key=lambda x: x["marked_at"], reverse=True)
        if r["method"] == "qr"
    ]

    return {
        "session": {
            **sess,
            "class_label": f"{cls_obj['grade']}{cls_obj['section']}",
            "grade": cls_obj["grade"],
            "section": cls_obj["section"],
        },
        "tally": tally,
        "roster": roster,
        "qr_feed": qr_feed,
        "engines": {
            "face": face_engine_status(),
            "voice": voice_engine_status(),
        },
    }


@router.get("/sessions")
def list_sessions(
    class_id: Optional[str] = Query(None),
    open_only: bool = Query(False),
    user: dict = Depends(require_roles("teacher", "admin", "auditor")),
):
    sb = get_supabase()
    q = sb.table("attendance_sessions").select("*").order("opened_at", desc=True).limit(60)
    if class_id:
        q = q.eq("class_id", class_id)
    sessions = q.execute().data or []
    if open_only:
        sessions = [s for s in sessions if s.get("closed_at") is None]
    classes = {c["id"]: f"{c['grade']}{c['section']}" for c in (sb.table("classes").select("id, grade, section").execute().data or [])}
    out = [{**s, "class_label": classes.get(s["class_id"], "—")} for s in sessions]
    return {"sessions": out}


@router.post("/sessions")
def create_or_open_session(
    body: CreateSessionBody,
    request: Request,
    user: dict = Depends(require_roles("teacher", "admin")),
):
    sb = get_supabase()
    held_on = body.held_on or date.today().isoformat()
    # Reuse an existing open session for the same class/day/period if present
    existing = (
        sb.table("attendance_sessions")
        .select("*")
        .eq("class_id", body.class_id)
        .eq("held_on", held_on)
        .eq("period", body.period)
        .is_("closed_at", "null")
        .limit(1)
        .execute()
        .data
    )
    if existing:
        return _session_payload(existing[0]["id"])

    res = (
        sb.table("attendance_sessions")
        .insert(
            {
                "class_id": body.class_id,
                "held_on": held_on,
                "period": body.period,
                "teacher_id": user.get("staff_id"),
            }
        )
        .execute()
    )
    sess = res.data[0]
    cache_invalidate("table:attendance_sessions")
    write_audit(
        action="session_opened",
        actor=user["id"],
        actor_role=user["role"],
        entity="attendance_session",
        entity_id=sess["id"],
        detail={"class_id": body.class_id, "held_on": held_on, "period": body.period},
        request=request,
    )
    return _session_payload(sess["id"])


@router.get("/sessions/{session_id}")
def get_session(
    session_id: str,
    user: dict = Depends(require_roles("teacher", "admin", "auditor")),
):
    return _session_payload(session_id)


@router.post("/sessions/{session_id}/manual")
def save_manual_attendance(
    session_id: str,
    body: ManualBatchBody,
    request: Request,
    user: dict = Depends(require_roles("teacher", "admin")),
):
    for entry in body.entries:
        record_attendance(
            session_id=session_id,
            student_id=entry.student_id,
            status_value=entry.status,
            method="manual",
            actor_id=user["id"],
            actor_role=user["role"],
            allow_overwrite=True,
            request=request,
        )
    return _session_payload(session_id)


@router.post("/sessions/{session_id}/qr")
def generate_qr(
    session_id: str,
    request: Request,
    user: dict = Depends(require_roles("teacher", "admin")),
):
    sb = get_supabase()
    s_res = sb.table("attendance_sessions").select("id, closed_at").eq("id", session_id).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    if s_res.data[0].get("closed_at"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Session is already closed.")

    qr = mint_qr_token(session_id)
    write_audit(
        action="qr_minted",
        actor=user["id"],
        actor_role=user["role"],
        entity="attendance_session",
        entity_id=session_id,
        detail={"ttl_seconds": qr["ttl_seconds"]},
        request=request,
    )
    return qr


@router.post("/qr/redeem")
def redeem_qr(
    body: QrRedeemBody,
    request: Request,
    user: dict = Depends(require_roles("student")),
):
    if not user.get("student_id"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No student profile linked to this account.")

    sb = get_supabase()
    res = sb.table("qr_tokens").select("*").eq("code", body.code.strip()).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="QR code is invalid or unrecognized.")
    tok = res.data[0]
    exp = datetime.fromisoformat(tok["expires_at"].replace("Z", "+00:00"))
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This QR code has expired. Please scan the latest code on the board.")

    redeemed_by: list[str] = tok.get("redeemed_by") or []
    student_id = user["student_id"]
    if student_id in redeemed_by:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You have already redeemed this QR code.")

    sess_res = sb.table("attendance_sessions").select("id, class_id, held_on, closed_at").eq("id", tok["session_id"]).limit(1).execute()
    if not sess_res.data or sess_res.data[0].get("closed_at"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This attendance session is closed.")

    # Track redemption
    sb.table("qr_tokens").update({"redeemed_by": [*redeemed_by, student_id]}).eq("code", tok["code"]).execute()

    result = record_attendance(
        session_id=tok["session_id"],
        student_id=student_id,
        status_value="present",
        method="qr",
        actor_id=user["id"],
        actor_role="student",
        allow_overwrite=False,
        request=request,
        reason_note="Student scanned QR after already being marked in this session.",
    )
    write_audit(
        action="qr_redeemed",
        actor=user["id"],
        actor_role="student",
        entity="attendance_session",
        entity_id=tok["session_id"],
        detail={"student_id": student_id, "duplicate_suppressed": result["duplicate_suppressed"]},
        request=request,
    )
    return {
        "ok": True,
        "duplicate_suppressed": result["duplicate_suppressed"],
        "record": result["record"],
        "message": (
            "Already marked present earlier in this session — original timestamp preserved."
            if result["duplicate_suppressed"]
            else "Checked in via QR code."
        ),
    }


def _class_face_candidates(class_id: str) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    sb = get_supabase()
    students = sb.table("students").select("id, name, roll_no, class_id").eq("class_id", class_id).execute().data or []
    student_map = {s["id"]: s for s in students}
    if not student_map:
        return [], {}
    consents = (
        sb.table("consent_records")
        .select("student_id, status")
        .eq("biometric_type", "face")
        .eq("status", "granted")
        .in_("student_id", list(student_map.keys()))
        .execute()
        .data
        or []
    )
    consented_ids = [c["student_id"] for c in consents]
    if not consented_ids:
        return [], student_map
    embeddings = (
        sb.table("face_embeddings")
        .select("id, student_id, embedding")
        .in_("student_id", consented_ids)
        .execute()
        .data
        or []
    )
    return embeddings, student_map


@router.post("/sessions/{session_id}/face")
async def recognize_face_kiosk(
    session_id: str,
    request: Request,
    image: UploadFile = File(...),
    user: dict = Depends(require_roles("teacher", "admin")),
):
    sb = get_supabase()
    s_res = sb.table("attendance_sessions").select("*").eq("id", session_id).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    sess = s_res.data[0]
    candidates, student_map = _class_face_candidates(sess["class_id"])

    raw = await image.read()
    rgb, _ = normalize_image(raw)
    faces = extract_faces_and_encodings(rgb)
    if not faces:
        return {"detected": 0, "matched": [], "unknown_faces": 0, "message": "No face detected in frame."}

    bio_cfg = get_app_setting("biometrics", {"face_distance_threshold": 0.6})
    dist_thresh = float(bio_cfg.get("face_distance_threshold", 0.6))

    matched = []
    unknown = 0
    seen_ids: set[str] = set()
    for f in faces:
        m = match_face_embeddings(f["embedding"], candidates, distance_threshold=dist_thresh)
        if not m:
            unknown += 1
            continue
        sid = m["candidate"]["student_id"]
        if sid in seen_ids:
            write_audit(
                action="duplicate_suppressed",
                actor=user["id"],
                actor_role=user["role"],
                entity="attendance_session",
                entity_id=session_id,
                detail={"student_id": sid, "reason": "Two face regions matched same student in kiosk frame."},
                request=request,
            )
            continue
        seen_ids.add(sid)
        rec_out = record_attendance(
            session_id=session_id,
            student_id=sid,
            status_value="present",
            method="face",
            actor_id=user["id"],
            actor_role=user["role"],
            confidence=m["confidence"],
            allow_overwrite=False,
            request=request,
        )
        st = student_map[sid]
        matched.append(
            {
                "student_id": sid,
                "name": st["name"],
                "roll_no": st["roll_no"],
                "confidence": m["confidence"],
                "duplicate_suppressed": rec_out["duplicate_suppressed"],
                "box": f["box"],
            }
        )

    return {
        "detected": len(faces),
        "matched": matched,
        "unknown_faces": unknown,
        "session_state": _session_payload(session_id),
    }


@router.post("/sessions/{session_id}/voice")
async def recognize_voice_checkin(
    session_id: str,
    request: Request,
    audio: UploadFile = File(...),
    student_id: Optional[str] = Query(None),
    user: dict = Depends(require_roles("teacher", "admin", "student")),
):
    sb = get_supabase()
    s_res = sb.table("attendance_sessions").select("*").eq("id", session_id).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    sess = s_res.data[0]

    target_id = student_id or (user.get("student_id") if user["role"] == "student" else None)
    if target_id:
        require_biometric_consent(target_id, "voice")
        emb_rows = sb.table("voice_embeddings").select("*").eq("student_id", target_id).execute().data or []
        students = sb.table("students").select("id, name, roll_no").eq("id", target_id).execute().data or []
    else:
        students = sb.table("students").select("id, name, roll_no").eq("class_id", sess["class_id"]).execute().data or []
        sids = [s["id"] for s in students]
        consented = (
            sb.table("consent_records")
            .select("student_id")
            .eq("biometric_type", "voice")
            .eq("status", "granted")
            .in_("student_id", sids)
            .execute()
            .data
            or []
        )
        cids = [c["student_id"] for c in consented]
        emb_rows = sb.table("voice_embeddings").select("*").in_("student_id", cids).execute().data or [] if cids else []

    if not emb_rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No consented voice enrollments found for this class/student.",
        )

    raw = await audio.read()
    q_vec = extract_voice_embedding(raw)
    bio_cfg = get_app_setting("biometrics", {"voice_cosine_threshold": 0.50})
    thresh = float(bio_cfg.get("voice_cosine_threshold", 0.50))

    m = match_voice_embedding(q_vec, emb_rows, threshold=thresh, return_best_score=True)
    if not m or not m.get("matched"):
        best_score = m["cosine_similarity"] if m else 0.0
        write_audit(
            action="voice_checkin_rejected",
            actor=user["id"],
            actor_role=user["role"],
            entity="attendance_session",
            entity_id=session_id,
            detail={"best_similarity": best_score, "threshold": thresh},
            request=request,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=(
                f"Voiceprint did not meet verification threshold "
                f"(best score: {best_score * 100:.1f}%, required: {thresh * 100:.1f}%)."
            ),
        )

    sid = m["candidate"]["student_id"]
    student_map = {s["id"]: s for s in students}
    rec_out = record_attendance(
        session_id=session_id,
        student_id=sid,
        status_value="present",
        method="voice",
        actor_id=user["id"],
        actor_role=user["role"],
        confidence=m["confidence"],
        allow_overwrite=False,
        request=request,
    )
    st = student_map.get(sid, {"name": "Student", "roll_no": "—"})
    return {
        "matched": {
            "student_id": sid,
            "name": st["name"],
            "roll_no": st["roll_no"],
            "confidence": m["confidence"],
            "duplicate_suppressed": rec_out["duplicate_suppressed"],
        },
        "threshold_used": thresh,
        "session_state": _session_payload(session_id),
    }


@router.post("/sessions/{session_id}/group-photo")
async def analyze_group_photo(
    session_id: str,
    image: UploadFile = File(...),
    user: dict = Depends(require_roles("teacher", "admin")),
):
    sb = get_supabase()
    s_res = sb.table("attendance_sessions").select("*").eq("id", session_id).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    sess = s_res.data[0]
    candidates, student_map = _class_face_candidates(sess["class_id"])

    raw = await image.read()
    rgb, _ = normalize_image(raw)
    faces = extract_faces_and_encodings(rgb)

    bio_cfg = get_app_setting("biometrics", {"face_distance_threshold": 0.6})
    dist_thresh = float(bio_cfg.get("face_distance_threshold", 0.6))

    existing_recs = {
        r["student_id"]: r
        for r in (sb.table("attendance_records").select("*").eq("session_id", session_id).execute().data or [])
    }

    matches_by_student: dict[str, dict[str, Any]] = {}
    duplicate_student_ids: list[str] = []
    unknown_faces = []
    for idx, f in enumerate(faces):
        m = match_face_embeddings(f["embedding"], candidates, distance_threshold=dist_thresh)
        if not m:
            unknown_faces.append({"index": idx, "box": f["box"]})
            continue
        sid = m["candidate"]["student_id"]
        if sid in matches_by_student:
            duplicate_student_ids.append(sid)
            if m["confidence"] > matches_by_student[sid]["confidence"]:
                matches_by_student[sid]["confidence"] = m["confidence"]
            matches_by_student[sid]["duplicate_regions"] += 1
            continue
        st = student_map[sid]
        ex = existing_recs.get(sid)
        matches_by_student[sid] = {
            "student_id": sid,
            "name": st["name"],
            "roll_no": st["roll_no"],
            "confidence": m["confidence"],
            "box": f["box"],
            "duplicate_regions": 0,
            "already_marked_method": ex["method"] if ex else None,
            "already_marked_at": ex["marked_at"] if ex else None,
        }

    return {
        "total_faces_detected": len(faces),
        "consented_templates_count": len(candidates),
        "matches": list(matches_by_student.values()),
        "duplicate_student_ids": duplicate_student_ids,
        "unknown_faces": unknown_faces,
    }


@router.post("/sessions/{session_id}/group-photo/commit")
def commit_group_photo(
    session_id: str,
    body: GroupPhotoCommitBody,
    request: Request,
    user: dict = Depends(require_roles("teacher", "admin")),
):
    for dup_sid in body.duplicate_student_ids:
        write_audit(
            action="duplicate_suppressed",
            actor=user["id"],
            actor_role=user["role"],
            entity="attendance_session",
            entity_id=session_id,
            detail={
                "student_id": dup_sid,
                "reason": "Multiple face regions in group photo matched the same student.",
                "method": "group_photo",
            },
            request=request,
        )

    marked = 0
    suppressed = len(body.duplicate_student_ids)
    for m in body.matches:
        out = record_attendance(
            session_id=session_id,
            student_id=m.student_id,
            status_value="present",
            method="group_photo",
            actor_id=user["id"],
            actor_role=user["role"],
            confidence=m.confidence,
            allow_overwrite=False,
            request=request,
            reason_note="Student already marked earlier (e.g., QR) before group photo commit.",
        )
        if out["duplicate_suppressed"]:
            suppressed += 1
        else:
            marked += 1

    return {
        "marked": marked,
        "duplicate_suppressed": suppressed,
        "session_state": _session_payload(session_id),
    }


@router.post("/sessions/{session_id}/close")
def close_session(
    session_id: str,
    request: Request,
    user: dict = Depends(require_roles("teacher", "admin")),
):
    sb = get_supabase()
    s_res = sb.table("attendance_sessions").select("*").eq("id", session_id).limit(1).execute()
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    sess = s_res.data[0]
    if sess.get("closed_at"):
        return _session_payload(session_id)

    students = sb.table("students").select("id").eq("class_id", sess["class_id"]).execute().data or []
    marked_ids = {
        r["student_id"]
        for r in (sb.table("attendance_records").select("student_id").eq("session_id", session_id).execute().data or [])
    }
    auto_absent = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    absent_rows = [
        {
            "session_id": session_id,
            "student_id": st["id"],
            "status": "absent",
            "method": "manual",
            "marked_by": user["id"],
            "marked_at": now_iso,
        }
        for st in students
        if st["id"] not in marked_ids
    ]
    if absent_rows:
        sb.table("attendance_records").insert(absent_rows).execute()
        auto_absent = len(absent_rows)

    sb.table("attendance_sessions").update({"closed_at": now_iso}).eq("id", session_id).execute()
    cache_invalidate("table:attendance_sessions", "table:attendance_records")
    write_audit(
        action="session_closed",
        actor=user["id"],
        actor_role=user["role"],
        entity="attendance_session",
        entity_id=session_id,
        detail={"auto_absent_count": auto_absent, "total_students": len(students)},
        request=request,
    )
    return _session_payload(session_id)


@router.get("/history")
def attendance_history(
    class_id: Optional[str] = Query(None),
    student_id: Optional[str] = Query(None),
    method: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=2000),
    user: dict = Depends(get_current_user),
):
    sb = get_supabase()
    classes = {c["id"]: f"{c['grade']}{c['section']}" for c in fetch_all("classes", "id, grade, section", cache_ttl=30.0)}
    students = {s["id"]: s for s in fetch_all("students", "id, name, roll_no, class_id", cache_ttl=30.0)}
    sessions = {s["id"]: s for s in fetch_all("attendance_sessions", "id, class_id, held_on, period, closed_at", cache_ttl=20.0)}
    records = fetch_all("attendance_records", "*", cache_ttl=20.0)

    if user["role"] == "student":
        student_id = user.get("student_id")

    rows = []
    for r in records:
        sess = sessions.get(r["session_id"])
        st = students.get(r["student_id"])
        if not sess or not st:
            continue
        if class_id and sess["class_id"] != class_id:
            continue
        if student_id and r["student_id"] != student_id:
            continue
        if method and r["method"] != method:
            continue
        if status_filter and r["status"] != status_filter:
            continue
        if date_from and str(sess["held_on"]) < date_from:
            continue
        if date_to and str(sess["held_on"]) > date_to:
            continue
        rows.append(
            {
                **r,
                "held_on": sess["held_on"],
                "period": sess["period"],
                "class_id": sess["class_id"],
                "class_label": classes.get(sess["class_id"], "—"),
                "student_name": st["name"],
                "roll_no": st["roll_no"],
            }
        )
    rows.sort(key=lambda x: (str(x["held_on"]), x["marked_at"]), reverse=True)
    return {"records": rows[:limit], "total": len(rows)}
