begin;

create table public.administrator_ad_notes (
  id uuid primary key default gen_random_uuid(),
  ad_request_id uuid not null references public.ad_requests(id) on delete restrict,
  author_user_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default clock_timestamp()
);

create table public.administrator_ad_note_revisions (
  note_id uuid not null references public.administrator_ad_notes(id) on delete restrict,
  revision integer not null check (revision > 0),
  editor_user_id uuid not null,
  action text not null check (action in ('corrected', 'redacted')),
  body text check (char_length(btrim(body)) between 1 and 5000),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  primary key (note_id, revision),
  check ((action = 'redacted') = (body is null))
);

create index administrator_ad_notes_request_time_idx
  on public.administrator_ad_notes (ad_request_id, created_at desc, id);
alter table public.administrator_ad_notes enable row level security;
alter table public.administrator_ad_note_revisions enable row level security;
revoke all on public.administrator_ad_notes, public.administrator_ad_note_revisions
  from public, anon, authenticated, service_role;
grant insert on public.administrator_ad_notes, public.administrator_ad_note_revisions to service_role;
grant select (id) on public.administrator_ad_notes to service_role;
grant select (note_id, revision, action) on public.administrator_ad_note_revisions to service_role;

create function public.add_portal_administrator_note(p_actor uuid, p_ad_id uuid, p_body text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare note_id uuid;
begin
  perform public.require_portal_owner(p_actor);
  insert into public.administrator_ad_notes (ad_request_id, author_user_id, body)
  values (p_ad_id, p_actor, p_body) returning id into note_id;
  return note_id;
end;
$$;

create function public.revise_portal_administrator_note(
  p_actor uuid, p_note_id uuid, p_expected_revision integer, p_body text, p_reason text
)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  latest_revision integer;
  latest_action text;
begin
  perform public.require_portal_owner(p_actor);
  -- The note itself is immutable. This lock serializes revisions without an UPDATE grant.
  perform pg_advisory_xact_lock(hashtextextended(p_note_id::text, 321));
  if not exists (select from public.administrator_ad_notes where id = p_note_id) then
    raise no_data_found;
  end if;
  select revision, action into latest_revision, latest_action from public.administrator_ad_note_revisions
    where note_id = p_note_id order by revision desc limit 1;
  if p_expected_revision is distinct from coalesce(latest_revision, 0) or latest_action = 'redacted' then
    raise serialization_failure using message = 'The note has changed or has already been redacted.';
  end if;
  insert into public.administrator_ad_note_revisions (note_id, revision, editor_user_id, action, body, reason)
  values (p_note_id, p_expected_revision + 1, p_actor, case when p_body is null then 'redacted' else 'corrected' end,
    p_body, p_reason);
  return p_expected_revision + 1;
end;
$$;

-- Only the service can query this owner-privileged projection. It exposes a
-- current body, never a prior revision or a redacted original. Keep the base
-- text available only to a separately authorized database auditor.
create view public.administrator_ad_current_notes with (security_barrier = true) as
select n.id, n.ad_request_id, n.author_user_id, n.created_at,
  coalesce(r.revision, 0) as revision, coalesce(r.action = 'redacted', false) as redacted,
  case when r.revision is null then n.body else r.body end as body
from public.administrator_ad_notes n
left join lateral (
  select revision, action, body from public.administrator_ad_note_revisions
  where note_id = n.id order by revision desc limit 1
) r on true;

revoke all on public.administrator_ad_current_notes from public, anon, authenticated, service_role;
grant select on public.administrator_ad_current_notes to service_role;
revoke all on function public.add_portal_administrator_note(uuid, uuid, text),
  public.revise_portal_administrator_note(uuid, uuid, integer, text, text) from public, anon, authenticated, service_role;
grant execute on function public.add_portal_administrator_note(uuid, uuid, text),
  public.revise_portal_administrator_note(uuid, uuid, integer, text, text) to service_role;

commit;
