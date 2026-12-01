begin;

create table public.ad_schedule_metadata (
  ad_request_id uuid primary key references public.ad_requests(id) on delete cascade,
  ad_type text check (ad_type ~ '^[a-z][a-z0-9_]{0,47}$'),
  confirmed_start_date date,
  confirmed_end_date date,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users(id) on delete set null,
  check ((confirmed_start_date is null) = (confirmed_end_date is null)),
  check ((confirmed_start_date is null) = (confirmed_at is null)),
  check (confirmed_end_date >= confirmed_start_date),
  check (confirmed_at is not null or confirmed_by is null)
);

create index ad_schedule_metadata_confirmed_dates_idx
  on public.ad_schedule_metadata (confirmed_start_date, confirmed_end_date) where confirmed_start_date is not null;
create index ad_schedule_metadata_confirmer_idx
  on public.ad_schedule_metadata (confirmed_by) where confirmed_by is not null;
alter table public.ad_schedule_metadata enable row level security;
revoke all on public.ad_schedule_metadata from public, anon, authenticated, service_role;
grant select, insert, update on public.ad_schedule_metadata to service_role;

commit;
