-- =============================================================================
-- Phase 3: Job & lead automation
--   * requirement intake: the original text, AI/rules flags and a short job
--     reference code (used in email subjects and careers links)
--   * job posts per platform (careers page, LinkedIn, job portals) with copy,
--     audience, duration and cost; publishing rules enforced here:
--       - paid posts need an approved spend request
--       - free posts need an Owner, or the Owner's pre-approval in Settings
--   * incoming leads queue (Outlook email and careers page applications)
--   * a public careers page and apply form, through narrow functions only
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Jobs: reference code and intake record
-- -----------------------------------------------------------------------------
alter table public.jobs
  add column reference_code   text,
  add column requirement_text text,                       -- what the person typed
  add column intake_flags     jsonb not null default '[]', -- [{type, field, message}]
  add column intake_method    text check (intake_method in ('ai', 'rules'));

-- Short, readable and unambiguous (no 0/O, 1/I/L), e.g. J-7KQ3M.
create or replace function public.new_job_reference()
returns text
language plpgsql
set search_path = public
as $$
declare
  code text;
begin
  loop
    code := 'J-' || (
      select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
      from generate_series(1, 5)
    );
    exit when not exists (select 1 from public.jobs where reference_code = code);
  end loop;
  return code;
end;
$$;

create or replace function public.jobs_set_reference()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.reference_code is null then
    new.reference_code := public.new_job_reference();
  end if;
  return new;
end;
$$;

create trigger jobs_set_reference before insert on public.jobs
  for each row execute function public.jobs_set_reference();

update public.jobs set reference_code = public.new_job_reference() where reference_code is null;
alter table public.jobs alter column reference_code set not null;
create unique index jobs_reference_code_idx on public.jobs (reference_code);

-- -----------------------------------------------------------------------------
-- Workspace settings (one row)
-- -----------------------------------------------------------------------------
create table public.app_settings (
  id                      uuid primary key default gen_random_uuid(),
  singleton               boolean not null default true unique check (singleton),
  company_name            text,
  careers_intro           text,
  -- Brief section 13: a free post may be published without a separate
  -- approval only when the Owner has pre-approved free posting.
  free_posts_preapproved  boolean not null default false,
  updated_by              uuid references public.profiles (id) on delete set null,
  updated_at              timestamptz not null default now()
);
insert into public.app_settings default values;

create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();
create trigger app_settings_audit after insert or update or delete on public.app_settings
  for each row execute function public.audit_row_change();

-- -----------------------------------------------------------------------------
-- Job posts
-- -----------------------------------------------------------------------------
create type public.posting_channel as enum ('careers_page', 'linkedin', 'job_portal');
create type public.posting_status as enum (
  'draft', 'pending_approval', 'approved', 'published', 'unpublished', 'failed'
);

create table public.job_postings (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.jobs (id) on delete cascade,
  channel         public.posting_channel not null,
  platform_name   text,                 -- e.g. Naukri, Indeed (job portals)
  title           text not null check (length(trim(title)) > 0),
  body            text not null default '',
  audience        text,                 -- audience / targeting settings, as text
  duration_days   integer check (duration_days between 1 and 365),
  is_paid         boolean not null default false,
  estimated_cost  numeric(12, 2) check (estimated_cost >= 0),
  cost_currency   text not null default 'INR',
  cost_notes      text,                 -- where the cost figure came from
  publish_method  text not null default 'manual' check (publish_method in ('direct', 'manual')),
  status          public.posting_status not null default 'draft',
  approval_id     uuid references public.approvals (id) on delete set null,
  external_url    text,
  published_at    timestamptz,
  published_by    uuid references public.profiles (id) on delete set null,
  expires_at      timestamptz,
  last_error      text,
  generated_by    text not null default 'manual' check (generated_by in ('ai', 'template', 'manual')),
  model           text,
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint job_postings_paid_cost check (not is_paid or estimated_cost is not null)
);

create unique index job_postings_channel_idx on public.job_postings (job_id, channel, coalesce(lower(platform_name), ''));
create index job_postings_status_idx on public.job_postings (channel, status);

