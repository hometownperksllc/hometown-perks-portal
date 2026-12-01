begin;

create table public.merchant_document_lifecycle (
  document_id uuid primary key references public.merchant_documents(id) on delete cascade,
  category text check (category ~ '^[a-z][a-z0-9_]{0,47}$'),
  agreement_status text check (agreement_status in ('awaiting_signature', 'signed', 'superseded')),
  signed_on date,
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  check (signed_on is null or (agreement_status is not null and agreement_status in ('signed', 'superseded'))),
  check (archived_at is not null or archived_by is null)
);

create table public.merchant_document_events (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.merchant_documents(id) on delete cascade,
  kind text not null check (kind in ('uploaded', 'renamed', 'lifecycle_changed')),
  actor_user_id uuid references auth.users(id) on delete set null,
  before_state jsonb,
  after_state jsonb not null,
  recorded_at timestamptz not null default statement_timestamp()
);

create index merchant_document_lifecycle_archive_actor_idx
  on public.merchant_document_lifecycle (archived_by) where archived_by is not null;
create index merchant_document_events_document_time_idx
  on public.merchant_document_events (document_id, recorded_at desc, id);
create index merchant_document_events_actor_idx
  on public.merchant_document_events (actor_user_id) where actor_user_id is not null;

alter table public.merchant_document_lifecycle enable row level security;
alter table public.merchant_document_events enable row level security;
revoke all on public.merchant_document_lifecycle, public.merchant_document_events
  from public, anon, authenticated, service_role;
grant select, insert, update on public.merchant_document_lifecycle to service_role;
grant select, insert on public.merchant_document_events to service_role;

create function public.record_portal_document_event()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_table_name = 'merchant_documents' then
    if tg_op = 'INSERT' then
      insert into public.merchant_document_events (document_id, kind, actor_user_id, after_state)
      values (new.id, 'uploaded', new.uploaded_by,
        jsonb_build_object('title', new.title, 'file_name', new.file_name, 'file_size', new.file_size));
    elsif old.title is distinct from new.title then
      insert into public.merchant_document_events (document_id, kind, before_state, after_state)
      values (new.id, 'renamed', jsonb_build_object('title', old.title), jsonb_build_object('title', new.title));
    end if;
  elsif tg_op = 'INSERT' then
    insert into public.merchant_document_events (document_id, kind, after_state)
    values (new.document_id, 'lifecycle_changed', to_jsonb(new) - 'archived_by' - 'document_id');
  elsif (to_jsonb(old) - 'archived_by') is distinct from (to_jsonb(new) - 'archived_by') then
    insert into public.merchant_document_events (document_id, kind, before_state, after_state)
    values (new.document_id, 'lifecycle_changed',
      to_jsonb(old) - 'archived_by' - 'document_id', to_jsonb(new) - 'archived_by' - 'document_id');
  end if;
  return new;
end;
$$;

revoke all on function public.record_portal_document_event() from public, anon, authenticated, service_role;
create trigger record_portal_document_event after insert or update of title on public.merchant_documents
  for each row execute function public.record_portal_document_event();
create trigger record_portal_document_lifecycle after insert or update on public.merchant_document_lifecycle
  for each row execute function public.record_portal_document_event();

commit;
