begin;

create table public.merchant_document_lifecycle (
  document_id uuid primary key references public.merchant_documents(id) on delete restrict,
  category text check (category ~ '^[a-z][a-z0-9_]{0,47}$'),
  agreement_status text check (agreement_status in ('pending', 'signed', 'active', 'expired', 'terminated', 'superseded')),
  signed_on date,
  archived_at timestamptz,
  archived_by uuid,
  changed_by uuid not null,
  revision integer not null default 1 check (revision > 0),
  check (signed_on is null or (agreement_status is not null and agreement_status <> 'pending')),
  check ((archived_at is null) = (archived_by is null))
);

create table public.merchant_document_events (
  event_order bigint generated always as identity primary key,
  document_id uuid not null references public.merchant_documents(id) on delete restrict,
  kind text not null check (kind in ('uploaded', 'renamed', 'lifecycle_changed', 'archived', 'restored')),
  actor_user_id uuid,
  before_state jsonb,
  after_state jsonb not null,
  recorded_at timestamptz not null default clock_timestamp()
);

create index merchant_document_events_document_order_idx on public.merchant_document_events (document_id, event_order);
alter table public.merchant_document_lifecycle enable row level security;
alter table public.merchant_document_events enable row level security;
revoke all on public.merchant_document_lifecycle, public.merchant_document_events
  from public, anon, authenticated, service_role;
revoke all on sequence public.merchant_document_events_event_order_seq from public, anon, authenticated, service_role;
grant usage on sequence public.merchant_document_events_event_order_seq to service_role;
grant select, insert, update on public.merchant_document_lifecycle to service_role;
grant select, insert on public.merchant_document_events to service_role;

create function public.record_portal_document_event()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  previous public.merchant_document_lifecycle;
  action text;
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
  else
    if tg_op = 'UPDATE' then previous := old; end if;
    perform public.require_portal_owner(new.changed_by);
    action := case
      when previous.archived_at is null and new.archived_at is not null then 'archived'
      when previous.archived_at is not null and new.archived_at is null then 'restored'
      else 'lifecycle_changed'
    end;
    insert into public.merchant_document_events (document_id, kind, actor_user_id, before_state, after_state)
    values (new.document_id, action, new.changed_by,
      case when previous.document_id is not null then to_jsonb(previous) - 'document_id' end,
      to_jsonb(new) - 'document_id');
  end if;
  return new;
end;
$$;

create function public.save_portal_document_lifecycle(
  p_actor uuid, p_document_id uuid, p_expected_revision integer, p_category text,
  p_agreement_status text, p_signed_on date, p_archived boolean
)
returns public.merchant_document_lifecycle language plpgsql security invoker set search_path = '' as $$
declare
  previous public.merchant_document_lifecycle;
  saved public.merchant_document_lifecycle;
begin
  perform public.require_portal_owner(p_actor);
  perform 1 from public.merchant_documents where id = p_document_id for update;
  if not found then raise no_data_found; end if;
  select * into previous from public.merchant_document_lifecycle where document_id = p_document_id;
  if p_expected_revision is distinct from coalesce(previous.revision, 0) then
    raise serialization_failure using message = 'The document changed. Reload before saving.';
  end if;
  if p_archived is null then
    raise check_violation using message = 'Archive state is required.';
  end if;
  insert into public.merchant_document_lifecycle
    (document_id, category, agreement_status, signed_on, archived_at, archived_by, changed_by, revision)
  values (p_document_id, p_category, p_agreement_status, p_signed_on,
    case when p_archived then coalesce(previous.archived_at, clock_timestamp()) end,
    case when p_archived then coalesce(previous.archived_by, p_actor) end,
    p_actor, coalesce(previous.revision, 0) + 1)
  on conflict (document_id) do update
  set category = excluded.category, agreement_status = excluded.agreement_status,
    signed_on = excluded.signed_on, archived_at = excluded.archived_at, archived_by = excluded.archived_by,
    changed_by = excluded.changed_by, revision = excluded.revision
  returning * into saved;
  return saved;
end;
$$;

revoke all on function public.record_portal_document_event(),
  public.save_portal_document_lifecycle(uuid, uuid, integer, text, text, date, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.save_portal_document_lifecycle(uuid, uuid, integer, text, text, date, boolean) to service_role;

create trigger record_portal_document_event after insert or update of title on public.merchant_documents
  for each row execute function public.record_portal_document_event();
create trigger record_portal_document_lifecycle after insert or update on public.merchant_document_lifecycle
  for each row execute function public.record_portal_document_event();

commit;
