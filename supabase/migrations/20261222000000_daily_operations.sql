-- =============================================================================
-- Phase 4: daily operations
--
--  * Task engine: hiring events open and close tasks by themselves (new
--    application, shortlist, interview booked, feedback due, selection
--    approval, follow-up due, candidate replied). Each automatic task has a
--    unique key, so running the engine twice never makes a duplicate, and
--    each says why it exists. Time-based checks run in refresh_daily_tasks(),
--    which the app calls when Today's Tasks, Follow-ups or the Overview opens.
--  * Follow-ups: last contact, next follow-up date and next action on each
--    application; candidate opt-out, enforced by the database for outbound
--    messages; approved message templates.
--  * Communications: linked to the application, with the full message body.
--  * Interviews: Outlook calendar event, invitation, structured scorecard,
--    recommendation and who gave the feedback.
--
-- Nothing here sends anything. Messages and invitations leave only when a
-- person presses Send after reviewing them.
-- =============================================================================

-- India day for "today" (the business runs on IST).
create or replace function public.ist_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

-- -----------------------------------------------------------------------------
-- Columns
-- -----------------------------------------------------------------------------
alter table public.tasks
  add column auto_key        text,
  add column interview_id    uuid references public.interviews (id) on delete cascade,
  add column closed_note     text,
  add column acknowledged_at timestamptz;
create unique index tasks_auto_key_idx on public.tasks (auto_key);
create index tasks_application_idx on public.tasks (application_id) where status in ('open', 'in_progress');

alter table public.applications
  add column last_contact_at   timestamptz,
  add column last_reply_at     timestamptz,
  add column next_follow_up_on date,
  add column next_action       text,
  -- Messages sent since the candidate last replied. After two, the app stops
  -- suggesting another message and asks a person to call or decide instead.
  add column unanswered_count  integer not null default 0;
create index applications_follow_up_idx on public.applications (next_follow_up_on) where next_follow_up_on is not null;

alter table public.candidates
  add column contact_opt_out boolean not null default false,
  add column opted_out_at    timestamptz,
  add column opt_out_reason  text;

alter table public.communications
  add column application_id uuid references public.applications (id) on delete set null,
  add column body           text,
  add column to_address     text,
  add column sent_via       text not null default 'manual' check (sent_via in ('manual', 'outlook', 'import')),
  add column conversation_id text;
create index communications_conversation_idx on public.communications (conversation_id) where conversation_id is not null;
create index communications_occurred_idx on public.communications (occurred_at desc);

alter table public.interviews
  add column interviewers            text,
  add column calendar_event_id       text,
  add column calendar_web_link       text,
  add column invite_sent_at          timestamptz,
  add column recommendation          text check (recommendation in ('strong_yes', 'yes', 'undecided', 'no', 'strong_no')),
  add column feedback_submitted_at   timestamptz,
  add column feedback_by             uuid references public.profiles (id) on delete set null,
  add column status_reason           text,
  add constraint interviews_time_order check (scheduled_end is null or scheduled_start is null or scheduled_end > scheduled_start);

alter table public.app_settings
  add column follow_up_after_days integer not null default 3 check (follow_up_after_days between 1 and 30),
  add column feedback_due_hours   integer not null default 24 check (feedback_due_hours between 1 and 168);

-- -----------------------------------------------------------------------------
-- Message templates
-- -----------------------------------------------------------------------------
create table public.message_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  purpose     text not null default 'follow_up' check (purpose in ('first_contact', 'follow_up', 'interview', 'other')),
  channel     public.comm_channel not null default 'email',
  subject     text,
  body        text not null check (length(trim(body)) > 0),
  is_active   boolean not null default true,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger message_templates_updated_at before update on public.message_templates
  for each row execute function public.set_updated_at();
create trigger message_templates_audit after insert or update or delete on public.message_templates
  for each row execute function public.audit_row_change();
alter table public.message_templates enable row level security;
create policy message_templates_select on public.message_templates for select to authenticated
  using (public.has_role('owner', 'recruiter', 'approver'));
create policy message_templates_write on public.message_templates for all to authenticated
  using (public.has_role('owner', 'recruiter')) with check (public.has_role('owner', 'recruiter'));

