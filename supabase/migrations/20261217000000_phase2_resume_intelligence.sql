-- =============================================================================
-- Phase 2: Resume intelligence
--   * resume parsing results on documents, with a source label for every
--     candidate field (extracted / confirmed / entered / unknown)
--   * full-text search over profiles and resume text
--   * duplicate suggestions and human-confirmed merges with history
--   * candidate-to-job match results with explanation, strengths and gaps
-- Nothing here rejects a candidate or merges records on its own.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;

-- -----------------------------------------------------------------------------
-- Candidate profile additions
-- -----------------------------------------------------------------------------
alter table public.candidates
  add column summary        text,                          -- short neutral profile summary
  add column work_history   jsonb not null default '[]',   -- [{employer, title, start, end, description}]
  add column field_sources  jsonb not null default '{}',   -- {"email": "resume_extracted", ...}
  add column resume_text    text,                          -- latest resume text, for search
  add column search_vector  tsvector;

create index candidates_search_idx on public.candidates using gin (search_vector);
create index candidates_name_trgm_idx on public.candidates using gin (lower(full_name) extensions.gin_trgm_ops);

-- Keep the search vector up to date. Profile fields weigh more than resume text.
create or replace function public.candidates_search_vector()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.search_vector :=
       setweight(to_tsvector('english', coalesce(new.full_name, '')), 'A')
    || setweight(to_tsvector('english',
         concat_ws(' ', new.current_title, array_to_string(new.skills, ' '), new.department, new.job_family)), 'A')
    || setweight(to_tsvector('english',
         concat_ws(' ', new.location, new.current_employer, new.education, new.summary, new.email)), 'B')
    || setweight(to_tsvector('english', coalesce(left(new.resume_text, 200000), '')), 'C');
  return new;
end;
$$;

create trigger candidates_search_vector before insert or update on public.candidates
  for each row execute function public.candidates_search_vector();

update public.candidates set updated_at = updated_at; -- fill search_vector for existing rows

-- -----------------------------------------------------------------------------
-- Resume parsing results
-- -----------------------------------------------------------------------------
alter table public.documents
  add column parse_status  text not null default 'not_started'
    check (parse_status in ('not_started', 'processing', 'parsed', 'text_only', 'failed', 'unsupported')),
  add column parse_error   text,
  add column parsed_data   jsonb,     -- what the parser returned, including conflicts it did not apply
  add column parse_model   text;      -- model id, or 'text-extraction' when AI is off

-- Keep large or derived values out of the audit trail.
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
  skip    text[] := array['updated_at', 'parsed_text', 'resume_text', 'search_vector', 'parsed_data'];
