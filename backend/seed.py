"""Reproducible AttendanceOne seed script (uses SUPABASE_SERVICE_ROLE_KEY via supabase-py).

Demo dataset:
- 3 grades (9, 10, 11), 12 class sections (A-D)
- 14 teachers + 1 admin + 1 auditor
- 320 students
- 640 biometric consent records (NO seeded face/voice embeddings)
- 5 school days of attendance history weighted ~92% present across all 5 methods

Run from C:\\Attendenc\\backend:
    python seed.py
"""

from __future__ import annotations

import random
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bcrypt

from app.db import get_supabase

DEMO_PASSWORD = "demo1234"

TEACHERS = [
    ("Elena Rodriguez", "Homeroom Teacher • Mathematics", "elena.rodriguez@greenvalley.edu"),
    ("Marcus Vance", "Homeroom Teacher • Physics", "marcus.vance@greenvalley.edu"),
    ("Priya Nair", "Homeroom Teacher • English", "priya.nair@greenvalley.edu"),
    ("David Okafor", "Homeroom Teacher • Chemistry", "david.okafor@greenvalley.edu"),
    ("Sophia Chen", "Homeroom Teacher • Biology", "sophia.chen@greenvalley.edu"),
    ("Rajesh Kulkarni", "Homeroom Teacher • History", "rajesh.kulkarni@greenvalley.edu"),
    ("Hannah Morales", "Homeroom Teacher • Computer Science", "hannah.morales@greenvalley.edu"),
    ("Samuel Boateng", "Homeroom Teacher • Geography", "samuel.boateng@greenvalley.edu"),
    ("Ananya Iyer", "Homeroom Teacher • Literature", "ananya.iyer@greenvalley.edu"),
    ("Lucas Bennett", "Homeroom Teacher • Economics", "lucas.bennett@greenvalley.edu"),
    ("Fatima Al-Mansoor", "Homeroom Teacher • Art & Design", "fatima.almansoor@greenvalley.edu"),
    ("Daniel Cho", "Homeroom Teacher • Civics", "daniel.cho@greenvalley.edu"),
    ("Meera Patel", "Lab Coordinator • Sciences", "meera.patel@greenvalley.edu"),
    ("Owen Gallagher", "Sports & Athletics Director", "owen.gallagher@greenvalley.edu"),
]

FIRST_NAMES = [
    "Aarav", "Diya", "Vihaan", "Anika", "Kabir", "Maya", "Rohan", "Sana", "Arjun", "Nisha",
    "Noah", "Chloe", "Ethan", "Zara", "Liam", "Aria", "Mateo", "Layla", "Isaac", "Nadia",
    "Dev", "Ishita", "Karan", "Meghna", "Omar", "Hana", "Aditya", "Riya", "Toby", "Freya",
    "Sameer", "Tara", "Julian", "Elena", "Nikhil", "Priyanka", "Aiden", "Leah", "Siddharth", "Kavya",
]
LAST_NAMES = [
    "Sharma", "Patel", "Verma", "Gupta", "Nair", "Reddy", "Rao", "Singh", "Kapoor", "Mehta",
    "Brooks", "Carter", "Diaz", "Kim", "Nguyen", "Osei", "Haddad", "Silva", "Rossi", "Park",
    "Joshi", "Menon", "Bose", "Das", "Malhotra", "Khan", "Chopra", "Iyer", "Foster", "Hayes",
    "Reed", "Price", "Bennett", "Rivera", "Torres", "Cooper", "Ward", "Morris", "Bell", "Murphy",
]


def last_n_weekdays(n: int = 5) -> list[date]:
    days: list[date] = []
    cur = date.today()
    while len(days) < n:
        if cur.weekday() < 5:
            days.insert(0, cur)
        cur -= timedelta(days=1)
    return days


