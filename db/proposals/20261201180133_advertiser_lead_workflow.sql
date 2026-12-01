begin;

create table public.advertiser_lead_workflow (
  inquiry_id uuid primary key references public.advertiser_inquiries(id) on delete cascade,
  status text not null default 'new' check (status in
    ('new', 'contacted', 'follow_up_needed', 'interested', 'converted', 'not_interested')),
  follow_up_on date,
  archived_at timestamptz,
  converted_at timestamptz,
  merchant_id uuid references public.merchants(id) on delete set null,
  updated_at timestamptz not null default statement_timestamp(),
  check ((status = 'converted') = (converted_at is not null)),
  check (status = 'converted' or merchant_id is null)
);

create table public.advertiser_lead_activity (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.advertiser_inquiries(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in
    ('status_changed', 'internal_note', 'follow_up_changed', 'contact_logged', 'archived', 'restored', 'merchant_linked')),
  details text not null check (char_length(btrim(details)) between 1 and 5000),
  created_at timestamptz not null default statement_timestamp()
);

create index advertiser_lead_workflow_open_follow_up_idx
  on public.advertiser_lead_workflow (follow_up_on, inquiry_id)
  where archived_at is null and status not in ('converted', 'not_interested') and follow_up_on is not null;
create index advertiser_lead_workflow_status_idx
  on public.advertiser_lead_workflow (status, inquiry_id) where archived_at is null;
create index advertiser_lead_workflow_merchant_idx
  on public.advertiser_lead_workflow (merchant_id) where merchant_id is not null;
create index advertiser_lead_activity_inquiry_time_idx
  on public.advertiser_lead_activity (inquiry_id, created_at desc, id);
create index advertiser_lead_activity_actor_idx
  on public.advertiser_lead_activity (actor_user_id) where actor_user_id is not null;

alter table public.advertiser_lead_workflow enable row level security;
alter table public.advertiser_lead_activity enable row level security;
revoke all on public.advertiser_lead_workflow, public.advertiser_lead_activity
  from public, anon, authenticated, service_role;
grant select, insert, update on public.advertiser_lead_workflow to service_role;
grant select, insert on public.advertiser_lead_activity to service_role;

create function public.require_portal_lead_conversion_link()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = 'converted' and new.merchant_id is null then
    if tg_op = 'INSERT' then
      raise check_violation using message = 'A new conversion must link to an existing merchant.';
    end if;
    if old.status <> 'converted' or old.converted_at is distinct from new.converted_at then
      raise check_violation using message = 'A new conversion must link to an existing merchant.';
    end if;
  end if;
  new.updated_at := statement_timestamp();
  return new;
end;
$$;

revoke all on function public.require_portal_lead_conversion_link() from public, anon, authenticated, service_role;
create trigger require_portal_lead_conversion_link before insert or update on public.advertiser_lead_workflow
  for each row execute function public.require_portal_lead_conversion_link();

commit;