insert into public.message_templates (name, purpose, channel, subject, body, created_by) values
  ('First contact', 'first_contact', 'email', 'Your application for {{job_title}}',
   E'Hi {{first_name}},\n\nThank you for applying for the {{job_title}} role at {{company}}. Your profile looks relevant and I would like to set up a short call to understand your experience and expectations.\n\nCould you share two or three times that suit you this week, along with your current notice period?\n\nIf you would rather not be contacted about this role, just reply and let me know.\n\nRegards,\n{{recruiter_name}}', null),
  ('Gentle follow-up', 'follow_up', 'email', 'Re: Your application for {{job_title}}',
   E'Hi {{first_name}},\n\nI wanted to follow up on my earlier message about the {{job_title}} role at {{company}}. Are you still interested? A short reply either way would help.\n\nIf you would rather not be contacted about this role, just reply and let me know.\n\nRegards,\n{{recruiter_name}}', null),
  ('Interview confirmation', 'interview', 'email', 'Interview for {{job_title}}: {{interview_time}}',
   E'Hi {{first_name}},\n\nThis is to confirm your interview for the {{job_title}} role at {{company}} on {{interview_time}}.\n\nPlease reply to confirm, or let me know if you need a different time.\n\nRegards,\n{{recruiter_name}}', null);

-- -----------------------------------------------------------------------------
-- Task engine helpers
-- -----------------------------------------------------------------------------