begin
  if actor is not null and not exists (select 1 from public.profiles where id = actor) then
    actor := null;
  end if;

  if tg_op = 'INSERT' then
    new_row := to_jsonb(new) - skip;
    insert into public.audit_events (actor_id, action, entity_type, entity_id, changes)
    values (actor, 'insert', tg_table_name, (new_row ->> 'id')::uuid, new_row);
    return new;
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    for k in select jsonb_object_keys(new_row) loop
      if not (k = any (skip)) and (old_row -> k) is distinct from (new_row -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', old_row -> k, 'to', new_row -> k));
      end if;
    end loop;
    if diff <> '{}'::jsonb then
      insert into public.audit_events (actor_id, action, entity_type, entity_id, changes)
      values (actor, 'update', tg_table_name, (new_row ->> 'id')::uuid, diff);
    end if;
    return new;
  else
    old_row := to_jsonb(old) - skip;
    insert into public.audit_events (actor_id, action, entity_type, entity_id, changes)
    values (actor, 'delete', tg_table_name, (old_row ->> 'id')::uuid, old_row);
    return old;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Duplicate suggestions
-- -----------------------------------------------------------------------------
create type public.duplicate_status as enum ('open', 'merged', 'dismissed');

create table public.candidate_duplicates (
  id             uuid primary key default gen_random_uuid(),
  candidate_a    uuid not null references public.candidates (id) on delete cascade,
  candidate_b    uuid not null references public.candidates (id) on delete cascade,
  reasons        text[] not null default '{}',
  confidence     numeric(3, 2) not null check (confidence between 0 and 1),
  status         public.duplicate_status not null default 'open',
  decided_by     uuid references public.profiles (id) on delete set null,
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint candidate_duplicates_ordered check (candidate_a < candidate_b),
  unique (candidate_a, candidate_b)
);

create index candidate_duplicates_status_idx on public.candidate_duplicates (status, confidence desc);
create index candidate_duplicates_b_idx on public.candidate_duplicates (candidate_b);
create trigger candidate_duplicates_updated_at before update on public.candidate_duplicates
  for each row execute function public.set_updated_at();

create or replace function public.normalize_phone(p text)
returns text
language sql
immutable
as $$
  select case when length(d) >= 8 then right(d, 10) end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x;
$$;

-- Find likely duplicates of one candidate and record them as open suggestions.
-- Pairs a person already dismissed stay dismissed.
create or replace function public.detect_candidate_duplicates(p_candidate uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  me     public.candidates;
  n_found integer := 0;
  r      record;
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can check for duplicates';
  end if;
  select * into me from public.candidates where id = p_candidate;
  if not found then
    return 0;
  end if;

  for r in
    select c.id,
           array_remove(array[
             case when me.email is not null and lower(trim(c.email)) = lower(trim(me.email)) then 'Same email address' end,
             case when public.normalize_phone(me.phone) is not null
                   and public.normalize_phone(c.phone) = public.normalize_phone(me.phone) then 'Same phone number' end,
             case when extensions.similarity(lower(c.full_name), lower(me.full_name)) >= 0.75 then 'Similar name' end,
             case when me.current_employer is not null and lower(c.current_employer) = lower(me.current_employer) then 'Same current employer' end,
             case when me.location is not null and lower(c.location) = lower(me.location) then 'Same location' end
           ], null) as reasons,
           (me.email is not null and lower(trim(c.email)) = lower(trim(me.email))) as same_email,
           (public.normalize_phone(me.phone) is not null
             and public.normalize_phone(c.phone) = public.normalize_phone(me.phone)) as same_phone,
           extensions.similarity(lower(c.full_name), lower(me.full_name)) as name_sim
    from public.candidates c
    where c.id <> me.id
      and (
        (me.email is not null and lower(trim(c.email)) = lower(trim(me.email)))
        or (public.normalize_phone(me.phone) is not null and public.normalize_phone(c.phone) = public.normalize_phone(me.phone))
        or (lower(c.full_name) operator(extensions.%) lower(me.full_name)
            and extensions.similarity(lower(c.full_name), lower(me.full_name)) >= 0.75
            and (lower(c.current_employer) = lower(me.current_employer)
                 or lower(c.location) = lower(me.location)
                 or cardinality(array(select unnest(c.skills) intersect select unnest(me.skills))) >= 3))
      )
  loop
    insert into public.candidate_duplicates (candidate_a, candidate_b, reasons, confidence)
    values (
      least(me.id, r.id), greatest(me.id, r.id), r.reasons,
      least(0.99, case
        when r.same_email and r.same_phone then 0.99
        when r.same_email or r.same_phone then 0.85 + case when r.name_sim >= 0.75 then 0.1 else 0 end
        else 0.5 + (r.name_sim - 0.75)
      end)
    )
    on conflict (candidate_a, candidate_b) do update
      set reasons = excluded.reasons, confidence = excluded.confidence
      where public.candidate_duplicates.status = 'open';
    n_found := n_found + 1;
  end loop;
  return n_found;
end;
$$;

-- -----------------------------------------------------------------------------
-- Merges (always started by a person; the removed record is kept as a snapshot)
-- -----------------------------------------------------------------------------
create table public.candidate_merges (
  id                uuid primary key default gen_random_uuid(),
  kept_id           uuid references public.candidates (id) on delete set null,
  removed_id        uuid not null,
  removed_snapshot  jsonb not null,
  fields_taken      text[] not null default '{}',
  note              text,
  merged_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  merged_at         timestamptz not null default now()
);
create index candidate_merges_kept_idx on public.candidate_merges (kept_id, merged_at desc);

create or replace function public.merge_candidates(
  p_keep uuid,
  p_remove uuid,
  p_take_fields text[] default '{}',
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  k        public.candidates;
  r        public.candidates;
  allowed  text[] := array[
    'full_name', 'email', 'phone', 'location', 'current_title', 'current_employer',
    'total_experience_years', 'education', 'department', 'job_family', 'summary',
    'current_ctc', 'expected_ctc', 'notice_period_days', 'available_from', 'work_history'];
  take     text[];
  snapshot jsonb;
  merge_id uuid;
  f        text;
  sources  jsonb;
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can merge candidates';
  end if;
  if p_keep = p_remove then
    raise exception 'Choose two different candidates';
  end if;

  select * into k from public.candidates where id = p_keep for update;
  select * into r from public.candidates where id = p_remove for update;
  if k.id is null or r.id is null then
    raise exception 'Candidate not found';
  end if;

  take := array(select unnest(coalesce(p_take_fields, '{}')) intersect select unnest(allowed));

  snapshot := jsonb_build_object(
    'candidate', to_jsonb(r) - array['search_vector', 'resume_text'],
    'applications', coalesce((select jsonb_agg(to_jsonb(a)) from public.applications a where a.candidate_id = r.id), '[]'),
    'documents', coalesce((select jsonb_agg(to_jsonb(d) - 'parsed_text' - 'parsed_data') from public.documents d where d.candidate_id = r.id), '[]')
  );

  -- Chosen field values move across, with their source labels.
  sources := k.field_sources;
  foreach f in array take loop
    sources := case when r.field_sources ? f then sources || jsonb_build_object(f, r.field_sources -> f) else sources - f end;
  end loop;
  if 'current_ctc' = any (take) or 'expected_ctc' = any (take) then
    k.ctc_source := r.ctc_source; k.ctc_currency := r.ctc_currency; k.ctc_unit := r.ctc_unit;
  end if;
  if 'notice_period_days' = any (take) then
    k.notice_source := r.notice_source;
  end if;

  update public.candidates c set
    full_name              = case when 'full_name' = any (take) then r.full_name else k.full_name end,
    email                  = case when 'email' = any (take) then r.email else coalesce(k.email, r.email) end,
    phone                  = case when 'phone' = any (take) then r.phone else coalesce(k.phone, r.phone) end,
    location               = case when 'location' = any (take) then r.location else coalesce(k.location, r.location) end,
    current_title          = case when 'current_title' = any (take) then r.current_title else coalesce(k.current_title, r.current_title) end,
    current_employer       = case when 'current_employer' = any (take) then r.current_employer else coalesce(k.current_employer, r.current_employer) end,
    total_experience_years = case when 'total_experience_years' = any (take) then r.total_experience_years else coalesce(k.total_experience_years, r.total_experience_years) end,
    education              = case when 'education' = any (take) then r.education else coalesce(k.education, r.education) end,
    department             = case when 'department' = any (take) then r.department else coalesce(k.department, r.department) end,
    job_family             = case when 'job_family' = any (take) then r.job_family else coalesce(k.job_family, r.job_family) end,
    summary                = case when 'summary' = any (take) then r.summary else coalesce(k.summary, r.summary) end,
    current_ctc            = case when 'current_ctc' = any (take) then r.current_ctc else k.current_ctc end,
    expected_ctc           = case when 'expected_ctc' = any (take) then r.expected_ctc else k.expected_ctc end,
    ctc_source             = k.ctc_source,
    ctc_currency           = k.ctc_currency,
    ctc_unit               = k.ctc_unit,
    notice_period_days     = case when 'notice_period_days' = any (take) then r.notice_period_days else k.notice_period_days end,
    notice_source          = k.notice_source,
    available_from         = case when 'available_from' = any (take) then r.available_from else coalesce(k.available_from, r.available_from) end,
    work_history           = case when 'work_history' = any (take) or k.work_history = '[]'::jsonb then r.work_history else k.work_history end,
    skills                 = array(select distinct s from unnest(k.skills || r.skills) s order by s),
    resume_text            = coalesce(k.resume_text, r.resume_text),
    field_sources          = sources,
    notes                  = nullif(concat_ws(E'\n\n', k.notes,
                               case when r.notes is not null then 'From merged record: ' || r.notes end), ''),
    retention_until        = greatest(k.retention_until, r.retention_until),
    consent_status         = case when 'withdrawn' in (k.consent_status::text, r.consent_status::text) then 'withdrawn'::public.consent_status
                                  else k.consent_status end
  where c.id = k.id;

  -- Applications: move them, unless the kept record is already in that pipeline
  -- (the removed one's copy stays in the snapshot).
  delete from public.applications a
  where a.candidate_id = r.id
    and exists (select 1 from public.applications b where b.candidate_id = k.id and b.job_id = a.job_id);
  update public.applications set candidate_id = k.id where candidate_id = r.id;
  update public.documents set candidate_id = k.id where candidate_id = r.id;
  update public.tasks set candidate_id = k.id where candidate_id = r.id;
  update public.communications set candidate_id = k.id where candidate_id = r.id;
  delete from public.candidate_job_matches where candidate_id = r.id;

  update public.candidate_duplicates
     set status = 'merged', decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where candidate_a = least(k.id, r.id) and candidate_b = greatest(k.id, r.id);

  insert into public.candidate_merges (kept_id, removed_id, removed_snapshot, fields_taken, note)
  values (k.id, r.id, snapshot, take, p_note)
  returning id into merge_id;

  delete from public.candidates where id = r.id;
  return merge_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Candidate-to-job matching results
-- -----------------------------------------------------------------------------
create table public.candidate_job_matches (
  id                   uuid primary key default gen_random_uuid(),
  candidate_id         uuid not null references public.candidates (id) on delete cascade,
  job_id               uuid not null references public.jobs (id) on delete cascade,
  score                integer not null check (score between 0 and 100),
  fit                  text not null check (fit in ('strong', 'good', 'partial', 'weak')),
  summary              text not null,
  strengths            jsonb not null default '[]',   -- [{point, evidence}]
  gaps                 jsonb not null default '[]',   -- [{point, evidence}]
  missing_information  text[] not null default '{}',
  concerns             text[] not null default '{}',
  requirement_checks   jsonb not null default '[]',   -- [{requirement, status, evidence}]
  method               text not null check (method in ('ai', 'rules')),
  model                text,
  created_by           uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (candidate_id, job_id)
);

create index candidate_job_matches_job_idx on public.candidate_job_matches (job_id, score desc);
create trigger candidate_job_matches_updated_at before update on public.candidate_job_matches
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Audit and access rules
-- -----------------------------------------------------------------------------
create trigger candidate_duplicates_audit after insert or update or delete on public.candidate_duplicates
  for each row execute function public.audit_row_change();
create trigger candidate_merges_audit after insert or update or delete on public.candidate_merges
  for each row execute function public.audit_row_change();

alter table public.candidate_duplicates  enable row level security;
alter table public.candidate_merges      enable row level security;
alter table public.candidate_job_matches enable row level security;

create policy candidate_duplicates_select on public.candidate_duplicates for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));
-- Dismissing a suggestion; merging goes through merge_candidates().
create policy candidate_duplicates_update on public.candidate_duplicates for update to authenticated
  using (public.has_role('owner', 'recruiter')) with check (public.has_role('owner', 'recruiter'));

create policy candidate_merges_select on public.candidate_merges for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));

create policy candidate_job_matches_select on public.candidate_job_matches for select to authenticated
  using (public.can_view_job(job_id) and public.can_view_candidate(candidate_id));
create policy candidate_job_matches_write on public.candidate_job_matches for all to authenticated
  using (public.has_role('owner', 'recruiter')) with check (public.has_role('owner', 'recruiter'));

revoke execute on function public.merge_candidates(uuid, uuid, text[], text) from public, anon;
revoke execute on function public.detect_candidate_duplicates(uuid) from public, anon;
grant execute on function public.merge_candidates(uuid, uuid, text[], text) to authenticated;
grant execute on function public.detect_candidate_duplicates(uuid) to authenticated;
