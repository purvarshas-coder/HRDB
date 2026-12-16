-- =============================================================================
-- AI Hiring Dashboard - Phase 1 (Foundation)
-- Roles, core data objects (brief section 14), row level security, audit trail
-- and private resume storage.
--
-- Run once on a fresh Supabase project (SQL editor or `supabase db push`).
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
create type public.app_role as enum ('owner', 'recruiter', 'approver', 'viewer');

create type public.job_status as enum ('draft', 'open', 'on_hold', 'closed', 'filled');
create type public.work_arrangement as enum ('onsite', 'hybrid', 'remote');
create type public.employment_type as enum ('full_time', 'part_time', 'contract', 'internship', 'temporary');
create type public.salary_unit as enum ('LPA', 'annual', 'monthly');

create type public.record_source as enum (
  'manual', 'careers_page', 'linkedin', 'outlook', 'whatsapp',
  'job_portal', 'referral', 'chatgpt', 'other'
);

-- Where a value came from: the brief asks to distinguish extracted,
-- confirmed, inferred and unavailable values.
create type public.value_source as enum (
  'unknown', 'resume_extracted', 'candidate_confirmed', 'recruiter_entered', 'inferred'
);

create type public.consent_status as enum ('unknown', 'granted', 'withdrawn');

create type public.pipeline_stage as enum (
  'new', 'ai_review_ready', 'shortlisted', 'contacting',
  'interview_scheduled', 'interview_completed', 'selected',
  'offer_released', 'offer_accepted', 'joined',
  'on_hold', 'rejected', 'withdrawn'
);

create type public.document_kind as enum ('resume', 'cover_letter', 'offer_letter', 'id_proof', 'other');

create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.task_status as enum ('open', 'in_progress', 'done', 'cancelled');

create type public.interview_status as enum ('scheduled', 'completed', 'cancelled', 'rescheduled', 'no_show');
create type public.offer_status as enum (
  'draft', 'pending_approval', 'approved', 'released', 'accepted', 'declined', 'expired', 'withdrawn'
);
create type public.comm_channel as enum ('email', 'whatsapp', 'linkedin', 'phone', 'sms', 'in_person', 'other');
create type public.comm_direction as enum ('inbound', 'outbound');
create type public.approval_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.integration_status as enum ('not_connected', 'connected', 'error', 'disabled');

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Profiles and roles
-- -----------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  role        public.app_role not null default 'viewer',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Current user's role (null when signed out or deactivated).
create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and is_active;
$$;

create or replace function public.has_role(variadic roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() = any (roles), false);
$$;

-- New sign-ups get a profile. The very first account becomes the Owner;
-- everyone after that starts as a Viewer until the Owner promotes them.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  first_user boolean;
begin
  lock table public.profiles in share row exclusive mode;
  select not exists (select 1 from public.profiles) into first_user;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    case when first_user then 'owner'::public.app_role else 'viewer'::public.app_role end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only an Owner may change roles or deactivate accounts, and the last active
-- Owner cannot be removed. Direct SQL (no signed-in user) is allowed so an
-- administrator can always recover access from the Supabase SQL editor.
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active
      or new.email is distinct from old.email) then
    if auth.uid() is not null and not public.has_role('owner') then
      raise exception 'Only an Owner can change roles, email or account status';
    end if;

    if old.role = 'owner' and old.is_active
       and (new.role <> 'owner' or not new.is_active)
       and (select count(*) from public.profiles where role = 'owner' and is_active) <= 1 then
      raise exception 'At least one active Owner is required';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect_privileges before update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- -----------------------------------------------------------------------------
