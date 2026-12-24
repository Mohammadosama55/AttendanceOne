"""Directory, dashboard, and settings routes."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel

from app.auth import get_current_user, require_roles, write_audit
from app.db import cache_invalidate, cached_call, fetch_all, get_app_setting, get_supabase
from app.services.face_service import face_engine_status
from app.services.voice_service import voice_engine_status

router = APIRouter(prefix="/api", tags=["directory"])


@router.get("/classes")
def list_classes():
    """Publicly readable class list so /register can pick a class section."""
    def _load():
        sb = get_supabase()
        classes = sb.table("classes").select("*").order("grade").order("section").execute().data or []
        staff = {s["id"]: s for s in fetch_all("staff", "id, name, title", cache_ttl=30.0)}
        students = fetch_all("students", "id, class_id", cache_ttl=30.0)
        counts: dict[str, int] = {}
        for st in students:
            cid = st.get("class_id")
            if cid:
                counts[cid] = counts.get(cid, 0) + 1
        out = []
        for c in classes:
            t = staff.get(c.get("homeroom_teacher_id"))
            out.append(
                {
                    **c,
                    "label": f"{c['grade']}{c['section']}",
                    "student_count": counts.get(c["id"], 0),
                    "homeroom_teacher_name": t["name"] if t else None,
                    "homeroom_teacher_title": t["title"] if t else None,
                }
            )
        return {"classes": out}

    return cached_call("resp:classes", 30.0, _load)


@router.get("/students")
def list_students(
    class_id: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    user: dict = Depends(get_current_user),
):
    sb = get_supabase()
    filters = [("eq", "class_id", class_id)] if class_id else None
    students = fetch_all("students", "id, user_id, name, roll_no, class_id", filters=filters)
    if user["role"] == "student":
        students = [s for s in students if s["id"] == user.get("student_id")]
    if search:
        q = search.strip().lower()
        students = [s for s in students if q in s["name"].lower() or q in s["roll_no"].lower()]

    classes = {c["id"]: c for c in fetch_all("classes", "id, grade, section", cache_ttl=30.0)}
    consents = fetch_all("consent_records", "student_id, biometric_type, status", cache_ttl=20.0)
    face_emb_ids = {r["student_id"] for r in fetch_all("face_embeddings", "student_id", cache_ttl=15.0)}
    voice_emb_ids = {r["student_id"] for r in fetch_all("voice_embeddings", "student_id", cache_ttl=15.0)}
    users_map = {u["id"]: u["email"] for u in fetch_all("users", "id, email", cache_ttl=30.0)}

    consent_map: dict[str, dict[str, str]] = {}
    for c in consents:
        consent_map.setdefault(c["student_id"], {})[c["biometric_type"]] = c["status"]

    # Compute attendance pct quickly using pandas
    records = fetch_all("attendance_records", "student_id, status", cache_ttl=20.0)
    att_pct_map: dict[str, float] = {}
    if records:
        df = pd.DataFrame(records)
        df["attended"] = df["status"].isin(["present", "late"]).astype(int)
        grp = df.groupby("student_id")["attended"].mean() * 100.0
        att_pct_map = {k: round(float(v), 1) for k, v in grp.to_dict().items()}

    out = []
    for s in sorted(students, key=lambda x: x["roll_no"]):
        c = classes.get(s.get("class_id"))
        cmap = consent_map.get(s["id"], {})
        out.append(
            {
                **s,
                "email": users_map.get(s.get("user_id")),
                "class_label": f"{c['grade']}{c['section']}" if c else "—",
                "grade": c["grade"] if c else None,
                "face_consent": cmap.get("face", "pending"),
                "voice_consent": cmap.get("voice", "pending"),
                "face_enrolled": s["id"] in face_emb_ids,
                "voice_enrolled": s["id"] in voice_emb_ids,
                "attendance_pct": att_pct_map.get(s["id"], 100.0),
            }
        )
    return {"students": out}


@router.get("/staff")
def list_staff(user: dict = Depends(require_roles("teacher", "admin", "auditor"))):
    sb = get_supabase()
    staff = sb.table("staff").select("id, user_id, name, title").order("name").execute().data or []
    users_map = {u["id"]: u for u in fetch_all("users", "id, email, role", cache_ttl=30.0)}
    classes = sb.table("classes").select("id, grade, section, homeroom_teacher_id").execute().data or []
    homeroom_map: dict[str, str] = {}
    for c in classes:
        if c.get("homeroom_teacher_id"):
            homeroom_map[c["homeroom_teacher_id"]] = f"{c['grade']}{c['section']}"
    out = []
    for st in staff:
        u = users_map.get(st.get("user_id"))
        out.append(
            {
                **st,
                "email": u["email"] if u else None,
                "role": u["role"] if u else "teacher",
                "homeroom_class": homeroom_map.get(st["id"]),
            }
        )
    return {"staff": out}


@router.get("/dashboard")
def get_dashboard(
    range_mode: str = Query("week", pattern="^(day|week|month)$"),
    user: dict = Depends(get_current_user),
):
    sb = get_supabase()
    classes = fetch_all("classes", "id, grade, section", cache_ttl=30.0)
    classes.sort(key=lambda c: (c["grade"], c["section"]))
    class_label_map = {c["id"]: f"{c['grade']}{c['section']}" for c in classes}
    sessions = fetch_all("attendance_sessions", "id, class_id, held_on, closed_at", cache_ttl=20.0)
    records = fetch_all("attendance_records", "session_id, student_id, status, method, marked_at", cache_ttl=20.0)
    students = fetch_all("students", "id, name, roll_no, class_id", cache_ttl=30.0)
    consents = fetch_all("consent_records", "biometric_type, status", cache_ttl=20.0)
    settings_bell = get_app_setting("bell_schedule", {"at_risk_threshold_pct": 85})
    at_risk_threshold = float(settings_bell.get("at_risk_threshold_pct", 85))

    df_s = pd.DataFrame(sessions) if sessions else pd.DataFrame(columns=["id", "class_id", "held_on", "closed_at"])
    df_r = pd.DataFrame(records) if records else pd.DataFrame(columns=["session_id", "student_id", "status", "method", "marked_at"])

    if not df_r.empty and not df_s.empty:
        df = df_r.merge(df_s[["id", "class_id", "held_on"]], left_on="session_id", right_on="id", how="left")
        df["attended"] = df["status"].isin(["present", "late"]).astype(int)
        all_days = sorted([d for d in df["held_on"].dropna().unique().tolist()])
        if range_mode == "day" and all_days:
            df = df[df["held_on"] == all_days[-1]]
        elif range_mode == "week" and len(all_days) > 5:
            df = df[df["held_on"].isin(all_days[-5:])]
    else:
        df = pd.DataFrame(columns=["session_id", "student_id", "status", "method", "class_id", "held_on", "attended"])

    # If student role, scope personal summary
    personal = None
    if user["role"] == "student" and user.get("student_id") and not df.empty:
        mine = df[df["student_id"] == user["student_id"]]
        total_m = len(mine)
        present_m = int((mine["status"] == "present").sum())
        late_m = int((mine["status"] == "late").sum())
        absent_m = int((mine["status"] == "absent").sum())
        personal = {
            "total_sessions": total_m,
            "present": present_m,
            "late": late_m,
            "absent": absent_m,
            "attendance_pct": round(100.0 * (present_m + late_m) / total_m, 1) if total_m else 100.0,
        }

    total_records = len(df)
    attendance_pct = round(float(df["attended"].mean() * 100.0), 1) if total_records else 0.0
    present_count = int((df["status"] == "present").sum()) if total_records else 0
    late_count = int((df["status"] == "late").sum()) if total_records else 0
    absent_count = int((df["status"] == "absent").sum()) if total_records else 0
    excused_count = int((df["status"] == "excused").sum()) if total_records else 0

    # Daily trend bars
    daily_trend = []
    if total_records:
        grp = df.groupby("held_on").agg(
            total=("status", "count"),
            present=("status", lambda s: int((s == "present").sum())),
            late=("status", lambda s: int((s == "late").sum())),
            absent=("status", lambda s: int((s == "absent").sum())),
            pct=("attended", lambda s: round(float(s.mean() * 100.0), 1)),
        ).reset_index().sort_values("held_on")
        for _, row in grp.iterrows():
            daily_trend.append(
                {
                    "date": str(row["held_on"]),
                    "pct": float(row["pct"]),
                    "present": int(row["present"]),
                    "late": int(row["late"]),
                    "absent": int(row["absent"]),
                    "total": int(row["total"]),
                }
            )

    # Method mix
    method_order = ["manual", "qr", "face", "voice", "group_photo"]
    method_mix = []
    if total_records:
        mc = df["method"].value_counts().to_dict()
        for m in method_order:
            cnt = int(mc.get(m, 0))
            method_mix.append(
                {
                    "method": m,
                    "count": cnt,
                    "pct": round(100.0 * cnt / total_records, 1),
                }
            )
    else:
        method_mix = [{"method": m, "count": 0, "pct": 0.0} for m in method_order]

    # At-risk students
    at_risk_count = 0
    at_risk_preview = []
    if total_records and students:
        s_map = {s["id"]: s for s in students}
        st_grp = df.groupby("student_id").agg(
            sessions=("status", "count"),
            attended=("attended", "sum"),
            absent=("status", lambda s: int((s == "absent").sum())),
        ).reset_index()
        st_grp["pct"] = (st_grp["attended"] / st_grp["sessions"]) * 100.0
        risky = st_grp[st_grp["pct"] < at_risk_threshold].sort_values("pct")
        at_risk_count = len(risky)
        for _, row in risky.head(5).iterrows():
            st = s_map.get(row["student_id"])
            if st:
                at_risk_preview.append(
                    {
                        "student_id": st["id"],
                        "name": st["name"],
                        "roll_no": st["roll_no"],
                        "class_label": class_label_map.get(st.get("class_id"), "—"),
                        "attendance_pct": round(float(row["pct"]), 1),
                        "absent_count": int(row["absent"]),
                    }
                )

    # Class breakdown
    class_rates = []
    if total_records:
        cg = df.groupby("class_id")["attended"].mean() * 100.0
        for c in classes:
            class_rates.append(
                {
                    "class_id": c["id"],
                    "label": f"{c['grade']}{c['section']}",
                    "grade": c["grade"],
                    "pct": round(float(cg.get(c["id"], 0.0)), 1),
                }
            )

    # Consent summary
    c_df = pd.DataFrame(consents) if consents else pd.DataFrame(columns=["biometric_type", "status"])
    consent_granted = int((c_df["status"] == "granted").sum()) if not c_df.empty else 0
    consent_pending = int((c_df["status"] == "pending").sum()) if not c_df.empty else 0
    consent_withdrawn = int((c_df["status"] == "withdrawn").sum()) if not c_df.empty else 0

    recent_audit = (
        sb.table("audit_log")
        .select("id, action, actor_role, entity, detail, device, ip, ts")
        .order("ts", desc=True)
        .limit(8)
        .execute()
        .data
        or []
    )

    return {
        "range": range_mode,
        "school": "Green Valley High School",
        "kpis": {
            "total_students": len(students),
            "total_classes": len(classes),
            "total_sessions": len(sessions),
            "total_records": total_records,
            "attendance_pct": attendance_pct,
            "present_count": present_count,
            "late_count": late_count,
            "absent_count": absent_count,
            "excused_count": excused_count,
            "at_risk_count": at_risk_count,
            "at_risk_threshold_pct": at_risk_threshold,
            "consent_granted": consent_granted,
            "consent_pending": consent_pending,
            "consent_withdrawn": consent_withdrawn,
        },
        "personal": personal,
        "daily_trend": daily_trend,
        "method_mix": method_mix,
        "class_rates": class_rates,
        "at_risk_preview": at_risk_preview,
        "recent_audit": recent_audit,
        "engines": {
            "face": face_engine_status(),
            "voice": voice_engine_status(),
        },
    }


@router.get("/settings")
def get_settings(user: dict = Depends(get_current_user)):
    return {
        "school_profile": get_app_setting(
            "school_profile",
            {"name": "Green Valley High School", "app_name": "AttendanceOne", "timezone": "Asia/Kolkata", "grades": [9, 10, 11]},
        ),
        "bell_schedule": get_app_setting(
            "bell_schedule",
            {"periods": [], "late_threshold_minutes": 10, "at_risk_threshold_pct": 85},
        ),
        "biometrics": get_app_setting(
            "biometrics",
            {"face_distance_threshold": 0.6, "voice_cosine_threshold": 0.50, "qr_ttl_seconds": 30, "consent_deletion_hours": 24},
        ),
        "engines": {
            "face": face_engine_status(),
            "voice": voice_engine_status(),
        },
    }


class UpdateSettingsBody(BaseModel):
    bell_schedule: Optional[dict[str, Any]] = None
    biometrics: Optional[dict[str, Any]] = None
    school_profile: Optional[dict[str, Any]] = None


@router.put("/settings")
def update_settings(
    body: UpdateSettingsBody,
    request: Request,
    user: dict = Depends(require_roles("admin")),
):
    sb = get_supabase()
    now_iso = datetime.now(timezone.utc).isoformat()
    updated_keys = []
    for k in ("school_profile", "bell_schedule", "biometrics"):
        val = getattr(body, k)
        if val is not None:
            sb.table("app_settings").upsert({"key": k, "value": val, "updated_at": now_iso}).execute()
            updated_keys.append(k)
    cache_invalidate("setting:")
    if not updated_keys:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No settings provided.")
    write_audit(
        action="settings_updated",
        actor=user["id"],
        actor_role=user["role"],
        entity="app_settings",
        detail={"keys": updated_keys},
        request=request,
    )
    return get_settings(user)
