# AttendanceOne — Green Valley High School

Multi-modal school attendance platform built with **FastAPI**, **React + Vite + TypeScript + Tailwind + Framer Motion**, and **Supabase (Postgres + pgvector + private Storage)** accessed exclusively server-side using the service-role key.

## Seeded Demo Dataset (already loaded in Supabase)
- **3 grades** (`9`, `10`, `11`), **12 sections** (`A–D`)
- **14 teachers** + 1 admin + 1 compliance auditor
- **320 students**
- **640 biometric consent records** (mix of `granted`, `pending`, `declined`, `withdrawn`)
- **0 seeded biometrics** (`face_embeddings` & `voice_embeddings` start empty — enroll your own face/voice after login to test end-to-end)
- **5 school days** of seeded history (**60 sessions**, **1,600 records**, ~93% attendance rate, 56 at-risk students `<85%`)

### Demo Accounts (Password: `demo1234`)
| Role | Email |
|---|---|
| Admin | `admin@greenvalley.edu` |
| Auditor | `auditor@greenvalley.edu` |
| Teacher (9A Homeroom) | `elena.rodriguez@greenvalley.edu` |
| Student (9A-01) | `aarav.sharma@student.greenvalley.edu` |

## Environment Setup
Copy `.env.example` to `.env` (or configure Replit Secrets) — never commit or expose the service-role key to the frontend:

```env
SUPABASE_URL=https://fcgharbbcrobopmuezql.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here
SESSION_COOKIE_SECURE=false
PUBLIC_APP_URL=http://localhost:5173
```

## Backend (FastAPI, port 8000)
Install in exact order so `setuptools<70.0.0` resolves before `dlib-bin`:

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate   # or: source .venv/bin/activate
pip install setuptools<70.0.0
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

To re-seed a fresh database:
```bash
python seed.py
```

## Frontend (Vite + React, port 5173 in dev / `frontend/dist` in prod)
```bash
cd frontend
npm install
npm run dev      # dev mode on :5173, proxies /api -> localhost:8000
npm run build    # outputs frontend/dist/, mounted by FastAPI on :8000
```

Once built, run only FastAPI on port `8000` for the single-URL shipped app.

## Reproducible Database Schema
All DDL (including `vector` extension, indexes, RLS lockdown, and private `enrollment-evidence` bucket) lives in:
`supabase/migrations/0001_attendanceone_schema.sql`