-- Jobs / vacancies
-- -----------------------------------------------------------------------------
create table public.jobs (
  id                        uuid primary key default gen_random_uuid(),
  title                     text not null check (length(trim(title)) > 0),
  department                text,
  hiring_manager            text,
  openings                  integer not null default 1 check (openings > 0),
  location                  text,
  work_arrangement          public.work_arrangement,
  employment_type           public.employment_type not null default 'full_time',
  experience_min            numeric(4, 1) check (experience_min >= 0),
  experience_max            numeric(4, 1) check (experience_max >= 0),
  salary_min                numeric(12, 2) check (salary_min >= 0),
  salary_max                numeric(12, 2) check (salary_max >= 0),
  salary_currency           text not null default 'INR',
  salary_unit               public.salary_unit not null default 'LPA',
  summary                   text,
  responsibilities          text,
  qualifications            text,
  mandatory_requirements    text,
  preferred_skills          text,
  notice_period_preference  text,
  target_joining_date       date,
  screening_questions       text,
  interview_criteria        text,
  status                    public.job_status not null default 'draft',
  source                    public.record_source not null default 'manual',
  owner_id                  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_by                uuid references public.profiles (id) on delete set null default auth.uid(),
  opened_at                 timestamptz,
  closed_at                 timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint jobs_experience_range check (experience_min is null or experience_max is null or experience_min <= experience_max),
  constraint jobs_salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max)
);

create index jobs_status_idx on public.jobs (status);
create index jobs_owner_idx on public.jobs (owner_id);

create trigger jobs_updated_at before update on public.jobs
  for each row execute function public.set_updated_at();

create or replace function public.jobs_track_status()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') and new.opened_at is null then
    new.opened_at = now();
  end if;
  if new.status in ('closed', 'filled') and (tg_op = 'INSERT' or old.status not in ('closed', 'filled')) then
    new.closed_at = now();
  elsif new.status not in ('closed', 'filled') then
    new.closed_at = null;
  end if;
  return new;
end;
$$;

create trigger jobs_track_status before insert or update on public.jobs
  for each row execute function public.jobs_track_status();

