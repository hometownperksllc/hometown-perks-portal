begin;

create table public.advertiser_lead_workflow (
  inquiry_id uuid primary key references public.advertiser_inquiries(id) on delete restrict,
  status text not null default 'new' check (status in
    ('new', 'contacted', 'follow_up_needed', 'interested', 'onboarding', 'converted', 'not_interested')),
  follow_up_at timestamptz,
  archived_at timestamptz,
  converted_at timestamptz,
  converted_by uuid,
  merchant_id uuid references public.merchants(id) on delete restrict,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default clock_timestamp(),
  check ((status = 'converted') = (converted_at is not null)),
  check ((status = 'converted') = (converted_by is not null)),
  check ((status = 'converted') = (merchant_id is not null)),
  check (status not in ('converted', 'not_interested') or follow_up_at is null)
);

create table public.advertiser_lead_activity (
  inquiry_id uuid not null references public.advertiser_lead_workflow(inquiry_id) on delete restrict,
  revision integer not null,
  actor_user_id uuid not null,
  detail text check (char_length(btrim(detail)) between 1 and 5000),
  before_state jsonb,
  after_state jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (inquiry_id, revision)
);

create index advertiser_lead_workflow_open_follow_up_idx
  on public.advertiser_lead_workflow (follow_up_at, inquiry_id)
  where archived_at is null and follow_up_at is not null;
create index advertiser_lead_workflow_merchant_idx
  on public.advertiser_lead_workflow (merchant_id) where merchant_id is not null;

alter table public.advertiser_lead_workflow enable row level security;
alter table public.advertiser_lead_activity enable row level security;
revoke all on public.advertiser_lead_workflow, public.advertiser_lead_activity from public, anon, authenticated, service_role;
grant select, insert, update on public.advertiser_lead_workflow to service_role;
grant select, insert on public.advertiser_lead_activity to service_role;

create function public.guard_portal_lead_conversion()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'converted' then
    if (new.status, new.merchant_id, new.converted_by, new.converted_at)
      is distinct from (old.status, old.merchant_id, old.converted_by, old.converted_at) then
      raise check_violation using message = 'Converted leads cannot be reopened or relinked.';
    end if;
  elsif new.status = 'converted' then
    if tg_op = 'INSERT' then
      raise check_violation using message = 'Conversion requires an onboarding lead.';
    end if;
    if old.status <> 'onboarding' or old.archived_at is not null or new.archived_at is not null then
      raise check_violation using message = 'Conversion requires an open onboarding lead.';
    end if;
    perform public.require_portal_owner(new.converted_by);
  end if;
  return new;
end;
$$;
revoke all on function public.guard_portal_lead_conversion() from public, anon, authenticated, service_role;
create trigger guard_portal_lead_conversion before insert or update on public.advertiser_lead_workflow
  for each row execute function public.guard_portal_lead_conversion();

create function public.save_portal_advertiser_lead(
  p_actor uuid, p_inquiry_id uuid, p_expected_revision integer, p_status text,
  p_follow_up_at timestamptz, p_archived boolean, p_merchant_id uuid default null, p_detail text default null
)
returns public.advertiser_lead_workflow language plpgsql security invoker set search_path = '' as $$
declare
  previous public.advertiser_lead_workflow;
  saved public.advertiser_lead_workflow;
  change_time timestamptz;
begin
  perform public.require_portal_owner(p_actor);
  -- Lock the inquiry even before its first workflow row exists.
  perform 1 from public.advertiser_inquiries where id = p_inquiry_id for update;
  if not found then raise no_data_found; end if;
  select * into previous from public.advertiser_lead_workflow where inquiry_id = p_inquiry_id;
  if p_expected_revision is distinct from coalesce(previous.revision, 0) then
    raise serialization_failure using message = 'The lead changed. Reload before saving.';
  end if;
  if p_status is null or p_archived is null or (p_merchant_id is not null and p_status <> 'converted') then
    raise check_violation using message = 'Invalid lead archive or merchant selection.';
  end if;
  if previous.status = 'converted' and (
    p_status <> 'converted' or (p_merchant_id is not null and p_merchant_id <> previous.merchant_id)
  ) then
    raise check_violation using message = 'Converted leads cannot be reopened or relinked.';
  end if;
  if p_status = 'converted' and previous.status is distinct from 'converted' and p_merchant_id is null then
    raise check_violation using message = 'Select an existing merchant to approve conversion.';
  end if;
  change_time := clock_timestamp();

  if previous.inquiry_id is null then
    insert into public.advertiser_lead_workflow (inquiry_id, status, follow_up_at, archived_at)
    values (p_inquiry_id, p_status, p_follow_up_at, case when p_archived then change_time end)
    returning * into saved;
  else
    update public.advertiser_lead_workflow
    set status = p_status,
        follow_up_at = p_follow_up_at,
        archived_at = case when p_archived then coalesce(previous.archived_at, change_time) end,
        converted_at = case when p_status = 'converted' then coalesce(previous.converted_at, change_time) end,
        converted_by = case when p_status = 'converted' then coalesce(previous.converted_by, p_actor) end,
        merchant_id = case when p_status = 'converted' then coalesce(previous.merchant_id, p_merchant_id) end,
        revision = previous.revision + 1,
        updated_at = change_time
    where inquiry_id = p_inquiry_id returning * into saved;
  end if;

  insert into public.advertiser_lead_activity (inquiry_id, revision, actor_user_id, detail, before_state, after_state, created_at)
  values (p_inquiry_id, saved.revision, p_actor, p_detail,
    case when previous.inquiry_id is not null then to_jsonb(previous) end, to_jsonb(saved), change_time);
  return saved;
end;
$$;

create function public.get_due_portal_advertiser_follow_ups(p_actor uuid, p_as_of timestamptz default now())
returns setof public.advertiser_lead_workflow language plpgsql stable security invoker set search_path = '' as $$
begin
  perform public.require_portal_owner(p_actor);
  return query select * from public.advertiser_lead_workflow
    where archived_at is null and follow_up_at <= p_as_of
    order by follow_up_at, inquiry_id;
end;
$$;

revoke all on function public.save_portal_advertiser_lead(uuid, uuid, integer, text, timestamptz, boolean, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.get_due_portal_advertiser_follow_ups(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.save_portal_advertiser_lead(uuid, uuid, integer, text, timestamptz, boolean, uuid, text)
  to service_role;
grant execute on function public.get_due_portal_advertiser_follow_ups(uuid, timestamptz) to service_role;

commit;