create trigger job_postings_updated_at before update on public.job_postings
  for each row execute function public.set_updated_at();

create or replace function public.job_postings_enforce()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  appr      public.approvals;
  preapproved boolean;
begin
  -- Changing a post that is waiting for, or has, approval needs a new approval:
  -- the approver approved this exact copy and cost.
  if tg_op = 'UPDATE' and old.status in ('pending_approval', 'approved') and new.status = old.status
     and (new.title, new.body, new.is_paid, new.estimated_cost, new.duration_days, new.audience, new.platform_name)
         is distinct from (old.title, old.body, old.is_paid, old.estimated_cost, old.duration_days, old.audience, old.platform_name) then
    -- (job_postings_release_approval cancels a pending request after this update.)
    new.status := 'draft';
    new.approval_id := null;
  end if;

  if new.approval_id is not null then
    select * into appr from public.approvals where id = new.approval_id;
    if appr.entity_type is distinct from 'job_posting' or appr.entity_id is distinct from new.id then
      raise exception 'That approval belongs to a different record';
    end if;
  end if;

  if new.status = 'pending_approval' and (tg_op = 'INSERT' or old.status is distinct from 'pending_approval') then
    if appr.id is null or appr.status <> 'pending' then
      raise exception 'Request approval through the approvals queue';
    end if;
  end if;

  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    if appr.id is null or appr.status <> 'approved' then
      raise exception 'Only an Owner or Approver can approve a post, from the approvals queue';
    end if;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if auth.uid() is not null and not public.has_role('owner', 'recruiter') then
      raise exception 'Only Owners and Recruiters can publish posts';
    end if;
    if new.is_paid then
      if appr.id is null or appr.status <> 'approved' then
        raise exception 'Paid posts need an approved spend request before publishing';
      end if;
    elsif auth.uid() is not null and not public.has_role('owner') then
      select free_posts_preapproved into preapproved from public.app_settings limit 1;
      if not coalesce(preapproved, false) and (appr.id is null or appr.status <> 'approved') then
        raise exception 'Publishing needs Owner approval (or the Owner can pre-approve free posts in Settings)';
      end if;
    end if;
    new.published_at := now();
    new.published_by := coalesce(auth.uid(), new.published_by);
    new.expires_at := case when new.duration_days is not null then now() + make_interval(days => new.duration_days) end;
    new.last_error := null;
  end if;

  -- Taking a paid post down ends that spend approval; publishing again needs a new one.
  if tg_op = 'UPDATE' and new.status = 'unpublished' and old.status is distinct from 'unpublished' and new.is_paid then
    new.approval_id := null;
  end if;
  return new;
end;
$$;

create trigger job_postings_enforce before insert or update on public.job_postings
  for each row execute function public.job_postings_enforce();

-- A post that drops its pending request (it was edited) withdraws that request.
create or replace function public.job_postings_release_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.approval_id is not null and new.approval_id is null then
    update public.approvals
       set status = 'cancelled', decision_note = 'The post was changed after this request'
     where id = old.approval_id and status = 'pending';
  end if;
  return new;
end;
$$;

create trigger job_postings_release_approval after update on public.job_postings
  for each row execute function public.job_postings_release_approval();
create trigger job_postings_audit after insert or update or delete on public.job_postings
  for each row execute function public.audit_row_change();

-- A decision in the approvals queue moves the post along.
create or replace function public.approvals_sync_posting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.entity_type = 'job_posting' and new.status is distinct from old.status then
    if new.status = 'approved' then
      update public.job_postings set status = 'approved'
       where id = new.entity_id and approval_id = new.id and status = 'pending_approval';
    elsif new.status in ('rejected', 'cancelled') then
      update public.job_postings
         set status = 'draft', approval_id = null,
             last_error = case when new.status = 'rejected'
                               then 'Approval declined' || coalesce(': ' || new.decision_note, '') end
       where id = new.entity_id and approval_id = new.id and status in ('pending_approval', 'approved');
    end if;
  end if;
  return new;
end;
$$;

create trigger approvals_sync_posting after update on public.approvals
  for each row execute function public.approvals_sync_posting();