-- People assigned to a vacancy (recruiters who manage it, viewers who follow it).
create table public.job_members (
  job_id      uuid not null references public.jobs (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  added_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  primary key (job_id, user_id)
);

create index job_members_user_idx on public.job_members (user_id);

-- Owners, approvers and recruiters see every vacancy; viewers see the ones
-- they are assigned to.
create or replace function public.can_view_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('owner', 'recruiter', 'approver')
      or (public.has_role('viewer')
          and exists (select 1 from public.job_members m where m.job_id = p_job_id and m.user_id = auth.uid()));
$$;

-- Owners manage every vacancy; recruiters manage the ones they own or are
-- assigned to.
create or replace function public.can_edit_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('owner')
      or (public.has_role('recruiter') and (
            exists (select 1 from public.jobs j where j.id = p_job_id and j.owner_id = auth.uid())
         or exists (select 1 from public.job_members m where m.job_id = p_job_id and m.user_id = auth.uid())
      ));
$$;

-- -----------------------------------------------------------------------------
-- Candidates (talent database)
-- -----------------------------------------------------------------------------
create table public.candidates (
  id                      uuid primary key default gen_random_uuid(),
  full_name               text not null check (length(trim(full_name)) > 0),
  email                   text,
  phone                   text,
  location                text,
  current_title           text,
  current_employer        text,
  total_experience_years  numeric(4, 1) check (total_experience_years >= 0),
  skills                  text[] not null default '{}',
  education               text,
  department              text,
  job_family              text,
  current_ctc             numeric(12, 2) check (current_ctc >= 0),
  expected_ctc            numeric(12, 2) check (expected_ctc >= 0),
  ctc_currency            text not null default 'INR',
  ctc_unit                public.salary_unit not null default 'LPA',
  ctc_source              public.value_source not null default 'unknown',
  notice_period_days      integer check (notice_period_days >= 0),
  notice_source           public.value_source not null default 'unknown',
  available_from          date,
  source                  public.record_source not null default 'manual',
  source_detail           text,
  consent_status          public.consent_status not null default 'unknown',
  consent_recorded_at     timestamptz,
  legal_basis             text,
  retention_until         date default (current_date + interval '24 months')::date,
  notes                   text,
  created_by              uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- Not unique on purpose: duplicates are flagged for human review (Phase 2),
-- never merged or rejected silently.
create index candidates_email_idx on public.candidates (lower(email));
create index candidates_phone_idx on public.candidates (phone);
create index candidates_skills_idx on public.candidates using gin (skills);
create index candidates_created_idx on public.candidates (created_at desc);

create trigger candidates_updated_at before update on public.candidates
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Applications and pipeline
-- -----------------------------------------------------------------------------
create table public.applications (
  id                 uuid primary key default gen_random_uuid(),
  candidate_id       uuid not null references public.candidates (id) on delete cascade,
  job_id             uuid not null references public.jobs (id) on delete cascade,
  source             public.record_source not null default 'manual',
  stage              public.pipeline_stage not null default 'new',
  stage_reason       text,
  stage_changed_at   timestamptz not null default now(),
  match_score        numeric(5, 2) check (match_score between 0 and 100),
  match_explanation  text,
  reviewer_id        uuid references public.profiles (id) on delete set null,
  decision           text,
  decided_at         timestamptz,
  applied_at         timestamptz not null default now(),
  created_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (candidate_id, job_id),
  -- Closing or pausing an application always needs a reason.
  constraint applications_reason_required check (
    stage not in ('on_hold', 'rejected', 'withdrawn')
    or (stage_reason is not null and length(trim(stage_reason)) > 0)
  )
);

create index applications_job_stage_idx on public.applications (job_id, stage);
create index applications_candidate_idx on public.applications (candidate_id);
create index applications_applied_idx on public.applications (applied_at desc);

create trigger applications_updated_at before update on public.applications
  for each row execute function public.set_updated_at();

create table public.application_stage_history (
  id              bigint generated always as identity primary key,
  application_id  uuid not null references public.applications (id) on delete cascade,
  from_stage      public.pipeline_stage,
  to_stage        public.pipeline_stage not null,
  reason          text,
  changed_by      uuid references public.profiles (id) on delete set null,
  changed_at      timestamptz not null default now()
);

create index application_stage_history_app_idx on public.application_stage_history (application_id, changed_at);

create or replace function public.applications_track_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    new.stage_changed_at = now();
  end if;

  insert into public.application_stage_history (application_id, from_stage, to_stage, reason, changed_by)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.stage end,
    new.stage,
    new.stage_reason,
    auth.uid()
  );
  return new;
end;
$$;

-- BEFORE so stage_changed_at is set; history insert references new.id which
-- already exists for updates. For inserts we log AFTER (row must exist).
create trigger applications_track_stage_update before update on public.applications
  for each row execute function public.applications_track_stage();

create or replace function public.applications_log_initial_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.application_stage_history (application_id, from_stage, to_stage, reason, changed_by)
  values (new.id, null, new.stage, new.stage_reason, auth.uid());
  return new;
end;
$$;

create trigger applications_track_stage_insert after insert on public.applications
  for each row execute function public.applications_log_initial_stage();

-- Viewers may see candidates who applied to vacancies assigned to them.
create or replace function public.can_view_candidate(p_candidate_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('owner', 'recruiter', 'approver')
      or (public.has_role('viewer') and exists (
            select 1
            from public.applications a
            join public.job_members m on m.job_id = a.job_id
            where a.candidate_id = p_candidate_id and m.user_id = auth.uid()
      ));
$$;

-- -----------------------------------------------------------------------------
-- Resumes and documents
-- -----------------------------------------------------------------------------
create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete set null,
  application_id  uuid references public.applications (id) on delete set null,
  kind            public.document_kind not null default 'resume',
  storage_bucket  text not null default 'candidate-documents',
  storage_path    text not null unique,
  file_name       text not null,
  mime_type       text,
  size_bytes      bigint check (size_bytes >= 0),
  version         integer not null default 1,
  source          public.record_source not null default 'manual',
  parsed_text     text,          -- filled by resume parsing (Phase 2)
  extracted_at    timestamptz,   -- when parsing ran (Phase 2)
  uploaded_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);

create index documents_candidate_idx on public.documents (candidate_id, kind, version desc);

-- Each new file of the same kind for a candidate becomes the next version;
-- earlier versions are kept.
create or replace function public.documents_set_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select coalesce(max(version), 0) + 1 into new.version
  from public.documents
  where candidate_id = new.candidate_id and kind = new.kind;
  return new;
end;
$$;

create trigger documents_set_version before insert on public.documents
  for each row execute function public.documents_set_version();

-- -----------------------------------------------------------------------------
-- Tasks
-- -----------------------------------------------------------------------------
create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (length(trim(title)) > 0),
  reason          text,             -- why the task exists
  owner_id        uuid references public.profiles (id) on delete set null default auth.uid(),
  job_id          uuid references public.jobs (id) on delete cascade,
  candidate_id    uuid references public.candidates (id) on delete cascade,
  application_id  uuid references public.applications (id) on delete cascade,
  priority        public.task_priority not null default 'medium',
  due_date        date,
  status          public.task_status not null default 'open',
  trigger         text not null default 'manual',  -- e.g. manual, new_application, interview_feedback_due
  notes           text,
  completed_at    timestamptz,
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- The brief: every task links to a job or candidate.
  constraint tasks_linked_record check (job_id is not null or candidate_id is not null or application_id is not null)
);

