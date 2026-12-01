begin;

create table public.administrator_ad_notes (
  id uuid primary key default gen_random_uuid(),
  ad_request_id uuid not null references public.ad_requests(id) on delete cascade,
  author_user_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default statement_timestamp()
);

create index administrator_ad_notes_request_time_idx
  on public.administrator_ad_notes (ad_request_id, created_at desc, id);
create index administrator_ad_notes_author_idx
  on public.administrator_ad_notes (author_user_id) where author_user_id is not null;
alter table public.administrator_ad_notes enable row level security;
revoke all on public.administrator_ad_notes from public, anon, authenticated, service_role;
grant select, insert on public.administrator_ad_notes to service_role;

commit;