-- Opens an automatic task once per key. If the task is still open, its due
-- date and priority follow the latest event (for example a rescheduled
-- interview). A task a person closed is not reopened.
create or replace function public.upsert_auto_task(
  p_key text,
  p_title text,
  p_reason text,
  p_trigger text,
  p_application uuid,
  p_due date,
  p_priority public.task_priority default 'medium',
  p_interview uuid default null,
  p_candidate uuid default null,
  p_job uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job uuid := p_job;
  v_cand uuid := p_candidate;
  v_owner uuid;
begin
  if p_application is not null then
    select a.job_id, a.candidate_id, coalesce(a.reviewer_id, j.owner_id)
      into v_job, v_cand, v_owner
      from public.applications a join public.jobs j on j.id = a.job_id
     where a.id = p_application;
  elsif v_job is not null then
    select owner_id into v_owner from public.jobs where id = v_job;
  end if;
  if v_job is null and v_cand is null and p_application is null then
    return;
  end if;

  insert into public.tasks (auto_key, title, reason, trigger, owner_id, job_id, candidate_id, application_id, interview_id, priority, due_date, created_by)
  values (p_key, left(p_title, 200), left(p_reason, 500), p_trigger, v_owner, v_job, v_cand, p_application, p_interview, p_priority, p_due, null)
  on conflict (auto_key) do update set
    due_date = excluded.due_date,
    priority = excluded.priority,
    reason = excluded.reason,
    title = excluded.title
  where public.tasks.status in ('open', 'in_progress')
    and (public.tasks.due_date is distinct from excluded.due_date
         or public.tasks.priority is distinct from excluded.priority
         or public.tasks.reason is distinct from excluded.reason);
end;
$$;

-- Closes open automatic tasks that an event has made unnecessary, saying why.
create or replace function public.close_auto_tasks(
  p_application uuid,
  p_triggers text[],
  p_note text,
  p_interview uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tasks
     set status = 'done', closed_note = left(p_note, 300)
   where status in ('open', 'in_progress')
     and auto_key is not null
     and (p_triggers is null or trigger = any (p_triggers))
     and ((p_interview is not null and interview_id = p_interview)
          or (p_interview is null and application_id = p_application));
end;
$$;

-- -----------------------------------------------------------------------------
-- Pipeline events
-- -----------------------------------------------------------------------------
create or replace function public.applications_task_engine()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_job text;
  v_days integer;
begin
  select c.full_name, j.title into v_name, v_job
    from public.candidates c, public.jobs j
   where c.id = new.candidate_id and j.id = new.job_id;
  select coalesce(follow_up_after_days, 3) into v_days from public.app_settings where singleton;
  v_days := coalesce(v_days, 3);

  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return new;
  end if;

  -- Reviewed: the review task is finished.
  if new.stage not in ('new', 'ai_review_ready') then
    perform public.close_auto_tasks(new.id, array['new_application', 'stale_application'], 'Closed automatically: moved to ' || replace(new.stage::text, '_', ' '));
  end if;

  -- Past the contacting stages: contact and follow-up tasks are finished.
  if new.stage not in ('shortlisted', 'contacting') then
    perform public.close_auto_tasks(new.id, array['contact_candidate', 'follow_up_due', 'no_reply'], 'Closed automatically: moved to ' || replace(new.stage::text, '_', ' '));
  end if;

  if new.stage = 'shortlisted' then
    perform public.upsert_auto_task('contact:' || new.id, 'Contact ' || v_name,
      'Shortlisted for ' || v_job || '. Send a first message or call, then log it.',
      'contact_candidate', new.id, public.ist_today() + 1, 'high');
    if new.next_follow_up_on is null then
      new.next_follow_up_on := public.ist_today() + 1;
      new.next_action := coalesce(new.next_action, 'First contact');
    end if;
  elsif new.stage = 'contacting' and new.next_follow_up_on is null then
    new.next_follow_up_on := public.ist_today() + v_days;
    new.next_action := coalesce(new.next_action, 'Follow up if no reply');
  elsif new.stage = 'selected' then
    perform public.upsert_auto_task('selection_approval:' || new.id, 'Request selection and pay approval: ' || v_name,
      'Selected for ' || v_job || '. Ask the approver to confirm the selection and compensation before an offer is drafted.',
      'selection_approval', new.id, public.ist_today() + 1, 'high');
  end if;

  -- Closed, paused or hired: nothing automatic stays open, and no follow-up is due.
  if new.stage in ('rejected', 'withdrawn', 'on_hold', 'joined') then
    perform public.close_auto_tasks(new.id, null, 'Closed automatically: application ' || replace(new.stage::text, '_', ' '));
    new.next_follow_up_on := null;
  elsif new.stage not in ('shortlisted', 'contacting') then
    new.next_follow_up_on := null;
  end if;
  return new;
end;
$$;

-- BEFORE, so the follow-up fields can be set on the same row. The task rows
-- reference the application, which exists already for updates; for inserts
-- the AFTER trigger below adds the tasks.
create trigger applications_task_engine before update on public.applications
  for each row execute function public.applications_task_engine();

create or replace function public.applications_task_engine_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_job text;
begin
  if new.stage = 'shortlisted' then
    select c.full_name, j.title into v_name, v_job
      from public.candidates c, public.jobs j
     where c.id = new.candidate_id and j.id = new.job_id;
    perform public.upsert_auto_task('contact:' || new.id, 'Contact ' || v_name,
      'Shortlisted for ' || v_job || '. Send a first message or call, then log it.',
      'contact_candidate', new.id, public.ist_today() + 1, 'high');
    update public.applications
       set next_follow_up_on = coalesce(next_follow_up_on, public.ist_today() + 1),
           next_action = coalesce(next_action, 'First contact')
     where id = new.id;
  end if;
  return new;
end;
$$;

create trigger applications_task_engine_insert after insert on public.applications
  for each row execute function public.applications_task_engine_insert();

-- -----------------------------------------------------------------------------
-- Communications: last contact, replies, opt-out
-- -----------------------------------------------------------------------------
create or replace function public.communications_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opt boolean;
begin
  if new.direction = 'outbound' then
    select contact_opt_out into v_opt from public.candidates where id = new.candidate_id;
    if coalesce(v_opt, false) then
      raise exception 'This candidate has opted out of contact. Remove the opt-out on their profile first if they asked to be contacted again.';
    end if;
  end if;
  -- Link the application when only the candidate and vacancy are given.
  if new.application_id is null and new.job_id is not null then
    select id into new.application_id from public.applications
     where candidate_id = new.candidate_id and job_id = new.job_id;
  end if;
  if new.job_id is null and new.application_id is not null then
    select job_id into new.job_id from public.applications where id = new.application_id;
  end if;
  return new;
end;
$$;

create trigger communications_guard before insert on public.communications
  for each row execute function public.communications_guard();

create or replace function public.communications_task_engine()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer;
  a record;
  v_name text;
begin
  select coalesce(follow_up_after_days, 3) into v_days from public.app_settings where singleton;
  v_days := coalesce(v_days, 3);
  select full_name into v_name from public.candidates where id = new.candidate_id;

  for a in
    select id, stage, job_id from public.applications
     where candidate_id = new.candidate_id
       and (new.application_id is null or id = new.application_id)
       and stage not in ('rejected', 'withdrawn', 'joined')
  loop
    if new.direction = 'outbound' then
      update public.applications set
        last_contact_at = greatest(coalesce(last_contact_at, new.occurred_at), new.occurred_at),
        unanswered_count = unanswered_count + 1,
        stage = case when stage = 'shortlisted' then 'contacting'::public.pipeline_stage else stage end,
        next_follow_up_on = case when stage in ('shortlisted', 'contacting')
                                 then (new.occurred_at at time zone 'Asia/Kolkata')::date + v_days else next_follow_up_on end,
        next_action = case when stage in ('shortlisted', 'contacting') then 'Follow up if no reply' else next_action end
      where id = a.id;
      perform public.close_auto_tasks(a.id, array['contact_candidate', 'follow_up_due', 'candidate_replied'], 'Closed automatically: message sent ' || to_char(new.occurred_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'));
    else
      update public.applications set
        last_reply_at = greatest(coalesce(last_reply_at, new.occurred_at), new.occurred_at),
        unanswered_count = 0,
        next_follow_up_on = case when stage in ('shortlisted', 'contacting') then public.ist_today() else next_follow_up_on end,
        next_action = case when stage in ('shortlisted', 'contacting') then 'Read the reply and respond' else next_action end
      where id = a.id;
      perform public.close_auto_tasks(a.id, array['follow_up_due', 'no_reply'], 'Closed automatically: candidate replied');
      if new.created_by is null or new.sent_via = 'import' then
        perform public.upsert_auto_task('reply:' || coalesce(new.external_ref, new.id::text), 'Reply from ' || v_name,
          coalesce('"' || left(new.subject, 120) || '". ', '') || 'The candidate wrote back. Read it and respond.',
          'candidate_replied', a.id, public.ist_today(), 'high');
      end if;
    end if;
  end loop;
  return new;
end;
$$;

create trigger communications_task_engine after insert on public.communications
  for each row execute function public.communications_task_engine();

-- Opting out stops follow-ups straight away.
create or replace function public.candidates_opt_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  if new.contact_opt_out and not coalesce(old.contact_opt_out, false) then
    new.opted_out_at := now();
    new.consent_status := 'withdrawn';
    new.consent_recorded_at := now();
    for a in select id from public.applications where candidate_id = new.id loop
      perform public.close_auto_tasks(a.id, array['contact_candidate', 'follow_up_due', 'no_reply'], 'Closed automatically: candidate opted out of contact');
    end loop;
    update public.applications set next_follow_up_on = null, next_action = 'Opted out: do not contact'
     where candidate_id = new.id;
  elsif not new.contact_opt_out and coalesce(old.contact_opt_out, false) then
    new.opted_out_at := null;
    new.opt_out_reason := null;
  end if;
  return new;
end;
$$;

create trigger candidates_opt_out before update of contact_opt_out on public.candidates
  for each row execute function public.candidates_opt_out();

-- -----------------------------------------------------------------------------
-- Interviews
-- -----------------------------------------------------------------------------
create or replace function public.interviews_task_engine()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_job text;
  v_stage public.pipeline_stage;
  v_hours integer;
  v_when text;
  v_day date;
begin
  select c.full_name, j.title, a.stage into v_name, v_job, v_stage
    from public.applications a
    join public.candidates c on c.id = a.candidate_id
    join public.jobs j on j.id = a.job_id
   where a.id = new.application_id;
  v_when := to_char(new.scheduled_start at time zone 'Asia/Kolkata', 'Dy DD Mon, HH24:MI');
  v_day := (new.scheduled_start at time zone 'Asia/Kolkata')::date;

  if new.status = 'scheduled' and new.scheduled_start is not null then
    -- Booked: the pipeline shows it, and someone confirms with candidate and panel.
    if v_stage in ('new', 'ai_review_ready', 'shortlisted', 'contacting', 'interview_completed') then
      update public.applications set stage = 'interview_scheduled' where id = new.application_id;
    end if;
    if tg_op = 'INSERT' or new.scheduled_start is distinct from old.scheduled_start then
      perform public.upsert_auto_task('interview_confirm:' || new.id || ':' || extract(epoch from new.scheduled_start)::bigint,
        'Confirm interview with ' || v_name,
        new.round_name || ' for ' || v_job || ' on ' || v_when || ' IST. Confirm the time with the candidate and the panel.',
        'interview_confirm', new.application_id, greatest(public.ist_today(), v_day - 1), 'medium', new.id);
      if tg_op = 'UPDATE' then
        update public.tasks set status = 'done', closed_note = 'Closed automatically: interview rescheduled'
         where interview_id = new.id and trigger = 'interview_confirm' and status in ('open', 'in_progress')
           and auto_key <> 'interview_confirm:' || new.id || ':' || extract(epoch from new.scheduled_start)::bigint;
      end if;
    end if;
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'completed' then
      if v_stage = 'interview_scheduled' then
        update public.applications set stage = 'interview_completed' where id = new.application_id;
      end if;
      perform public.close_auto_tasks(null, array['interview_confirm', 'interview_outcome'], 'Closed automatically: interview completed', new.id);
      if new.feedback_submitted_at is null then
        select coalesce(feedback_due_hours, 24) into v_hours from public.app_settings where singleton;
        new.feedback_due_at := coalesce(new.feedback_due_at, greatest(now(), coalesce(new.scheduled_end, new.scheduled_start, now())) + make_interval(hours => coalesce(v_hours, 24)));
        perform public.upsert_auto_task('interview_feedback:' || new.id, 'Collect interview feedback: ' || v_name,
          new.round_name || ' for ' || v_job || ' took place on ' || coalesce(v_when, 'an earlier date') || '. Record the scorecard and a recommendation.',
          'interview_feedback', new.application_id, (new.feedback_due_at at time zone 'Asia/Kolkata')::date, 'high', new.id);
      end if;
    elsif new.status = 'cancelled' then
      perform public.close_auto_tasks(null, null, 'Closed automatically: interview cancelled', new.id);
      if v_stage = 'interview_scheduled' and not exists (
        select 1 from public.interviews where application_id = new.application_id and id <> new.id and status = 'scheduled'
      ) then
        update public.applications set stage = 'contacting', next_follow_up_on = public.ist_today(), next_action = 'Interview cancelled: agree a new time or decide'
         where id = new.application_id;
      end if;
    elsif new.status = 'no_show' then
      perform public.close_auto_tasks(null, array['interview_confirm', 'interview_outcome'], 'Closed automatically: marked as no-show', new.id);
      perform public.upsert_auto_task('no_show:' || new.id, 'No-show: decide next step for ' || v_name,
        v_name || ' did not attend the ' || new.round_name || ' on ' || coalesce(v_when, 'the planned date') || '. Contact them once, then reschedule or close.',
        'interview_no_show', new.application_id, public.ist_today(), 'high', new.id);
    end if;
  end if;

  -- Feedback recorded: the feedback task is finished.
  if new.feedback_submitted_at is not null and (tg_op = 'INSERT' or old.feedback_submitted_at is null) then
    new.feedback_by := coalesce(new.feedback_by, auth.uid());
    perform public.close_auto_tasks(null, array['interview_feedback', 'interview_outcome'], 'Closed automatically: feedback recorded', new.id);
  end if;
  return new;
end;
$$;

-- BEFORE so feedback_due_at / feedback_by land on the row. Tasks for a new
-- interview reference it, so inserts are handled AFTER.
create trigger interviews_task_engine before update on public.interviews
  for each row execute function public.interviews_task_engine();
create trigger interviews_task_engine_insert after insert on public.interviews
  for each row execute function public.interviews_task_engine();

-- -----------------------------------------------------------------------------
-- Time-based checks: run when the day's screens open. Idempotent.
-- -----------------------------------------------------------------------------
create or replace function public.refresh_daily_tasks()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_before integer;
  v_after integer;
  v_today date := public.ist_today();
begin
  if not public.has_role('owner', 'recruiter', 'approver') then
    return 0;
  end if;
  select count(*) into v_before from public.tasks where auto_key is not null;

  -- Applications nobody has looked at for two days.
  for r in
    select a.id, c.full_name, j.title, a.applied_at
      from public.applications a
      join public.candidates c on c.id = a.candidate_id
      join public.jobs j on j.id = a.job_id
     where a.stage in ('new', 'ai_review_ready')
       and a.applied_at < now() - interval '2 days'
       and not exists (select 1 from public.tasks t where t.application_id = a.id
                         and t.trigger in ('new_application', 'stale_application') and t.status in ('open', 'in_progress'))
  loop
    perform public.upsert_auto_task('stale:' || r.id, 'Review application: ' || r.full_name,
      'Applied for ' || r.title || ' on ' || to_char(r.applied_at at time zone 'Asia/Kolkata', 'DD Mon') || ' and has not been reviewed yet.',
      'stale_application', r.id, v_today, 'medium');
  end loop;

  -- Follow-ups due. After two unanswered messages, stop suggesting messages
  -- and ask a person to call or decide.
  for r in
    select a.id, a.unanswered_count, a.last_contact_at, a.next_follow_up_on, a.next_action, c.full_name, j.title
      from public.applications a
      join public.candidates c on c.id = a.candidate_id
      join public.jobs j on j.id = a.job_id
     where a.stage in ('shortlisted', 'contacting')
       and a.next_follow_up_on is not null and a.next_follow_up_on <= v_today
       and not c.contact_opt_out
  loop
    if r.unanswered_count >= 2 then
      perform public.upsert_auto_task('no_reply:' || r.id || ':' || r.unanswered_count, 'No reply from ' || r.full_name || ': call or decide',
        r.unanswered_count || ' messages about ' || r.title || ' without a reply. Call once if they look promising, otherwise put on hold. No more automatic suggestions.',
        'no_reply', r.id, r.next_follow_up_on, 'high');
    elsif r.last_contact_at is not null then
      perform public.upsert_auto_task('follow_up:' || r.id || ':' || r.unanswered_count, 'Follow up with ' || r.full_name,
        coalesce(r.next_action, 'Follow up') || ' about ' || r.title || '. Last contact ' || to_char(r.last_contact_at at time zone 'Asia/Kolkata', 'DD Mon') || ', no reply since.',
        'follow_up_due', r.id, r.next_follow_up_on, 'medium');
    end if;
  end loop;

  -- Interviews whose time has passed but are still marked scheduled.
  for r in
    select i.id, i.application_id, i.round_name, i.scheduled_start, c.full_name
      from public.interviews i
      join public.applications a on a.id = i.application_id
      join public.candidates c on c.id = a.candidate_id
     where i.status = 'scheduled'
       and coalesce(i.scheduled_end, i.scheduled_start + interval '1 hour') < now()
  loop
    perform public.upsert_auto_task('interview_outcome:' || r.id, 'Record interview outcome: ' || r.full_name,
      r.round_name || ' was due on ' || to_char(r.scheduled_start at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || '. Mark it completed (with feedback) or no-show.',
      'interview_outcome', r.application_id, v_today, 'high', r.id);
  end loop;

  -- Feedback overdue: raise to urgent.
  update public.tasks t set priority = 'urgent', reason = left(t.reason || ' Overdue.', 500)
    from public.interviews i
   where t.interview_id = i.id and t.trigger = 'interview_feedback' and t.status in ('open', 'in_progress')
     and t.priority <> 'urgent' and i.feedback_submitted_at is null and i.feedback_due_at < now();

  select count(*) into v_after from public.tasks where auto_key is not null;
  return v_after - v_before;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function access
-- -----------------------------------------------------------------------------
revoke execute on function public.upsert_auto_task(text, text, text, text, uuid, date, public.task_priority, uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.close_auto_tasks(uuid, text[], text, uuid) from public, anon, authenticated;
revoke execute on function public.refresh_daily_tasks() from public, anon;
grant execute on function public.refresh_daily_tasks() to authenticated;

-- Outlook: the scopes granted are needed to know whether sending and the
-- calendar are allowed. Same checks as before.
drop function public.outlook_access();
create function public.outlook_access()
returns table (account_email text, account_name text, token_ciphertext text, scopes text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can use the Outlook connection';
  end if;
  return query
    select c.account_email, c.account_name, c.token_ciphertext, c.scopes
      from public.outlook_connection c
     limit 1;
end;
$$;
revoke execute on function public.outlook_access() from public, anon;
grant execute on function public.outlook_access() to authenticated;

-- Disconnecting Outlook also turns the calendar off.
create or replace function public.outlook_disconnect()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner') then
    raise exception 'Only the Owner can disconnect Outlook';
  end if;
  delete from public.outlook_connection where singleton;
  update public.integrations set
    status = 'not_connected',
    last_error = null,
    config = config - 'mode',
    notes = 'Not connected.'
  where provider in ('outlook', 'calendar');
end;
$$;

-- Existing shortlisted / contacting candidates join the follow-up queue today.
update public.applications a
   set next_follow_up_on = public.ist_today(),
       next_action = case when a.stage = 'shortlisted' then 'First contact' else 'Follow up' end
  from public.candidates c
 where c.id = a.candidate_id
   and a.stage in ('shortlisted', 'contacting')
   and a.next_follow_up_on is null
   and not c.contact_opt_out;
