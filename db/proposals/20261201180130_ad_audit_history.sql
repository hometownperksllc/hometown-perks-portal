begin;

-- Shared owner check for service requests. The service supplies the ID from verified authentication.
create function public.require_portal_owner(p_actor uuid)
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if not exists (select from public.portal_admin_users where user_id = p_actor) then
    raise insufficient_privilege using message = 'A verified portal owner is required.';
  end if;
end;
$$;

-- A trusted server transaction calls this after authenticating the actor and before mutating this ad.
-- Legacy service writes without context remain compatible and explicitly unattributed.
create function public.set_portal_ad_actor(p_ad_id uuid, p_actor uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_actor is null or p_ad_id is null then
    raise insufficient_privilege using message = 'A verified actor and advertisement ID are required.';
  end if;
  if not exists (select from public.ad_requests where id = p_ad_id and user_id = p_actor)
    and (exists (select from public.ad_requests where id = p_ad_id)
      or not exists (select from public.merchants where user_id = p_actor))
  then
    perform public.require_portal_owner(p_actor);
  end if;
  perform set_config('portal.ad_id', p_ad_id::text, true);
  perform set_config('portal.ad_actor', p_actor::text, true);
end;
$$;

revoke all on function public.require_portal_owner(uuid), public.set_portal_ad_actor(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.require_portal_owner(uuid), public.set_portal_ad_actor(uuid, uuid) to service_role;

-- A shared ordinal gives status changes and messages a deterministic order within an ad.
create sequence public.portal_ad_event_order;
revoke all on sequence public.portal_ad_event_order from public, anon, authenticated, service_role;
grant usage on sequence public.portal_ad_event_order to service_role;

create table public.ad_legacy_snapshots (
  ad_request_id uuid primary key references public.ad_requests(id) on delete restrict,
  status text not null,
  merchant_decision text,
  existing_approved_at timestamptz,
  owner_update text,
  merchant_feedback text,
  proof_reference text,
  observed_at timestamptz not null default clock_timestamp()
);

create table public.ad_status_events (
  event_order bigint primary key default nextval('public.portal_ad_event_order'::regclass),
  ad_request_id uuid not null references public.ad_requests(id) on delete restrict,
  previous_status text,
  status text not null,
  previous_decision text,
  merchant_decision text,
  actor_user_id uuid,
  actor_role text check (actor_role in ('owner', 'merchant')),
  occurred_at timestamptz not null default clock_timestamp(),
  check ((actor_user_id is null) = (actor_role is null))
);

create table public.ad_communications (
  event_order bigint primary key default nextval('public.portal_ad_event_order'::regclass),
  ad_request_id uuid not null references public.ad_requests(id) on delete restrict,
  direction text not null check (direction in ('owner_to_merchant', 'merchant_to_owner')),
  body text not null,
  actor_user_id uuid,
  occurred_at timestamptz not null default clock_timestamp()
);

create table public.ad_proof_versions (
  id uuid primary key default gen_random_uuid(),
  ad_request_id uuid not null references public.ad_requests(id) on delete restrict,
  storage_path text not null,
  observed_at timestamptz not null default clock_timestamp(),
  published_at timestamptz,
  actor_user_id uuid,
  unique (ad_request_id, storage_path),
  check (published_at is not null or actor_user_id is null)
);

create index ad_status_events_request_order_idx on public.ad_status_events (ad_request_id, event_order);
create index ad_communications_request_order_idx on public.ad_communications (ad_request_id, event_order);

alter table public.ad_legacy_snapshots enable row level security;
alter table public.ad_status_events enable row level security;
alter table public.ad_communications enable row level security;
alter table public.ad_proof_versions enable row level security;
revoke all on public.ad_legacy_snapshots, public.ad_status_events, public.ad_communications, public.ad_proof_versions
  from public, anon, authenticated, service_role;
grant select, insert on public.ad_legacy_snapshots, public.ad_status_events, public.ad_communications, public.ad_proof_versions
  to service_role;

create function public.record_portal_ad_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  previous public.ad_requests;
  actor uuid;
  is_owner boolean;
  event_time timestamptz := clock_timestamp();
begin
  if current_user = 'service_role' and current_setting('portal.ad_id', true) = new.id::text then
    actor := nullif(current_setting('portal.ad_actor', true), '')::uuid;
  end if;
  if actor is not null then
    select exists (select from public.portal_admin_users where user_id = actor) into is_owner;
    if not is_owner and actor <> new.user_id then
      raise insufficient_privilege using message = 'The actor cannot act on this advertisement.';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    previous := old;
    -- Snapshot legacy values before replacement. Observation time is not the history's occurrence time.
    if not exists (select from public.ad_status_events where ad_request_id = old.id) then
      insert into public.ad_legacy_snapshots
        (ad_request_id, status, merchant_decision, existing_approved_at, owner_update, merchant_feedback, proof_reference)
      values (old.id, old.status, old.merchant_approval_status, old.approved_at, old.admin_notes, old.merchant_feedback, old.preview_url)
      on conflict (ad_request_id) do nothing;
    end if;
  end if;

  if previous.status is distinct from new.status
      or previous.merchant_approval_status is distinct from new.merchant_approval_status then
    if actor is not null and not is_owner and new.status not in ('Request Submitted', 'Approved', 'Changes Requested') then
      raise insufficient_privilege using message = 'A merchant cannot record this advertisement stage.';
    end if;
    insert into public.ad_status_events
      (ad_request_id, previous_status, status, previous_decision, merchant_decision, actor_user_id, actor_role, occurred_at)
    values (new.id, previous.status, new.status, previous.merchant_approval_status, new.merchant_approval_status,
      actor, case when is_owner then 'owner' when actor is not null then 'merchant' end, event_time);
  end if;

  if previous.admin_notes is distinct from new.admin_notes and nullif(btrim(new.admin_notes), '') is not null then
    if actor is not null and not is_owner then
      raise insufficient_privilege using message = 'An owner is required for an owner update.';
    end if;
    insert into public.ad_communications (ad_request_id, direction, body, actor_user_id, occurred_at)
    values (new.id, 'owner_to_merchant', new.admin_notes, actor, event_time);
  end if;
  if previous.merchant_feedback is distinct from new.merchant_feedback and nullif(btrim(new.merchant_feedback), '') is not null then
    if actor is not null and actor <> new.user_id then
      raise insufficient_privilege using message = 'Only the advertisement merchant can author merchant feedback.';
    end if;
    insert into public.ad_communications (ad_request_id, direction, body, actor_user_id, occurred_at)
    values (new.id, 'merchant_to_owner', new.merchant_feedback, actor, event_time);
  end if;

  if previous.preview_url is distinct from new.preview_url then
    if actor is not null and not is_owner then
      raise insufficient_privilege using message = 'An owner is required to change the proof.';
    end if;
    if previous.preview_url ~ ('^' || new.user_id::text || '/[[:alnum:]_./-]+$') and previous.preview_url !~ '(^|/)\.\.(/|$)' then
      insert into public.ad_proof_versions (ad_request_id, storage_path)
      values (new.id, previous.preview_url) on conflict (ad_request_id, storage_path) do nothing;
    end if;
    if new.preview_url ~ ('^' || new.user_id::text || '/[[:alnum:]_./-]+$') and new.preview_url !~ '(^|/)\.\.(/|$)' then
      insert into public.ad_proof_versions (ad_request_id, storage_path, published_at, actor_user_id)
      values (new.id, new.preview_url, event_time, actor) on conflict (ad_request_id, storage_path) do nothing;
    end if;
  end if;

  -- Consume the context so another statement cannot accidentally reuse this actor.
  if current_user = 'service_role' and current_setting('portal.ad_id', true) = new.id::text then
    perform set_config('portal.ad_id', '', true);
    perform set_config('portal.ad_actor', '', true);
  end if;
  return new;
end;
$$;

revoke all on function public.record_portal_ad_history() from public, anon, authenticated, service_role;
create trigger record_portal_ad_history
  after insert or update of status, merchant_approval_status, admin_notes, merchant_feedback, preview_url
  on public.ad_requests for each row execute function public.record_portal_ad_history();

commit;
