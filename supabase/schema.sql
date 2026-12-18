-- Supabase SQL schema for Survey Audio Platform
-- Ejecutar en Supabase SQL Editor.

create extension if not exists pgcrypto;

-- =========================
-- ENUMS
-- =========================
do $$ begin
  create type survey_mode as enum ('virtual', 'presencial');
exception when duplicate_object then null; end $$;

do $$ begin
  create type question_type as enum ('text', 'single_choice', 'multiple_choice', 'rating', 'audio');
exception when duplicate_object then null; end $$;

do $$ begin
  create type audio_asset_kind as enum ('tts', 'whatsapp_raw', 'merged', 'modified', 'response_upload');
exception when duplicate_object then null; end $$;

do $$ begin
  create type audio_job_type as enum ('tts', 'merge_whatsapp', 'modify_audio');
exception when duplicate_object then null; end $$;

do $$ begin
  create type audio_job_status as enum ('queued', 'processing', 'completed', 'failed');
exception when duplicate_object then null; end $$;

-- =========================
-- TABLES
-- =========================
create table if not exists public.surveys (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  mode survey_mode not null,
  status text not null default 'draft' check (status in ('draft', 'active', 'closed')),
  location text,                 -- presencial: lugar/zona
  interviewer_name text,         -- presencial: encuestador
  remote_channel text,           -- virtual: whatsapp/web/zoom/etc
  starts_at timestamptz,
  ends_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  prompt text not null,
  type question_type not null default 'text',
  options jsonb not null default '[]'::jsonb, -- para choice
  order_index integer not null default 1,
  required boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint questions_order_positive check (order_index > 0)
);

create table if not exists public.audio_assets (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid references public.surveys(id) on delete set null,
  question_id uuid references public.questions(id) on delete set null,
  response_id uuid, -- FK se agrega despues de crear responses
  kind audio_asset_kind not null,
  provider text,                 -- ej. openai, elevenlabs, whatsapp, ffmpeg
  bucket text not null,
  storage_path text not null,
  public_url text,               -- opcional si bucket publico
  mime_type text,
  duration_seconds numeric(10,2),
  size_bytes bigint,
  source_text text,              -- para TTS
  source_audio_ids uuid[] not null default '{}'::uuid[],
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint audio_assets_storage_unique unique (bucket, storage_path)
);

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  question_id uuid references public.questions(id) on delete set null,
  respondent_name text,
  respondent_external_id text,   -- id externo (telefono, dni, etc.)
  mode survey_mode not null,
  channel text,                  -- web, whatsapp, telefono, campo, etc.
  location text,                 -- presencial
  interviewer_name text,         -- presencial
  answer_text text,
  answer_json jsonb not null default '{}'::jsonb,
  audio_asset_id uuid references public.audio_assets(id) on delete set null,
  submitted_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint responses_mode_matches_context check (
    (mode = 'presencial') or (mode = 'virtual')
  )
);

