#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# The historical review starts from the pre-migration schema and seeds before applying
# the seven drafts. Keep that sequence when the canonical bootstrap already includes them.
if ! compgen -G '20*_ad_audit_history.sql' >/dev/null; then
  reviewed=$(mktemp -d)
  trap 'rm -rf -- "$reviewed"' EXIT
  git -C ../.. archive e60ab2b7ad9faea143ae180065ae9db5f41fe72b db | tar -x -C "$reviewed"
  bash "$reviewed/db/proposals/verify-local.sh"
  exit
fi

# No published port, external network route, mounted data or real credentials.
container=$(docker run --rm --detach --pull=never --network none   --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17)
api_container=''
cleanup() {
  if [[ -n "$api_container" ]]; then docker rm -f "$api_container" >/dev/null 2>&1 || true; fi
  docker rm -f "$container" >/dev/null 2>&1 || true
}
trap cleanup EXIT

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
# This fixture function demonstrates one RPC request. It is never applied with the proposals.
printf '%s\n' 'Checking ad actor context through isolated PostgREST'
psql -q <<'SQL'
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;
insert into public.ad_requests (id, user_id, business_name)
values ('00000000-0000-4000-8000-000000000059', '00000000-0000-4000-8000-000000000001', 'Synthetic transaction fixture');
create function public.verify_local_save_ad_update(p_ad_id uuid, p_actor uuid, p_body text, p_fail boolean)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform public.require_portal_owner(p_actor);
  perform public.set_portal_ad_actor(p_ad_id, p_actor);
  update public.ad_requests set status = 'In Design', admin_notes = p_body where id = p_ad_id;
  if p_fail then raise invalid_parameter_value using message = 'Synthetic failure after update'; end if;
end;
$$;
revoke execute on function public.verify_local_save_ad_update(uuid, uuid, text, boolean) from public;
grant execute on function public.verify_local_save_ad_update(uuid, uuid, text, boolean) to service_role;
SQL
export PORTAL_TEST_JWT_SECRET
PORTAL_TEST_JWT_SECRET=$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
export PGRST_JWT_SECRET="$PORTAL_TEST_JWT_SECRET"
api_container=$(docker run --rm --detach --pull=never --network "container:$container" \
  --env PGRST_JWT_SECRET --env PGRST_DB_URI=postgresql://authenticator@127.0.0.1:5432/postgres \
  --env PGRST_DB_SCHEMAS=public --env PGRST_DB_ANON_ROLE=anon --env PGRST_SERVER_HOST=127.0.0.1 \
  ghcr.io/supabase/postgrest:v16.6)
if ! node verify-attribution-http.mjs "$container"; then
  docker logs "$api_container" >&2 || true
  exit 1
fi
docker rm -f "$api_container" >/dev/null
api_container=''
unset PORTAL_TEST_JWT_SECRET PGRST_JWT_SECRET

psql -q <<'SQL'
do $$
begin
  assert (select count(*) = 1 from public.ad_status_events
    where ad_request_id = '00000000-0000-4000-8000-000000000059'
    and status = 'In Design' and actor_role = 'owner' and actor_user_id = '00000000-0000-4000-8000-000000000003');
  assert (select count(*) = 2 from public.ad_communications where ad_request_id = '00000000-0000-4000-8000-000000000059');
  assert (select count(*) = 1 from public.ad_communications where body = 'Single authenticated transaction'
    and actor_user_id = '00000000-0000-4000-8000-000000000003');
  assert (select count(*) = 1 from public.ad_communications where body = 'Legacy write after separate RPC' and actor_user_id is null);
end;
$$;
drop function public.verify_local_save_ad_update(uuid, uuid, text, boolean);
SQL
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
  assert to_regprocedure('public.verify_local_save_ad_update(uuid,uuid,text,boolean)') is null;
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
