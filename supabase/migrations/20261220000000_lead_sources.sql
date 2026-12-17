-- Lead sources: every incoming lead records where the applicant came from
-- (LinkedIn, Outlook email, careers page, job portal, manual entry...), so
-- Incoming Leads can show each source in its own space.
--
--   inbound_messages.provider = how it arrived (outlook | careers_page | manual)
--   inbound_messages.source   = where the applicant came from (record_source)
--
-- A careers-page application opened from a LinkedIn post (?src=linkedin) has
-- provider careers_page and source linkedin.

alter table public.inbound_messages add column source public.record_source;

update public.inbound_messages
set source = case provider when 'outlook' then 'outlook' when 'careers_page' then 'careers_page' else 'manual' end::public.record_source
where source is null;

create or replace function public.inbound_messages_default_source()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.source is null then
    new.source := case new.provider when 'outlook' then 'outlook' when 'careers_page' then 'careers_page' else 'manual' end::public.record_source;
  end if;
  return new;
end;
$$;

create trigger inbound_messages_default_source before insert on public.inbound_messages
  for each row execute function public.inbound_messages_default_source();

alter table public.inbound_messages alter column source set not null;
create index inbound_messages_source_idx on public.inbound_messages (source, received_at desc);

-- -----------------------------------------------------------------------------
-- Careers applications that remember where the applicant came from.
-- Same as submit_careers_application, plus p_source (from ?src= / utm_source
-- on the careers link). The 14-argument version stays for older pages.
-- -----------------------------------------------------------------------------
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
  p_size_bytes      bigint,
  p_source          text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result text;
  v_email  text := lower(trim(p_email));
  v_src    public.record_source;
  v_label  text;
begin
  v_result := public.submit_careers_application(
    p_reference_code, p_full_name, p_email, p_phone, p_location, p_experience, p_notice_days,
    p_expected_ctc, p_message, p_consent, p_file_path, p_file_name, p_mime_type, p_size_bytes
  );

  -- Only a short list of origins is accepted from the public form.
  v_src := case lower(coalesce(trim(p_source), ''))
    when 'linkedin' then 'linkedin'
    when 'job_portal' then 'job_portal'
    when 'whatsapp' then 'whatsapp'
    when 'referral' then 'referral'
    else null
  end;
  if v_src is null then
    return v_result;
  end if;
  v_label := case v_src when 'linkedin' then 'LinkedIn' when 'job_portal' then 'a job portal' when 'whatsapp' then 'WhatsApp' else 'a referral' end;

  -- Rows written above share this transaction's now().
  update public.inbound_messages
  set source = v_src, job_match_reason = 'Applied on the careers page via ' || v_label
  where provider = 'careers_page' and lower(from_email) = v_email and created_at = now();

  update public.applications a
  set source = v_src
  where a.created_at = now()
    and a.candidate_id in (select candidate_id from public.inbound_messages
                           where provider = 'careers_page' and lower(from_email) = v_email and created_at = now());

  update public.candidates c
  set source = v_src, source_detail = left(coalesce(c.source_detail, '') || ' via ' || v_label, 300)
  where c.created_at = now() and lower(trim(c.email)) = v_email;

  update public.tasks t
  set reason = replace(t.reason, 'from the careers page', 'from the careers page (via ' || v_label || ')')
  where t.created_at = now() and t.trigger = 'new_application'
    and t.candidate_id in (select candidate_id from public.inbound_messages
                           where provider = 'careers_page' and lower(from_email) = v_email and created_at = now());

  return v_result;
end;
$$;

revoke execute on function public.submit_careers_application(text, text, text, text, text, numeric, integer, numeric, text, boolean, text, text, text, bigint, text) from public;
grant execute on function public.submit_careers_application(text, text, text, text, text, numeric, integer, numeric, text, boolean, text, text, text, bigint, text) to anon, authenticated;

-- Why the inbox filter took an email in, and whether the sender is the
-- applicant (false for job portals and colleagues forwarding a resume).
alter table public.inbound_messages add column intake_reason text;
alter table public.inbound_messages add column sender_is_applicant boolean not null default true;