create index tasks_owner_status_idx on public.tasks (owner_id, status, due_date);
create index tasks_due_idx on public.tasks (status, due_date);

create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

create or replace function public.tasks_track_completion()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at = now();
  elsif new.status <> 'done' then
    new.completed_at = null;
  end if;
  return new;
end;
$$;

create trigger tasks_track_completion before insert or update on public.tasks
  for each row execute function public.tasks_track_completion();

-- -----------------------------------------------------------------------------
-- Later-phase records (schema now, screens in later phases)
-- -----------------------------------------------------------------------------
create table public.interviews (
  id               uuid primary key default gen_random_uuid(),
  application_id   uuid not null references public.applications (id) on delete cascade,
  round_name       text not null default 'Interview',
  scheduled_start  timestamptz,
  scheduled_end    timestamptz,
  mode             text check (mode in ('in_person', 'video', 'phone')),
  meeting_link     text,
  location         text,
  participants     jsonb not null default '[]',
  status           public.interview_status not null default 'scheduled',
  scorecard        jsonb not null default '{}',
  feedback         text,
  overall_rating   integer check (overall_rating between 1 and 5),
  feedback_due_at  timestamptz,
  created_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index interviews_start_idx on public.interviews (scheduled_start);
create index interviews_application_idx on public.interviews (application_id);
create trigger interviews_updated_at before update on public.interviews
  for each row execute function public.set_updated_at();

create table public.offers (
  id                    uuid primary key default gen_random_uuid(),
  application_id        uuid not null references public.applications (id) on delete cascade,
  designation           text,
  compensation          numeric(12, 2) check (compensation >= 0),
  compensation_currency text not null default 'INR',
  compensation_unit     public.salary_unit not null default 'LPA',
  location              text,
  reporting_manager     text,
  joining_date          date,
  status                public.offer_status not null default 'draft',
  document_id           uuid references public.documents (id) on delete set null,
  version               integer not null default 1,
  approved_by           uuid references public.profiles (id) on delete set null,
  approved_at           timestamptz,
  released_at           timestamptz,
  response_due_at       date,
  responded_at          timestamptz,
  actual_joining_date   date,
  joining_checklist     jsonb not null default '[]',
  created_by            uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index offers_status_idx on public.offers (status);
create index offers_application_idx on public.offers (application_id);
create trigger offers_updated_at before update on public.offers
  for each row execute function public.set_updated_at();

-- Offer approval needs an Owner or Approver, and an offer cannot be released
-- before it has been approved.
create or replace function public.offers_enforce_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'approved' then
    if auth.uid() is not null and not public.has_role('owner', 'approver') then
      raise exception 'Only an Owner or Approver can approve an offer';
    end if;
    new.approved_by = coalesce(auth.uid(), new.approved_by);
    new.approved_at = now();
  end if;

  if new.status = 'released' then
    if new.approved_at is null then
      raise exception 'An offer must be approved before it is released';
    end if;
    new.released_at = now();
  end if;

  if new.status in ('accepted', 'declined') then
    new.responded_at = now();
  end if;
  return new;
end;
$$;

create trigger offers_enforce_approval before insert or update on public.offers
  for each row execute function public.offers_enforce_approval();

create table public.communications (
  id            uuid primary key default gen_random_uuid(),
  candidate_id  uuid not null references public.candidates (id) on delete cascade,
  job_id        uuid references public.jobs (id) on delete set null,
  channel       public.comm_channel not null,
  direction     public.comm_direction not null,
  external_ref  text,       -- message id / URL in the source system
  subject       text,
  body_preview  text,
  status        text,       -- delivery status, only when the platform exposes it
  occurred_at   timestamptz not null default now(),
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);

create index communications_candidate_idx on public.communications (candidate_id, occurred_at desc);

create table public.approvals (
  id             uuid primary key default gen_random_uuid(),
  action_type    text not null,   -- e.g. paid_promotion, offer_release, candidate_deletion
  entity_type    text,
  entity_id      uuid,
  summary        text not null,
  amount         numeric(12, 2),
  currency       text default 'INR',
  status         public.approval_status not null default 'pending',
  requested_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  approver_id    uuid references public.profiles (id) on delete set null,
  decision_note  text,
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index approvals_status_idx on public.approvals (status, created_at desc);
create trigger approvals_updated_at before update on public.approvals
  for each row execute function public.set_updated_at();

create or replace function public.approvals_enforce_decision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    if auth.uid() is not null then
      if not public.has_role('owner', 'approver') then
        raise exception 'Only an Owner or Approver can decide an approval';
      end if;
      if old.requested_by = auth.uid() and not public.has_role('owner') then
        raise exception 'Approvers cannot approve their own requests';
      end if;
    end if;
    new.approver_id = coalesce(auth.uid(), new.approver_id);
    new.decided_at = now();
  end if;
  return new;
end;
$$;

create trigger approvals_enforce_decision before update on public.approvals
  for each row execute function public.approvals_enforce_decision();

-- Connected channels. Nothing is connected in Phase 1; the dashboard shows
-- the real state instead of pretending.
create table public.integrations (
  provider        text primary key,
  display_name    text not null,
  status          public.integration_status not null default 'not_connected',
  planned_phase   integer,
  last_synced_at  timestamptz,
  last_error      text,
  last_error_at   timestamptz,
  updated_at      timestamptz not null default now()
);

create trigger integrations_updated_at before update on public.integrations
  for each row execute function public.set_updated_at();

insert into public.integrations (provider, display_name, planned_phase) values
  ('linkedin',     'LinkedIn',                      3),
  ('careers_page', 'Company careers page',          3),
  ('outlook',      'Outlook / Microsoft 365',       4),
  ('calendar',     'Calendar (Microsoft 365)',      4),
  ('whatsapp',     'WhatsApp Business Platform',    4),
  ('chatgpt',      'ChatGPT requirement intake',    3);

-- -----------------------------------------------------------------------------
-- Audit trail (append-only, written by triggers only)
-- -----------------------------------------------------------------------------
create table public.audit_events (
  id           bigint generated always as identity primary key,
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null,        -- insert / update / delete
  entity_type  text not null,        -- table name
  entity_id    uuid,
  changes      jsonb,
  created_at   timestamptz not null default now()
);

create index audit_events_entity_idx on public.audit_events (entity_type, entity_id, created_at desc);
create index audit_events_created_idx on public.audit_events (created_at desc);

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_row jsonb;
  new_row jsonb;
  diff    jsonb := '{}'::jsonb;
  k       text;
  actor   uuid := auth.uid();
begin
  -- Only reference profiles that exist (e.g. SQL editor runs have no user).
  if actor is not null and not exists (select 1 from public.profiles where id = actor) then
    actor := null;
  end if;

  if tg_op = 'INSERT' then
    new_row := to_jsonb(new) - 'parsed_text';
    insert into public.audit_events (actor_id, action, entity_type, entity_id, changes)
    values (actor, 'insert', tg_table_name, (new_row ->> 'id')::uuid, new_row);
    return new;
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    for k in select jsonb_object_keys(new_row) loop
      if k not in ('updated_at', 'parsed_text') and (old_row -> k) is distinct from (new_row -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', old_row -> k, 'to', new_row -> k));
      end if;
    end loop;
    if diff <> '{}'::jsonb then
      insert into public.audit_events (actor_id, action, entity_type, entity_id, changes)
      values (actor, 'update', tg_table_name, (new_row ->> 'id')::uuid, diff);
    end if;
    return new;
  else
    old_row := to_jsonb(old) - 'parsed_text';
    insert into public.audit_events (actor_id, action, entity_type, entity_id, changes)
    values (actor, 'delete', tg_table_name, (old_row ->> 'id')::uuid, old_row);
    return old;
  end if;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'jobs', 'candidates', 'applications', 'documents', 'tasks',
    'interviews', 'offers', 'communications', 'approvals'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function public.audit_row_change()',
      t || '_audit', t
    );
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Row level security
-- -----------------------------------------------------------------------------
alter table public.profiles                  enable row level security;
alter table public.jobs                      enable row level security;
alter table public.job_members               enable row level security;
alter table public.candidates                enable row level security;
alter table public.applications              enable row level security;
alter table public.application_stage_history enable row level security;
alter table public.documents                 enable row level security;
alter table public.tasks                     enable row level security;
alter table public.interviews                enable row level security;
alter table public.offers                    enable row level security;
alter table public.communications            enable row level security;
alter table public.approvals                 enable row level security;
alter table public.integrations              enable row level security;
alter table public.audit_events              enable row level security;

-- Profiles: every active member can see the team list (to assign work);
-- people edit their own name; Owners manage roles (guarded by trigger).
create policy profiles_select on public.profiles for select to authenticated
  using (public.current_app_role() is not null or id = auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_owner on public.profiles for update to authenticated
  using (public.has_role('owner')) with check (public.has_role('owner'));

-- Jobs
create policy jobs_select on public.jobs for select to authenticated
  using (public.can_view_job(id));
create policy jobs_insert on public.jobs for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));
create policy jobs_update on public.jobs for update to authenticated
  using (public.can_edit_job(id)) with check (public.has_role('owner', 'recruiter'));
create policy jobs_delete on public.jobs for delete to authenticated
  using (public.has_role('owner'));

-- Job members: Owners assign people.
create policy job_members_select on public.job_members for select to authenticated
  using (public.can_view_job(job_id));
create policy job_members_write on public.job_members for all to authenticated
  using (public.has_role('owner')) with check (public.has_role('owner'));

-- Candidates: the talent database is shared by the hiring team.
create policy candidates_select on public.candidates for select to authenticated
  using (public.can_view_candidate(id));
create policy candidates_insert on public.candidates for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));
create policy candidates_update on public.candidates for update to authenticated
  using (public.has_role('owner', 'recruiter')) with check (public.has_role('owner', 'recruiter'));
