-- AttendanceOne schema for Green Valley High School
-- Reproducible migration: drops legacy prototype tables if present and creates the full schema.

-- Drop legacy prototype tables
drop table if exists public.attendance_logs cascade;
drop table if exists public.subject_students cascade;
drop table if exists public.subjects cascade;
drop table if exists public.students cascade;
drop table if exists public.teachers cascade;

-- Extensions
create extension if not exists vector;
create extension if not exists pgcrypto;

-- Core tables
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('student','teacher','admin','auditor')),
  email text unique not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  grade smallint not null,
  section text not null,
  homeroom_teacher_id uuid,
  unique (grade, section)
);

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  name text not null,
  title text
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'classes_homeroom_teacher_id_fkey'
  ) then
    alter table public.classes
      add constraint classes_homeroom_teacher_id_fkey
      foreign key (homeroom_teacher_id) references public.staff(id) on delete set null;
  end if;
end $$;

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  name text not null,
  roll_no text not null,
  class_id uuid references public.classes(id) on delete set null
);

create table if not exists public.consent_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  biometric_type text not null check (biometric_type in ('face','voice')),
  status text not null check (status in ('granted','pending','declined','withdrawn')),
  guardian_name text,
  granted_at timestamptz,
  withdrawn_at timestamptz,
  deletion_scheduled_at timestamptz,
  unique (student_id, biometric_type)
);

create table if not exists public.face_embeddings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  consent_id uuid not null references public.consent_records(id) on delete cascade,
  embedding vector(128) not null,
  evidence_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.voice_embeddings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  consent_id uuid not null references public.consent_records(id) on delete cascade,
  embedding jsonb not null,
  evidence_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  token text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  device text,
  ip text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  held_on date not null,
  period smallint,
  teacher_id uuid references public.staff(id) on delete set null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null check (status in ('present','late','absent','excused')),
  method text not null check (method in ('manual','qr','face','voice','group_photo')),
  confidence real,
  marked_by uuid,
  marked_at timestamptz not null default now(),
  unique (session_id, student_id)
);

create table if not exists public.qr_tokens (
  code text primary key,
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  expires_at timestamptz not null,
  redeemed_by uuid[] not null default '{}'
);

create table if not exists public.audit_log (
  id bigserial primary key,
  actor uuid,
  actor_role text,
  action text not null,
  entity text,
  entity_id uuid,
  detail jsonb,
  device text,
  ip text,
  ts timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Indexes for foreign keys and high-traffic queries
create index if not exists idx_classes_homeroom_teacher on public.classes(homeroom_teacher_id);
create index if not exists idx_staff_user_id on public.staff(user_id);
create index if not exists idx_students_user_id on public.students(user_id);
create index if not exists idx_students_class_id on public.students(class_id);
create index if not exists idx_consent_student_id on public.consent_records(student_id);
create index if not exists idx_face_embeddings_student_id on public.face_embeddings(student_id);
create index if not exists idx_face_embeddings_consent_id on public.face_embeddings(consent_id);
create index if not exists idx_voice_embeddings_student_id on public.voice_embeddings(student_id);
create index if not exists idx_voice_embeddings_consent_id on public.voice_embeddings(consent_id);
create index if not exists idx_sessions_user_id on public.sessions(user_id);
create index if not exists idx_sessions_expires_at on public.sessions(expires_at);
create index if not exists idx_attendance_sessions_class_date on public.attendance_sessions(class_id, held_on desc);
create index if not exists idx_attendance_sessions_teacher_id on public.attendance_sessions(teacher_id);
create index if not exists idx_attendance_records_session_id on public.attendance_records(session_id);
create index if not exists idx_attendance_records_student_id on public.attendance_records(student_id);
create index if not exists idx_attendance_records_status_method on public.attendance_records(status, method);
create index if not exists idx_qr_tokens_session_id on public.qr_tokens(session_id);
create index if not exists idx_audit_log_ts on public.audit_log(ts desc);
create index if not exists idx_audit_log_action on public.audit_log(action);

-- Default app settings
insert into public.app_settings (key, value) values
  ('school_profile', '{"name":"Green Valley High School","app_name":"AttendanceOne","timezone":"Asia/Kolkata","grades":[9,10,11]}'::jsonb),
  ('bell_schedule', '{"periods":[{"period":1,"label":"Period 1","start":"08:15","end":"09:00"},{"period":2,"label":"Period 2","start":"09:05","end":"09:50"},{"period":3,"label":"Period 3","start":"10:05","end":"10:50"},{"period":4,"label":"Period 4","start":"10:55","end":"11:40"},{"period":5,"label":"Period 5","start":"12:25","end":"13:10"},{"period":6,"label":"Period 6","start":"13:15","end":"14:00"}],"late_threshold_minutes":10,"at_risk_threshold_pct":85}'::jsonb),
  ('biometrics', '{"face_distance_threshold":0.6,"voice_cosine_threshold":0.5,"qr_ttl_seconds":30,"consent_deletion_hours":24}'::jsonb)
on conflict (key) do nothing;

-- Security: FastAPI accesses Supabase exclusively via service_role.
-- Enable RLS with no anon/authenticated policies so Data API client roles are denied by default.
alter table public.users enable row level security;
alter table public.classes enable row level security;
alter table public.staff enable row level security;
alter table public.students enable row level security;
alter table public.consent_records enable row level security;
alter table public.face_embeddings enable row level security;
alter table public.voice_embeddings enable row level security;
alter table public.sessions enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.qr_tokens enable row level security;
alter table public.audit_log enable row level security;
alter table public.app_settings enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- Private storage bucket for enrollment evidence thumbnails
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'enrollment-evidence',
  'enrollment-evidence',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'audio/wav']
)
on conflict (id) do update set public = false;
