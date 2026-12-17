-- =============================================================================
-- LinkedIn: share job posts on a connected LinkedIn profile
--
-- LinkedIn's self-serve products ("Sign In with LinkedIn using OpenID Connect"
-- and "Share on LinkedIn") let one person connect their own LinkedIn profile
-- and post on it. Posting as a company page, and creating LinkedIn Jobs
-- listings, need LinkedIn partner approval and stay guided manual steps.
--
-- The access token is encrypted by the app (AES-256-GCM, key held only in the
-- hosting environment) before it is stored, and the table has no policies:
-- it is reached only through the functions below.
-- =============================================================================

create table public.linkedin_connection (
  id               uuid primary key default gen_random_uuid(),
  singleton        boolean not null default true unique check (singleton),
  member_urn       text not null check (member_urn like 'urn:li:person:%'),
  member_name      text,
  token_ciphertext text not null,
  scopes           text,
  expires_at       timestamptz not null,
  connected_by     uuid references public.profiles (id) on delete set null,
  connected_at     timestamptz not null default now()
);

alter table public.linkedin_connection enable row level security;
revoke all on public.linkedin_connection from anon, authenticated;

-- The platform's own id for a post published through its API (LinkedIn post URN),
-- used to take the post down again.
alter table public.job_postings add column external_id text;

-- Owner connects (or replaces) the LinkedIn profile.
create or replace function public.linkedin_save_connection(
  p_member_urn text,
  p_member_name text,
  p_token_ciphertext text,
  p_scopes text,
  p_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner') then
    raise exception 'Only the Owner can connect LinkedIn';
  end if;
  insert into public.linkedin_connection (member_urn, member_name, token_ciphertext, scopes, expires_at, connected_by)
  values (p_member_urn, p_member_name, p_token_ciphertext, p_scopes, p_expires_at, auth.uid())
  on conflict (singleton) do update set
    member_urn = excluded.member_urn,
    member_name = excluded.member_name,
    token_ciphertext = excluded.token_ciphertext,
    scopes = excluded.scopes,
    expires_at = excluded.expires_at,
    connected_by = excluded.connected_by,
    connected_at = now();

  update public.integrations set
    status = 'connected',
    connected_at = now(),
    last_error = null,
    config = config || jsonb_build_object('member_name', p_member_name, 'expires_at', p_expires_at),
    notes = 'Job posts can be shared on the connected LinkedIn profile. LinkedIn Jobs listings and company page posts need LinkedIn partner approval, so those stay guided manual steps.'
  where provider = 'linkedin';
end;
$$;

-- Owners and Recruiters read the (encrypted) token to publish or take down a post.
create or replace function public.linkedin_access()
returns table (member_urn text, member_name text, token_ciphertext text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner', 'recruiter') then
    raise exception 'Only Owners and Recruiters can post on LinkedIn';
  end if;
  return query
    select c.member_urn, c.member_name, c.token_ciphertext, c.expires_at
      from public.linkedin_connection c
     limit 1;
end;
$$;

create or replace function public.linkedin_disconnect()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('owner') then
    raise exception 'Only the Owner can disconnect LinkedIn';
  end if;
  delete from public.linkedin_connection where singleton;
  update public.integrations set
    status = 'not_connected',
    config = config - 'member_name' - 'expires_at',
    notes = 'Not connected. Posts are prepared here and placed on LinkedIn by hand with guided steps.'
  where provider = 'linkedin';
end;
$$;

revoke execute on function public.linkedin_save_connection(text, text, text, text, timestamptz) from public, anon;
revoke execute on function public.linkedin_access() from public, anon;
revoke execute on function public.linkedin_disconnect() from public, anon;
grant execute on function public.linkedin_save_connection(text, text, text, text, timestamptz) to authenticated;
grant execute on function public.linkedin_access() to authenticated;
grant execute on function public.linkedin_disconnect() to authenticated;
