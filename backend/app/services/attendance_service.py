"""Shared attendance recording with DB-backed dedup & audit logging."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import Request

from app.auth import write_audit
from app.db import cache_invalidate, get_supabase


def record_attendance(
    session_id: str,
    student_id: str,
    status_value: str,
    method: str,
    actor_id: Optional[str],
    actor_role: Optional[str],
    confidence: Optional[float] = None,
    allow_overwrite: bool = False,
    request: Optional[Request] = None,
    reason_note: Optional[str] = None,
) -> dict[str, Any]:
    """Write one attendance_records row per (session_id, student_id).

    - For automated captures (qr, face, voice, group_photo), allow_overwrite=False:
      existing record keeps its earliest timestamp and method, and we emit
      audit_log action='duplicate_suppressed'.
    - For manual teacher overrides, allow_overwrite=True updates the row and audits it.
    """
    sb = get_supabase()
    existing_res = (
        sb.table("attendance_records")
        .select("*")
        .eq("session_id", session_id)
        .eq("student_id", student_id)
        .limit(1)
        .execute()
    )
    existing = existing_res.data[0] if existing_res.data else None

    if existing and not allow_overwrite:
        write_audit(
            action="duplicate_suppressed",
            actor=actor_id,
            actor_role=actor_role,
            entity="attendance_session",
            entity_id=session_id,
            detail={
                "student_id": student_id,
                "kept_method": existing["method"],
                "kept_status": existing["status"],
                "kept_at": existing["marked_at"],
                "ignored_method": method,
                "ignored_status": status_value,
                "ignored_confidence": confidence,
                "reason": reason_note
                or f"Student already marked via {existing['method']}; ignored duplicate {method} scan.",
            },
            request=request,
        )
        return {
            "duplicate_suppressed": True,
            "record": existing,
        }

    now_iso = datetime.now(timezone.utc).isoformat()
    if existing and allow_overwrite:
        res = (
            sb.table("attendance_records")
            .update(
                {
                    "status": status_value,
                    "method": method,
                    "confidence": confidence,
                    "marked_by": actor_id,
                    "marked_at": now_iso,
                }
            )
            .eq("id", existing["id"])
            .execute()
        )
        updated = res.data[0] if res.data else existing
        cache_invalidate("table:attendance_records")
        write_audit(
            action="attendance_updated",
            actor=actor_id,
            actor_role=actor_role,
            entity="attendance_record",
            entity_id=updated.get("id"),
            detail={
                "session_id": session_id,
                "student_id": student_id,
                "previous_status": existing["status"],
                "previous_method": existing["method"],
                "status": status_value,
                "method": method,
            },
            request=request,
        )
        return {"duplicate_suppressed": False, "record": updated}

    payload = {
        "session_id": session_id,
        "student_id": student_id,
        "status": status_value,
        "method": method,
        "confidence": confidence,
        "marked_by": actor_id,
        "marked_at": now_iso,
    }
    res = sb.table("attendance_records").insert(payload).execute()
    created = res.data[0] if res.data else payload
    cache_invalidate("table:attendance_records")
    write_audit(
        action="attendance_marked",
        actor=actor_id,
        actor_role=actor_role,
        entity="attendance_record",
        entity_id=created.get("id"),
        detail={
            "session_id": session_id,
            "student_id": student_id,
            "status": status_value,
            "method": method,
            "confidence": confidence,
        },
        request=request,
    )
    return {"duplicate_suppressed": False, "record": created}
