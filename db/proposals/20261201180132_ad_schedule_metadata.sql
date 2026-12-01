begin;

-- The latest revision is the current confirmation. Inclusive local dates become a half-open UTC window.
create table public.ad_schedule_metadata (
  ad_request_id uuid not null references public.ad_requests(id) on delete restrict,
  revision integer not null check (revision > 0),
  ad_type text not null check (ad_type ~ '^[a-z][a-z0-9_]{0,47}$'),
  confirmed_start_date date not null,
  confirmed_end_date date not null,
  schedule_timezone text generated always as ('America/New_York'::text) stored,
  starts_at timestamptz generated always as (confirmed_start_date::timestamp at time zone 'America/New_York') stored,
  ends_before timestamptz generated always as ((confirmed_end_date + 1)::timestamp at time zone 'America/New_York') stored,
  confirmed_at timestamptz not null default clock_timestamp(),
  confirmed_by uuid not null,
  reason text check (char_length(btrim(reason)) between 1 and 500),
  primary key (ad_request_id, revision),
  check (confirmed_start_date >= date '1900-01-01' and confirmed_end_date < date '10000-01-01'),
  check (confirmed_end_date >= confirmed_start_date),
  check (revision = 1 or reason is not null)
);

alter table public.ad_schedule_metadata enable row level security;
revoke all on public.ad_schedule_metadata from public, anon, authenticated, service_role;
grant select, insert on public.ad_schedule_metadata to service_role;

create function public.confirm_portal_ad_schedule(
  p_actor uuid, p_ad_id uuid, p_expected_revision integer, p_type text,
  p_start date, p_end date, p_reason text default null
)
returns public.ad_schedule_metadata language plpgsql security invoker set search_path = '' as $$
declare
  ad public.ad_requests;
  current_revision integer;
  confirmation public.ad_schedule_metadata;
begin
  perform public.require_portal_owner(p_actor);
  select * into strict ad from public.ad_requests where id = p_ad_id for update;
  if ad.merchant_approval_status is distinct from 'Approved' or ad.approved_at is null
    or split_part(ad.preview_url, '/', 1) is distinct from ad.user_id::text
    or not exists (
      select from storage.objects where bucket_id = 'ad-previews'
        and name = ad.preview_url and created_at <= ad.approved_at
    )
  then
    raise check_violation using message = 'The current proof must be approved before scheduling.';
  end if;

  select coalesce(max(revision), 0) into current_revision
    from public.ad_schedule_metadata where ad_request_id = p_ad_id;
  if p_expected_revision is distinct from current_revision then
    raise serialization_failure using message = 'The schedule changed. Reload before confirming.';
  end if;

  insert into public.ad_schedule_metadata
    (ad_request_id, revision, ad_type, confirmed_start_date, confirmed_end_date, confirmed_by, reason)
  values (p_ad_id, current_revision + 1, p_type, p_start, p_end, p_actor, p_reason)
  returning * into confirmation;
  return confirmation;
end;
$$;

revoke all on function public.confirm_portal_ad_schedule(uuid, uuid, integer, text, date, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.confirm_portal_ad_schedule(uuid, uuid, integer, text, date, date, text) to service_role;

commit;
