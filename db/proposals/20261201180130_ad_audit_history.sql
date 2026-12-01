begin;

create table public.ad_status_events (
  id uuid primary key default gen_random_uuid(),
  ad_request_id uuid not null references public.ad_requests(id) on delete cascade,
  previous_status text,
  status text not null,
  previous_decision text,
  merchant_decision text,
  recorded_at timestamptz not null default statement_timestamp()
);

create table public.ad_communications (
  id uuid primary key default gen_random_uuid(),
  ad_request_id uuid not null references public.ad_requests(id) on delete cascade,
  direction text not null check (direction in ('owner_to_merchant', 'merchant_to_owner')),
  body text not null,
  recorded_at timestamptz not null default statement_timestamp()
);

create table public.ad_proof_versions (
  id uuid primary key default gen_random_uuid(),
  ad_request_id uuid not null references public.ad_requests(id) on delete cascade,
  storage_path text not null,
  recorded_at timestamptz not null default statement_timestamp(),
  legacy_observation boolean not null default false,
  unique (ad_request_id, storage_path)
);

create index ad_status_events_request_time_idx
  on public.ad_status_events (ad_request_id, recorded_at desc, id);
create index ad_communications_request_time_idx
  on public.ad_communications (ad_request_id, recorded_at desc, id);
create index ad_proof_versions_request_time_idx
  on public.ad_proof_versions (ad_request_id, recorded_at desc, id);

alter table public.ad_status_events enable row level security;
alter table public.ad_communications enable row level security;
alter table public.ad_proof_versions enable row level security;

revoke all on public.ad_status_events, public.ad_communications, public.ad_proof_versions
  from public, anon, authenticated, service_role;
grant select, insert on public.ad_status_events, public.ad_communications, public.ad_proof_versions
  to service_role;

create function public.record_portal_ad_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  previous_status text;
  previous_decision text;
  previous_note text;
  previous_feedback text;
  previous_path text;
begin
  if tg_op = 'UPDATE' then
    previous_status := old.status;
    previous_decision := old.merchant_approval_status;
    previous_note := old.admin_notes;
    previous_feedback := old.merchant_feedback;
    previous_path := old.preview_url;
  end if;

  if previous_status is distinct from new.status or previous_decision is distinct from new.merchant_approval_status then
    insert into public.ad_status_events
      (ad_request_id, previous_status, status, previous_decision, merchant_decision)
    values (new.id, previous_status, new.status, previous_decision, new.merchant_approval_status);
  end if;

  -- The existing admin_notes column contains updates that merchants can already see.
  if previous_note is distinct from new.admin_notes and nullif(btrim(new.admin_notes), '') is not null then
    insert into public.ad_communications (ad_request_id, direction, body)
    values (new.id, 'owner_to_merchant', new.admin_notes);
  end if;
  if previous_feedback is distinct from new.merchant_feedback and nullif(btrim(new.merchant_feedback), '') is not null then
    insert into public.ad_communications (ad_request_id, direction, body)
    values (new.id, 'merchant_to_owner', new.merchant_feedback);
  end if;

  if previous_path is distinct from new.preview_url then
    -- Capture internal object paths only. A legacy observation has no inferred publication date.
    if previous_path ~ ('^' || new.user_id::text || '/[[:alnum:]_./-]+$') and previous_path !~ '(^|/)\.\.(/|$)' then
      insert into public.ad_proof_versions (ad_request_id, storage_path, legacy_observation)
      values (new.id, previous_path, true) on conflict (ad_request_id, storage_path) do nothing;
    end if;
    if new.preview_url ~ ('^' || new.user_id::text || '/[[:alnum:]_./-]+$') and new.preview_url !~ '(^|/)\.\.(/|$)' then
      insert into public.ad_proof_versions (ad_request_id, storage_path)
      values (new.id, new.preview_url) on conflict (ad_request_id, storage_path) do nothing;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.record_portal_ad_history() from public, anon, authenticated, service_role;
create trigger record_portal_ad_history
  after insert or update of status, merchant_approval_status, admin_notes, merchant_feedback, preview_url
  on public.ad_requests for each row execute function public.record_portal_ad_history();

commit;
