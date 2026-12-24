"""Pandas-powered reports, at-risk list, CSV export, and append-only audit log."""

from __future__ import annotations

import io
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse

from app.auth import require_roles
from app.db import fetch_all, get_app_setting, get_supabase

router = APIRouter(prefix="/api", tags=["reports"])


def _build_records_df(class_id: Optional[str] = None, period_mode: str = "weekly") -> tuple[pd.DataFrame, dict, dict, float]:
    classes = {c["id"]: c for c in fetch_all("classes", "id, grade, section", cache_ttl=30.0)}
    students = {s["id"]: s for s in fetch_all("students", "id, name, roll_no, class_id", cache_ttl=30.0)}
    sessions = fetch_all("attendance_sessions", "id, class_id, held_on, period", cache_ttl=20.0)
    records = fetch_all("attendance_records", "session_id, student_id, status, method, confidence, marked_at", cache_ttl=20.0)
    bell = get_app_setting("bell_schedule", {"at_risk_threshold_pct": 85})
    at_risk_threshold = float(bell.get("at_risk_threshold_pct", 85))

    if not records or not sessions:
        return pd.DataFrame(), classes, students, at_risk_threshold

    df_s = pd.DataFrame(sessions)
    df_r = pd.DataFrame(records)
    df = df_r.merge(df_s[["id", "class_id", "held_on", "period"]], left_on="session_id", right_on="id", how="left")
    if class_id:
        df = df[df["class_id"] == class_id]
    if df.empty:
        return df, classes, students, at_risk_threshold

    df["attended"] = df["status"].isin(["present", "late"]).astype(int)
    df["class_label"] = df["class_id"].map(lambda cid: f"{classes[cid]['grade']}{classes[cid]['section']}" if cid in classes else "—")
    df["student_name"] = df["student_id"].map(lambda sid: students[sid]["name"] if sid in students else "Unknown")
    df["roll_no"] = df["student_id"].map(lambda sid: students[sid]["roll_no"] if sid in students else "—")

    all_days = sorted([d for d in df["held_on"].dropna().unique().tolist()])
    if period_mode == "daily" and all_days:
        df = df[df["held_on"] == all_days[-1]]
    elif period_mode == "weekly" and len(all_days) > 5:
        df = df[df["held_on"].isin(all_days[-5:])]
    return df, classes, students, at_risk_threshold


@router.get("/reports/summary")
def report_summary(
    period: str = Query("weekly", pattern="^(daily|weekly|monthly)$"),
    class_id: Optional[str] = Query(None),
    user: dict = Depends(require_roles("teacher", "admin", "auditor")),
):
    df, _, _, threshold = _build_records_df(class_id=class_id, period_mode=period)
    if df.empty:
        return {
            "period": period,
            "at_risk_threshold_pct": threshold,
            "totals": {"records": 0, "attendance_pct": 0.0, "present": 0, "late": 0, "absent": 0, "excused": 0, "at_risk_count": 0},
            "by_date": [],
            "by_class": [],
            "method_mix": [],
            "at_risk_students": [],
            "per_student": [],
        }

    total_n = len(df)
    totals = {
        "records": int(total_n),
        "attendance_pct": round(float(df["attended"].mean() * 100.0), 1),
        "present": int((df["status"] == "present").sum()),
        "late": int((df["status"] == "late").sum()),
        "absent": int((df["status"] == "absent").sum()),
        "excused": int((df["status"] == "excused").sum()),
    }

    by_date_df = df.groupby("held_on").agg(
        records=("status", "count"),
        present=("status", lambda s: int((s == "present").sum())),
        late=("status", lambda s: int((s == "late").sum())),
        absent=("status", lambda s: int((s == "absent").sum())),
        excused=("status", lambda s: int((s == "excused").sum())),
        attendance_pct=("attended", lambda s: round(float(s.mean() * 100.0), 1)),
    ).reset_index().sort_values("held_on")

    by_class_df = df.groupby(["class_id", "class_label"]).agg(
        records=("status", "count"),
        present=("status", lambda s: int((s == "present").sum())),
        late=("status", lambda s: int((s == "late").sum())),
        absent=("status", lambda s: int((s == "absent").sum())),
        attendance_pct=("attended", lambda s: round(float(s.mean() * 100.0), 1)),
    ).reset_index().sort_values("class_label")

    method_order = ["manual", "qr", "face", "voice", "group_photo"]
    mc = df["method"].value_counts().to_dict()
    method_mix = [
        {"method": m, "count": int(mc.get(m, 0)), "pct": round(100.0 * int(mc.get(m, 0)) / total_n, 1)}
        for m in method_order
    ]

    st_df = df.groupby(["student_id", "student_name", "roll_no", "class_label"]).agg(
        sessions=("status", "count"),
        present=("status", lambda s: int((s == "present").sum())),
        late=("status", lambda s: int((s == "late").sum())),
        absent=("status", lambda s: int((s == "absent").sum())),
        excused=("status", lambda s: int((s == "excused").sum())),
        attendance_pct=("attended", lambda s: round(float(s.mean() * 100.0), 1)),
    ).reset_index().sort_values(["attendance_pct", "roll_no"])

    at_risk_df = st_df[st_df["attendance_pct"] < threshold]
    totals["at_risk_count"] = int(len(at_risk_df))

    return {
        "period": period,
        "at_risk_threshold_pct": threshold,
        "totals": totals,
        "by_date": by_date_df.to_dict(orient="records"),
        "by_class": by_class_df.to_dict(orient="records"),
        "method_mix": method_mix,
        "at_risk_students": at_risk_df.to_dict(orient="records"),
        "per_student": st_df.head(120).to_dict(orient="records"),
    }


@router.get("/reports/export.csv")
def export_reports_csv(
    period: str = Query("weekly", pattern="^(daily|weekly|monthly)$"),
    class_id: Optional[str] = Query(None),
    user: dict = Depends(require_roles("teacher", "admin", "auditor")),
):
    df, _, _, _ = _build_records_df(class_id=class_id, period_mode=period)
    if df.empty:
        csv_text = "held_on,period,class_label,roll_no,student_name,status,method,confidence,marked_at\n"
    else:
        cols = ["held_on", "period", "class_label", "roll_no", "student_name", "status", "method", "confidence", "marked_at"]
        csv_text = df[cols].sort_values(["held_on", "class_label", "roll_no"]).to_csv(index=False)

    return StreamingResponse(
        io.BytesIO(csv_text.encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="attendanceone-{period}-report.csv"'},
    )


@router.get("/audit")
def list_audit_log(
    action: Optional[str] = Query(None),
    limit: int = Query(150, ge=1, le=500),
    user: dict = Depends(require_roles("admin", "auditor", "teacher")),
):
    sb = get_supabase()
    q = sb.table("audit_log").select("*").order("ts", desc=True).limit(limit)
    if action:
        q = q.eq("action", action)
    rows = q.execute().data or []

    users_map = {u["id"]: u["email"] for u in fetch_all("users", "id, email", cache_ttl=30.0)}
    for r in rows:
        r["actor_email"] = users_map.get(r.get("actor")) if r.get("actor") else "System"
    return {"entries": rows}