-- Deleting personal data is an Owner action (approval workflow comes later).
create policy candidates_delete on public.candidates for delete to authenticated
  using (public.has_role('owner'));

-- Applications follow the vacancy's permissions. Any recruiter may add a
-- candidate to an open vacancy; moving stages needs edit rights on the job.
create policy applications_select on public.applications for select to authenticated
  using (public.can_view_job(job_id));
create policy applications_insert on public.applications for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));
create policy applications_update on public.applications for update to authenticated
  using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy applications_delete on public.applications for delete to authenticated
  using (public.has_role('owner'));

create policy stage_history_select on public.application_stage_history for select to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id and public.can_view_job(a.job_id)));

-- Documents: viewers do not get resume files.
create policy documents_select on public.documents for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));
create policy documents_insert on public.documents for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));
create policy documents_update on public.documents for update to authenticated
  using (public.has_role('owner', 'recruiter')) with check (public.has_role('owner', 'recruiter'));
create policy documents_delete on public.documents for delete to authenticated
  using (public.has_role('owner'));

-- Tasks
create policy tasks_select on public.tasks for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver') or owner_id = auth.uid());
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.has_role('owner', 'recruiter', 'approver'));
create policy tasks_update on public.tasks for update to authenticated
  using (public.has_role('owner', 'recruiter') or owner_id = auth.uid())
  with check (public.has_role('owner', 'recruiter') or owner_id = auth.uid());
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_role('owner') or created_by = auth.uid());

