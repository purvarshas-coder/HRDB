-- =============================================================================
-- Outlook: connect a mailbox by signing in with Microsoft
--
-- The company route (app-only access approved by a Microsoft 365 administrator)
-- does not work for personal Outlook.com / Hotmail mailboxes. Instead the Owner
-- signs in once with the mailbox's own Microsoft account and approves read-only
-- mail access (delegated Mail.Read + offline_access). The app keeps the refresh
-- token, encrypted by the app (AES-256-GCM, key held only in the hosting
-- environment), and the table has no policies: it is reached only through the
-- functions below.
-- =============================================================================

create table public.outlook_connection (
  id                 uuid primary key default gen_random_uuid(),
  singleton          boolean not null default true unique check (singleton),
  account_email      text not null,
  account_name       text,
  token_ciphertext   text not null,
  scopes             text,
  connected_by       uuid references public.profiles (id) on delete set null,
  connected_at       timestamptz not null default now(),
  token_refreshed_at timestamptz not null default now()
);

alter table public.outlook_connection enable row level security;
revoke all on public.outlook_connection from anon, authenticated;

-- Owner connects (or replaces) the mailbox. A different mailbox starts its
-- import afresh (the last 7 days, then everything new).
create or replace function public.outlook_save_connection(
  p_account_email text,
  p_account_name text,
  p_token_ciphertext text,
  p_scopes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev text;
begin
  if not public.has_role('owner') then
    raise exception 'Only the Owner can connect Outlook';
  end if;
  select account_email into v_prev from public.outlook_connection where singleton;

  insert into public.outlook_connection (account_email, account_name, token_ciphertext, scopes, connected_by)
  values (lower(p_account_email), p_account_name, p_token_ciphertext, p_scopes, auth.uid())
  on conflict (singleton) do update set
    account_email = excluded.account_email,
    account_name = excluded.account_name,
    token_ciphertext = excluded.token_ciphertext,
    scopes = excluded.scopes,
    connected_by = excluded.connected_by,
    connected_at = now(),
    token_refreshed_at = now();

  update public.integrations set
    status = 'connected',
    connected_at = now(),
    last_error = null,
    config = case
      when v_prev is distinct from lower(p_account_email)
        then (config - 'cursor' - 'filter') || jsonb_build_object('mailbox', lower(p_account_email), 'mode', 'signin')
      else config || jsonb_build_object('mailbox', lower(p_account_email), 'mode', 'signin')
    end,
    notes = 'Signed in with Microsoft. The app only reads the inbox and imports resume and application emails.'
  where provider = 'outlook';
end;
$$;

-- Owners and Recruiters read the (encrypted) token to check the inbox.
create or replace function public.outlook_access()
returns table (account_email text, account_name text, token_ciphertext text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can read the Outlook inbox';
  end if;
  return query
    select c.account_email, c.account_name, c.token_ciphertext
      from public.outlook_connection c
     limit 1;
end;
$$;

-- Microsoft hands out a new refresh token each time one is used: keep the newest.
create or replace function public.outlook_update_token(p_token_ciphertext text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can read the Outlook inbox';
  end if;
  update public.outlook_connection
     set token_ciphertext = p_token_ciphertext, token_refreshed_at = now()
   where singleton;
end;
$$;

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
  where provider = 'outlook';
end;
$$;

revoke execute on function public.outlook_save_connection(text, text, text, text) from public, anon;
revoke execute on function public.outlook_access() from public, anon;
revoke execute on function public.outlook_update_token(text) from public, anon;
revoke execute on function public.outlook_disconnect() from public, anon;
grant execute on function public.outlook_save_connection(text, text, text, text) to authenticated;
grant execute on function public.outlook_access() to authenticated;
grant execute on function public.outlook_update_token(text) to authenticated;
grant execute on function public.outlook_disconnect() to authenticated;