-- Agregar FK diferida response_id -> responses.id
do $$ begin
  alter table public.audio_assets
    add constraint audio_assets_response_id_fkey
    foreign key (response_id) references public.responses(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.audio_jobs (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid references public.surveys(id) on delete set null,
  question_id uuid references public.questions(id) on delete set null,
  response_id uuid references public.responses(id) on delete set null,
  type audio_job_type not null,
  status audio_job_status not null default 'queued',
  input_asset_ids uuid[] not null default '{}'::uuid[],
  output_asset_id uuid references public.audio_assets(id) on delete set null,
  params jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =========================
-- INDEXES
-- =========================
create index if not exists idx_surveys_mode_created_at on public.surveys(mode, created_at desc);
create index if not exists idx_questions_survey_order on public.questions(survey_id, order_index);
create index if not exists idx_responses_survey_submitted on public.responses(survey_id, submitted_at desc);
create index if not exists idx_responses_question on public.responses(question_id);
create index if not exists idx_audio_assets_survey_created on public.audio_assets(survey_id, created_at desc);
create index if not exists idx_audio_assets_kind on public.audio_assets(kind);
create index if not exists idx_audio_jobs_status_created on public.audio_jobs(status, created_at desc);
create index if not exists idx_audio_jobs_type on public.audio_jobs(type);

-- =========================
-- UPDATED_AT trigger helper
-- =========================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_surveys_updated_at on public.surveys;
create trigger trg_surveys_updated_at before update on public.surveys
for each row execute function public.set_updated_at();

drop trigger if exists trg_questions_updated_at on public.questions;
create trigger trg_questions_updated_at before update on public.questions
for each row execute function public.set_updated_at();

drop trigger if exists trg_responses_updated_at on public.responses;
create trigger trg_responses_updated_at before update on public.responses
for each row execute function public.set_updated_at();

drop trigger if exists trg_audio_assets_updated_at on public.audio_assets;
create trigger trg_audio_assets_updated_at before update on public.audio_assets
for each row execute function public.set_updated_at();

drop trigger if exists trg_audio_jobs_updated_at on public.audio_jobs;
create trigger trg_audio_jobs_updated_at before update on public.audio_jobs
for each row execute function public.set_updated_at();

-- =========================
-- RLS (base)
-- =========================
-- Nota: el backend usa SERVICE_ROLE_KEY (bypassa RLS). Estas politicas son una base
-- para cuando se conecte un frontend autenticado con Supabase Auth.

alter table public.surveys enable row level security;
alter table public.questions enable row level security;
alter table public.responses enable row level security;
alter table public.audio_assets enable row level security;
alter table public.audio_jobs enable row level security;

-- Lectura publica de encuestas activas (ajustar segun negocio)
drop policy if exists "Public read active surveys" on public.surveys;
create policy "Public read active surveys"
on public.surveys for select
to anon, authenticated
using (status = 'active');

drop policy if exists "Public read questions of active surveys" on public.questions;
create policy "Public read questions of active surveys"
on public.questions for select
to anon, authenticated
using (
  exists (
    select 1 from public.surveys s
    where s.id = questions.survey_id and s.status = 'active'
  )
);

-- Insercion de respuestas para encuestas activas (anon/auth)
drop policy if exists "Public insert responses for active surveys" on public.responses;
create policy "Public insert responses for active surveys"
on public.responses for insert
to anon, authenticated
with check (
  exists (
    select 1 from public.surveys s
    where s.id = responses.survey_id and s.status = 'active'
  )
);

-- Usuarios autenticados: acceso completo a sus propios registros (si se usa created_by)
drop policy if exists "Authenticated manage own surveys" on public.surveys;
create policy "Authenticated manage own surveys"
on public.surveys for all
to authenticated
using (created_by = auth.uid())
with check (created_by = auth.uid());

drop policy if exists "Authenticated manage own audio assets" on public.audio_assets;
create policy "Authenticated manage own audio assets"
on public.audio_assets for all
to authenticated
using (created_by = auth.uid())
with check (created_by = auth.uid());

drop policy if exists "Authenticated manage own audio jobs" on public.audio_jobs;
create policy "Authenticated manage own audio jobs"
on public.audio_jobs for all
to authenticated
using (created_by = auth.uid())
with check (created_by = auth.uid());

-- =========================
-- STORAGE buckets (ejecutar si tienes permisos; tambien se pueden crear por UI)
-- =========================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('survey-voices', 'survey-voices', false, 52428800, array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg']),
  ('whatsapp-raw', 'whatsapp-raw', false, 52428800, array['audio/ogg','audio/opus','audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/wav','application/octet-stream']),
  ('processed-audios', 'processed-audios', false, 52428800, array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Politicas de storage (base, para usuarios autenticados). El backend con service role no las necesita.
drop policy if exists "Authenticated read survey voices" on storage.objects;
create policy "Authenticated read survey voices"
on storage.objects for select to authenticated
using (bucket_id in ('survey-voices','whatsapp-raw','processed-audios'));

drop policy if exists "Authenticated upload survey audio" on storage.objects;
create policy "Authenticated upload survey audio"
on storage.objects for insert to authenticated
with check (bucket_id in ('survey-voices','whatsapp-raw','processed-audios'));

drop policy if exists "Authenticated update survey audio" on storage.objects;
create policy "Authenticated update survey audio"
on storage.objects for update to authenticated
using (bucket_id in ('survey-voices','whatsapp-raw','processed-audios'));

drop policy if exists "Authenticated delete survey audio" on storage.objects;
create policy "Authenticated delete survey audio"
on storage.objects for delete to authenticated
using (bucket_id in ('survey-voices','whatsapp-raw','processed-audios'));
-- (Append-friendly note)
-- Si ves "permission denied for table ..." despues de correr este schema,
-- ejecuta tambien supabase/fix-permissions.sql