-- Interviews
create policy interviews_select on public.interviews for select to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id and public.can_view_job(a.job_id)));
create policy interviews_write on public.interviews for all to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id and public.can_edit_job(a.job_id)))
  with check (exists (select 1 from public.applications a where a.id = application_id and public.can_edit_job(a.job_id)));

-- Offers (approval rules enforced by trigger)
create policy offers_select on public.offers for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));
create policy offers_insert on public.offers for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));
create policy offers_update on public.offers for update to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'))
  with check (public.has_role('owner', 'recruiter', 'approver'));

-- Communications
create policy communications_select on public.communications for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));
create policy communications_insert on public.communications for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));

-- Approvals
create policy approvals_select on public.approvals for select to authenticated
  using (public.has_role('owner', 'approver') or requested_by = auth.uid());
create policy approvals_insert on public.approvals for insert to authenticated
  with check (public.has_role('owner', 'recruiter', 'approver') and requested_by = auth.uid());
create policy approvals_update on public.approvals for update to authenticated
  using (public.has_role('owner', 'approver') or (requested_by = auth.uid() and status = 'pending'))
  with check (public.has_role('owner', 'approver') or (requested_by = auth.uid() and status in ('pending', 'cancelled')));

-- Integrations: everyone signed in can see status; only Owners change it.
create policy integrations_select on public.integrations for select to authenticated
  using (public.current_app_role() is not null);
create policy integrations_update on public.integrations for update to authenticated
  using (public.has_role('owner')) with check (public.has_role('owner'));

-- Audit trail: read-only for Owners and Approvers. No write policies, so it
-- can only be written by the security-definer trigger.
create policy audit_events_select on public.audit_events for select to authenticated
  using (public.has_role('owner', 'approver'));

-- -----------------------------------------------------------------------------
-- Private storage for resumes and candidate documents
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'candidate-documents',
  'candidate-documents',
  false,
  10485760, -- 10 MB
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/rtf',
    'text/plain',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do nothing;

create policy "candidate docs: team can read" on storage.objects for select to authenticated
  using (bucket_id = 'candidate-documents' and public.has_role('owner', 'recruiter', 'approver'));
create policy "candidate docs: recruiters can upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'candidate-documents' and public.has_role('owner', 'recruiter'));
create policy "candidate docs: owners can delete" on storage.objects for delete to authenticated
  using (bucket_id = 'candidate-documents' and public.has_role('owner'));