def main() -> None:
    sb = get_supabase()
    existing = sb.table("users").select("id").eq("email", "admin@greenvalley.edu").limit(1).execute().data
    if existing:
        print("AttendanceOne demo dataset already exists. Skipping.")
        return

    pw_hash = bcrypt.hashpw(DEMO_PASSWORD.encode("utf-8"), bcrypt.gensalt(rounds=10)).decode("utf-8")
    rng = random.Random(42)

    admin_u = sb.table("users").insert({"role": "admin", "email": "admin@greenvalley.edu", "password_hash": pw_hash}).execute().data[0]
    sb.table("staff").insert({"user_id": admin_u["id"], "name": "Claire Henderson", "title": "Principal & System Admin"}).execute()

    aud_u = sb.table("users").insert({"role": "auditor", "email": "auditor@greenvalley.edu", "password_hash": pw_hash}).execute().data[0]
    sb.table("staff").insert({"user_id": aud_u["id"], "name": "Vikram Deshmukh", "title": "Compliance & Privacy Auditor"}).execute()

    teacher_staff = []
    for name, title, email in TEACHERS:
        u = sb.table("users").insert({"role": "teacher", "email": email, "password_hash": pw_hash}).execute().data[0]
        st = sb.table("staff").insert({"user_id": u["id"], "name": name, "title": title}).execute().data[0]
        teacher_staff.append((u, st))

    classes = []
    idx = 0
    for grade in (9, 10, 11):
        for section in ("A", "B", "C", "D"):
            cls = sb.table("classes").insert(
                {"grade": grade, "section": section, "homeroom_teacher_id": teacher_staff[idx][1]["id"]}
            ).execute().data[0]
            classes.append((cls, 27 if grade in (9, 10) else 26, teacher_staff[idx]))
            idx += 1

    global_i = 0
    now = datetime.now(timezone.utc)
    class_students: dict[str, list[dict]] = {}
    for cls, count, _ in classes:
        students_here = []
        for s_num in range(1, count + 1):
            global_i += 1
            fn = "Aarav" if global_i == 1 else FIRST_NAMES[(global_i * 7 - 1) % len(FIRST_NAMES)]
            ln = "Sharma" if global_i == 1 else LAST_NAMES[(global_i * 11 - 1) % len(LAST_NAMES)]
            email = "aarav.sharma@student.greenvalley.edu" if global_i == 1 else f"{fn.lower()}.{ln.lower()}.{global_i:03d}@student.greenvalley.edu"
            u = sb.table("users").insert({"role": "student", "email": email, "password_hash": pw_hash}).execute().data[0]
            roll = f"{cls['grade']}{cls['section']}-{s_num:02d}"
            st = sb.table("students").insert({"user_id": u["id"], "name": f"{fn} {ln}", "roll_no": roll, "class_id": cls["id"]}).execute().data[0]
            students_here.append(st)

            guardian = f"{rng.choice(['Mr.', 'Mrs.', 'Ms.', 'Dr.'])} {ln}"
            f_status = "granted" if global_i <= 2 or (global_i % 10 in range(1, 8)) else ("pending" if global_i % 10 in (8, 9) else ("withdrawn" if global_i % 20 == 0 else "declined"))
            v_status = "granted" if global_i <= 2 or (global_i % 10 in range(1, 7)) else ("pending" if global_i % 10 in (7, 8) else ("withdrawn" if global_i % 25 == 0 else "declined"))
            sb.table("consent_records").insert([
                {"student_id": st["id"], "biometric_type": "face", "status": f_status, "guardian_name": guardian if f_status in ("granted", "withdrawn") else None, "granted_at": now.isoformat() if f_status in ("granted", "withdrawn") else None},
                {"student_id": st["id"], "biometric_type": "voice", "status": v_status, "guardian_name": guardian if v_status in ("granted", "withdrawn") else None, "granted_at": now.isoformat() if v_status in ("granted", "withdrawn") else None},
            ]).execute()
        class_students[cls["id"]] = students_here

    for day in last_n_weekdays(5):
        for cls, _, (tu, tst) in classes:
            opened = datetime(day.year, day.month, day.day, 8, 15, tzinfo=timezone.utc)
            closed = opened + timedelta(minutes=43)
            sess = sb.table("attendance_sessions").insert({
                "class_id": cls["id"], "held_on": day.isoformat(), "period": 1,
                "teacher_id": tst["id"], "opened_at": opened.isoformat(), "closed_at": closed.isoformat(),
            }).execute().data[0]
            rows = []
            for st in class_students[cls["id"]]:
                r = rng.random()
                st_val = "present" if r < 0.90 else ("late" if r < 0.94 else ("absent" if r < 0.985 else "excused"))
                m_val = "manual" if st_val == "absent" else rng.choices(["manual", "qr", "face", "voice", "group_photo"], weights=[34, 24, 14, 12, 16])[0]
                conf = round(rng.uniform(0.79, 0.97), 3) if m_val in ("face", "voice", "group_photo") else None
                rows.append({"session_id": sess["id"], "student_id": st["id"], "status": st_val, "method": m_val, "confidence": conf, "marked_by": tu["id"], "marked_at": (opened + timedelta(minutes=rng.randint(2, 35))).isoformat()})
            sb.table("attendance_records").insert(rows).execute()

    print("Seeded AttendanceOne demo dataset (320 students, 12 sections, 14 teachers, 5 school days, 0 biometrics).")


if __name__ == "__main__":
    main()
