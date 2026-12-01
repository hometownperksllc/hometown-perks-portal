begin;

-- Delivery records are disposable inbox items. Audit and document history are retained separately.
create table public.portal_notification_records (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null check (char_length(btrim(event_key)) between 1 and 160),
  kind text not null check (kind in ('ad_proof_ready', 'ad_revision_requested', 'ad_approved', 'document_available')),
  ad_request_id uuid references public.ad_requests(id) on delete cascade,
  document_id uuid references public.merchant_documents(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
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

-- Invoker rights preserve the existing ad, document, merchant and admin visibility policies.
create function public.portal_notification_recipient_matches(
  p_recipient uuid, p_kind text, p_ad_id uuid, p_document_id uuid
)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case when current_user <> 'service_role' and p_recipient is distinct from (select auth.uid()) then false
  else case p_kind
    when 'ad_proof_ready' then exists (
      select from public.ad_requests where id = p_ad_id and user_id = p_recipient
    )
    when 'document_available' then exists (
      select from public.merchant_documents d join public.merchants m on m.id = d.merchant_id
      where d.id = p_document_id and m.user_id = p_recipient
    )
    when 'ad_revision_requested' then exists (
      select from public.portal_admin_users where user_id = p_recipient
    ) and exists (select from public.ad_requests where id = p_ad_id)
    when 'ad_approved' then exists (
      select from public.portal_admin_users where user_id = p_recipient
    ) and exists (select from public.ad_requests where id = p_ad_id)
    else false
  end end
$$;

create function public.guard_portal_notification_record()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not public.portal_notification_recipient_matches(new.recipient_user_id, new.kind, new.ad_request_id, new.document_id) then
      raise check_violation using message = 'The recipient is not eligible for this notification.';
    end if;
    new.created_at := clock_timestamp();
    new.read_at := null;
  else
    new.read_at := coalesce(old.read_at, greatest(old.created_at, clock_timestamp()));
  end if;
  return new;
end;
$$;

revoke all on function public.portal_notification_recipient_matches(uuid, text, uuid, uuid),
  public.guard_portal_notification_record() from public, anon, authenticated, service_role;
grant execute on function public.portal_notification_recipient_matches(uuid, text, uuid, uuid) to authenticated, service_role;

alter table public.portal_notification_records enable row level security;
revoke all on public.portal_notification_records from public, anon, authenticated, service_role;
grant select, insert on public.portal_notification_records to service_role;
grant select, update (read_at) on public.portal_notification_records to authenticated;

create policy "Read eligible notifications for own account" on public.portal_notification_records
  for select to authenticated using (
    recipient_user_id = (select auth.uid())
    and public.portal_notification_recipient_matches(recipient_user_id, kind, ad_request_id, document_id)
  );
create policy "Mark eligible own notifications read" on public.portal_notification_records
  for update to authenticated using (
    recipient_user_id = (select auth.uid())
    and public.portal_notification_recipient_matches(recipient_user_id, kind, ad_request_id, document_id)
  ) with check (
    recipient_user_id = (select auth.uid())
    and public.portal_notification_recipient_matches(recipient_user_id, kind, ad_request_id, document_id)
  );

create trigger guard_portal_notification_record before insert or update of read_at on public.portal_notification_records
  for each row execute function public.guard_portal_notification_record();

commit;