-- -----------------------------------------------------------------------------
-- Integrations: connection details (never secrets) and the inbound queue
-- -----------------------------------------------------------------------------
alter table public.integrations
  add column config        jsonb not null default '{}',  -- e.g. {"mailbox": "careers@…"}; secrets stay in env vars
  add column connected_at  timestamptz,
  add column notes         text;

update public.integrations set planned_phase = 3 where provider = 'outlook';
update public.integrations
   set status = 'connected', connected_at = now(), notes = 'Built into this dashboard: published posts appear at /careers.'
 where provider = 'careers_page';
update public.integrations
   set notes = 'Posting through the LinkedIn API needs LinkedIn partner approval. Until then posts are prepared here and placed by hand with guided steps.'
 where provider = 'linkedin';

-- Owners and Recruiters record sync results without broader rights on integrations.
create or replace function public.record_integration_status(
  p_provider text,
  p_status public.integration_status,
  p_error text default null,
  p_synced boolean default false,
  p_config jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can update integration status';
  end if;
  update public.integrations set
    status         = p_status,
    last_error     = p_error,
    last_error_at  = case when p_error is not null then now() else last_error_at end,
    last_synced_at = case when p_synced then now() else last_synced_at end,
    connected_at   = case when p_status = 'connected' then coalesce(connected_at, now()) else connected_at end,
    config         = case when p_config is not null then config || p_config else config end
  where provider = p_provider;
end;
$$;

create type public.inbound_status as enum ('new', 'processed', 'needs_review', 'ignored', 'failed');

create table public.inbound_messages (
  id                   uuid primary key default gen_random_uuid(),
  provider             text not null check (provider in ('outlook', 'careers_page', 'manual')),
  external_id          text not null,      -- Graph message id, or a generated id
  internet_message_id  text,
  from_email           text,
  from_name            text,
  subject              text,
  body_preview         text,
  received_at          timestamptz not null default now(),
  has_attachments      boolean not null default false,
  attachment_names     text[] not null default '{}',
  job_id               uuid references public.jobs (id) on delete set null,
  job_match_reason     text,               -- why it was linked to that vacancy
  candidate_id         uuid references public.candidates (id) on delete set null,
  application_id       uuid references public.applications (id) on delete set null,
  document_ids         uuid[] not null default '{}',
  status               public.inbound_status not null default 'new',
  status_note          text,
  processed_at         timestamptz,
  attempts             integer not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (provider, external_id)
);

create index inbound_messages_status_idx on public.inbound_messages (status, received_at desc);
create index inbound_messages_job_idx on public.inbound_messages (job_id);
create index inbound_messages_from_idx on public.inbound_messages (lower(from_email), created_at desc);

create trigger inbound_messages_updated_at before update on public.inbound_messages
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Access rules
-- -----------------------------------------------------------------------------
alter table public.app_settings     enable row level security;
alter table public.job_postings     enable row level security;
alter table public.inbound_messages enable row level security;

create policy app_settings_select on public.app_settings for select to authenticated
  using (public.current_app_role() is not null);
create policy app_settings_update on public.app_settings for update to authenticated
  using (public.has_role('owner')) with check (public.has_role('owner'));

create policy job_postings_select on public.job_postings for select to authenticated
  using (public.can_view_job(job_id));
create policy job_postings_insert on public.job_postings for insert to authenticated
  with check (public.can_edit_job(job_id));
create policy job_postings_update on public.job_postings for update to authenticated
  using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy job_postings_delete on public.job_postings for delete to authenticated
  using (public.can_edit_job(job_id) and status <> 'published');

create policy inbound_messages_select on public.inbound_messages for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));
create policy inbound_messages_insert on public.inbound_messages for insert to authenticated
  with check (public.has_role('owner', 'recruiter'));
create policy inbound_messages_update on public.inbound_messages for update to authenticated
  using (public.has_role('owner', 'recruiter')) with check (public.has_role('owner', 'recruiter'));

-- -----------------------------------------------------------------------------
-- Public careers page: read published posts and apply. Visitors get these
-- functions only, never the tables.
-- -----------------------------------------------------------------------------
create or replace function public.careers_company()
returns table (company_name text, careers_intro text)
language sql
stable
security definer
set search_path = public
as $$
  select company_name, careers_intro from public.app_settings limit 1;
