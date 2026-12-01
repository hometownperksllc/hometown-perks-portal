begin;

create table public.portal_notification_records (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null check (char_length(btrim(event_key)) between 1 and 160),
  kind text not null check (kind in ('ad_proof_ready', 'ad_revision_requested', 'ad_approved', 'document_available')),
  ad_request_id uuid references public.ad_requests(id) on delete cascade,
  document_id uuid references public.merchant_documents(id) on delete cascade,
  created_at timestamptz not null default statement_timestamp(),
  read_at timestamptz,
  check (read_at >= created_at),
  check (case when kind = 'document_available' then document_id is not null and ad_request_id is null
    else ad_request_id is not null and document_id is null end),
  unique (recipient_user_id, event_key)
);

create index portal_notifications_recipient_time_idx
  on public.portal_notification_records (recipient_user_id, created_at desc, id);
create index portal_notifications_unread_idx
  on public.portal_notification_records (recipient_user_id, created_at desc) where read_at is null;
create index portal_notifications_ad_idx
  on public.portal_notification_records (ad_request_id) where ad_request_id is not null;
create index portal_notifications_document_idx
  on public.portal_notification_records (document_id) where document_id is not null;

alter table public.portal_notification_records enable row level security;
revoke all on public.portal_notification_records from public, anon, authenticated, service_role;
grant select, insert on public.portal_notification_records to service_role;
grant update (read_at) on public.portal_notification_records to service_role;

commit;
