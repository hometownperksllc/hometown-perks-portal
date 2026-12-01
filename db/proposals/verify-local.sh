#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# No host port, network route, mounted data, or external credentials.
container=$(docker run --rm --detach --pull=never --network none   --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT

psql() {
  docker exec -i "$container" psql -X -U postgres -v ON_ERROR_STOP=1 "$@"
}

for ((attempt = 0; attempt < 60; attempt++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done

# Minimal Supabase namespaces for running the checked-in development bootstrap locally.
psql -q <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (
  id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text, name text,
  created_at timestamptz not null default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(path text) returns text[] language sql immutable
  as $$ select (string_to_array(path, '/'))[1:cardinality(string_to_array(path, '/'))-1] $$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant all on storage.objects to service_role;
grant select on storage.objects to authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
SQL
bash ../development-bootstrap.sh | psql -q
psql -q -v seed=true < verify-local.sql
for migration in 20*.sql; do
  printf 'Checking %s\n' "$migration"
  psql -q < "$migration"
done
psql -q -v seed=false < verify-local.sql
psql -q < rollback.sql
psql -q <<'SQL'
do $$
begin
  assert to_regclass('public.ad_status_events') is null;
  assert to_regclass('public.portal_notification_records') is null;
  assert to_regprocedure('public.record_portal_ad_history()') is null;
  assert to_regprocedure('public.record_portal_document_event()') is null;
  assert to_regprocedure('public.guard_portal_lead_conversion()') is null;
  assert to_regprocedure('public.require_portal_owner(uuid)') is null;
  assert (select count(*) = 3 from auth.users);
  assert (select count(*) = 2 from public.merchants);
  assert (select count(*) = 1 from public.ad_requests where start_date = '2030-01-03' and admin_notes = 'Ready to review');
  assert (select count(*) = 1 from public.connect_plate_setups where slug = 'permanent-slug');
  assert (select count(*) = 1 from public.merchant_documents where storage_path = 'private/agreement.pdf');
  assert (select count(*) = 1 from public.advertiser_inquiries where contact_consent_at = '2026-11-25');
  assert (select count(*) = 2 from storage.objects);
end;
$$;
SQL
printf '%s\n' 'All seven proposals and their rollback passed the local PostgreSQL checks.'