$$;

create or replace function public.careers_jobs()
returns table (
  reference_code text, title text, department text, location text,
  work_arrangement public.work_arrangement, employment_type public.employment_type,
  experience_min numeric, experience_max numeric,
  salary_min numeric, salary_max numeric, salary_currency text, salary_unit public.salary_unit,
  post_title text, body text, published_at timestamptz, expires_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select j.reference_code, j.title, j.department, j.location, j.work_arrangement, j.employment_type,
         j.experience_min, j.experience_max, j.salary_min, j.salary_max, j.salary_currency, j.salary_unit,
         p.title, p.body, p.published_at, p.expires_at
  from public.job_postings p
  join public.jobs j on j.id = p.job_id
  where p.channel = 'careers_page'
    and p.status = 'published'
    and (p.expires_at is null or p.expires_at > now())
    and j.status = 'open'
  order by p.published_at desc;
$$;

create or replace function public.submit_careers_application(
  p_reference_code  text,
  p_full_name       text,
  p_email           text,
  p_phone           text,
  p_location        text,
  p_experience      numeric,
  p_notice_days     integer,
  p_expected_ctc    numeric,
  p_message         text,
  p_consent         boolean,
  p_file_path       text,
  p_file_name       text,
  p_mime_type       text,
  p_size_bytes      bigint
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  j        public.jobs;
  cand_id  uuid;
  app_id   uuid;
  doc_id   uuid;
  v_email  text := lower(trim(p_email));
  v_name   text := trim(p_full_name);
  sources  jsonb;
begin
  select jb.* into j
  from public.jobs jb
  join public.job_postings p on p.job_id = jb.id
  where jb.reference_code = upper(trim(p_reference_code))
    and jb.status = 'open'
    and p.channel = 'careers_page' and p.status = 'published'
    and (p.expires_at is null or p.expires_at > now())
  limit 1;
  if j.id is null then
    raise exception 'This vacancy is not accepting applications';
  end if;

  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Please enter your full name';
  end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    raise exception 'Please enter a valid email address';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'Please agree to the privacy notice to apply';
  end if;
  if p_experience is not null and (p_experience < 0 or p_experience > 60) then
    raise exception 'Please check years of experience';
  end if;
  if p_expected_ctc is not null and (p_expected_ctc < 0 or p_expected_ctc > 100000) then
    raise exception 'Please check expected salary';
  end if;
  if p_notice_days is not null and (p_notice_days < 0 or p_notice_days > 365) then
    raise exception 'Please check notice period';
  end if;

  -- Basic abuse limits.
  if (select count(*) from public.inbound_messages
       where provider = 'careers_page' and lower(from_email) = v_email and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Too many applications from this email today. Please try again tomorrow.';
  end if;
  if (select count(*) from public.inbound_messages
       where provider = 'careers_page' and created_at > now() - interval '1 hour') >= 300 then
    raise exception 'We are receiving a lot of applications. Please try again in a little while.';
  end if;

  if p_file_path is not null then
    if p_file_path !~ '^careers/[0-9a-f-]{36}/[^/]+$'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'candidate-documents' and o.name = p_file_path)
       or exists (select 1 from public.documents d where d.storage_path = p_file_path) then
      raise exception 'The resume upload could not be found. Please attach it again.';
    end if;
  end if;

  -- Same email as an existing profile: add to that profile (a person reviews
  -- any differences), never overwrite what is stored.
  select id into cand_id from public.candidates where lower(trim(candidates.email)) = v_email order by created_at limit 1;

  if cand_id is null then
    sources := jsonb_strip_nulls(jsonb_build_object(
      'full_name', 'candidate_confirmed',
      'email', 'candidate_confirmed',
      'phone', case when nullif(trim(p_phone), '') is not null then 'candidate_confirmed' end,
      'location', case when nullif(trim(p_location), '') is not null then 'candidate_confirmed' end,
      'total_experience_years', case when p_experience is not null then 'candidate_confirmed' end
    ));
    insert into public.candidates (
      full_name, email, phone, location, total_experience_years,
      expected_ctc, ctc_source, notice_period_days, notice_source,
      source, source_detail, consent_status, consent_recorded_at, legal_basis, field_sources, created_by
    ) values (
      v_name, v_email, left(nullif(trim(p_phone), ''), 40), left(nullif(trim(p_location), ''), 120), p_experience,
      p_expected_ctc, case when p_expected_ctc is not null then 'candidate_confirmed'::public.value_source else 'unknown' end,
      p_notice_days, case when p_notice_days is not null then 'candidate_confirmed'::public.value_source else 'unknown' end,
      'careers_page', left('Applied for ' || j.title || ' (' || j.reference_code || ')', 300),
      'granted', now(), 'Consent given on the careers application form', sources, null
    )
    returning id into cand_id;
  else
    update public.candidates set
      consent_status = 'granted',
      consent_recorded_at = now(),
      legal_basis = 'Consent given on the careers application form',
      phone = coalesce(phone, left(nullif(trim(p_phone), ''), 40)),
      location = coalesce(location, left(nullif(trim(p_location), ''), 120))
    where id = cand_id;
  end if;

  insert into public.applications (candidate_id, job_id, source, created_by)
  values (cand_id, j.id, 'careers_page', null)
  on conflict (candidate_id, job_id) do nothing
  returning id into app_id;
  if app_id is null then
    select id into app_id from public.applications where candidate_id = cand_id and job_id = j.id;
  end if;

  if p_file_path is not null then
    insert into public.documents (candidate_id, job_id, application_id, kind, storage_path, file_name, mime_type, size_bytes, source, uploaded_by)
    values (cand_id, j.id, app_id, 'resume', p_file_path, left(coalesce(nullif(trim(p_file_name), ''), 'resume'), 255),
            left(p_mime_type, 120), least(greatest(coalesce(p_size_bytes, 0), 0), 10485760), 'careers_page', null)
    returning id into doc_id;
  end if;

  insert into public.inbound_messages (
    provider, external_id, from_email, from_name, subject, body_preview, has_attachments, attachment_names,
    job_id, job_match_reason, candidate_id, application_id, document_ids, status
  ) values (
    'careers_page', gen_random_uuid()::text, v_email, v_name, 'Application: ' || j.title,
    left(nullif(trim(p_message), ''), 2000), doc_id is not null,
    case when doc_id is not null then array[left(coalesce(p_file_name, 'resume'), 255)] else '{}' end,
    j.id, 'Applied on the careers page', cand_id, app_id,
    case when doc_id is not null then array[doc_id] else '{}' end, 'new'
  );

  insert into public.tasks (title, reason, owner_id, job_id, candidate_id, application_id, priority, due_date, trigger, created_by)
  values (
    left('Review application: ' || v_name, 200),
    'New application for ' || j.title || ' from the careers page',
    j.owner_id, j.id, cand_id, app_id, 'medium', current_date + 1, 'new_application', null
  );

  return 'received';
end;
$$;

-- Applicants upload their resume straight to private storage, into careers/
-- only. They cannot read, list or replace files.
create policy "candidate docs: careers applicants can upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'candidate-documents' and (storage.foldername(name))[1] = 'careers');

-- -----------------------------------------------------------------------------
-- Function access
-- -----------------------------------------------------------------------------
revoke execute on function public.new_job_reference() from public, anon;
revoke execute on function public.record_integration_status(text, public.integration_status, text, boolean, jsonb) from public, anon;
grant execute on function public.record_integration_status(text, public.integration_status, text, boolean, jsonb) to authenticated;

revoke execute on function public.careers_company() from public;
revoke execute on function public.careers_jobs() from public;
revoke execute on function public.submit_careers_application(text, text, text, text, text, numeric, integer, numeric, text, boolean, text, text, text, bigint) from public;
grant execute on function public.careers_company() to anon, authenticated;
grant execute on function public.careers_jobs() to anon, authenticated;
grant execute on function public.submit_careers_application(text, text, text, text, text, numeric, integer, numeric, text, boolean, text, text, text, bigint) to anon, authenticated;
