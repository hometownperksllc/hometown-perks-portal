-- Run after the development seed. All mutations in this check are rolled back.
begin;
do $$
begin
  if not exists (select from public.enrollment_settings where id and not enabled) then
    raise exception 'Expected paid enrollment to be disabled';
  end if;
  if (select count(*) from storage.buckets where id in (
    'ad-request-files','ad-previews','host-agreements','merchant-documents'
  ) and not public) <> 4 then
    raise exception 'Expected four private buckets';
  end if;
  if has_table_privilege('anon', 'public.advertiser_inquiries', 'SELECT')
    or has_function_privilege('authenticated',
      'public.save_advertiser_inquiry(uuid,text,text,text,text,text,text,boolean)', 'EXECUTE') then
    raise exception 'Inquiry access was granted to a browser role';
  end if;
end
$$;

insert into public.ad_requests(id, user_id, business_name)
select 'a1100000-3333-4333-8333-333333333333', id, 'Second test account'
from auth.users where email = 'owner@example.test';

select set_config('request.jwt.claim.sub', id::text, true)
from auth.users where email = 'merchant@example.test';
set local role authenticated;

do $$
begin
  if exists (select from public.ad_requests where id = 'a1100000-3333-4333-8333-333333333333')
    or not exists (select from public.ad_requests where id = 'a1100000-1111-4111-8111-111111111111') then
    raise exception 'Merchant ad visibility is incorrect';
  end if;
  if exists (select from public.portal_admin_users) then
    raise exception 'Merchant can read another account''s owner membership';
  end if;
  update public.ad_requests set merchant_approval_status = 'Approved'
  where id = 'a1100000-1111-4111-8111-111111111111';
  if not found then
    raise exception 'Merchant cannot review their own ad';
  end if;
  begin
    update public.ad_requests set status = 'Running';
    raise exception 'Merchant can update admin-controlled status';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

reset role;
select set_config('request.jwt.claim.sub', id::text, true)
from auth.users where email = 'owner@example.test';
set local role authenticated;

do $$
begin
  if not exists (select from public.ad_requests where id = 'a1100000-1111-4111-8111-111111111111') then
    raise exception 'Owner cannot read merchant ad requests';
  end if;
end
$$;

reset role;
set local role service_role;
do $$
begin
  if public.save_advertiser_inquiry(
    'a1100000-4444-4444-8444-444444444444', 'Example Shop', 'Example Contact',
    'test-inquiry@example.test', '', 'Example County', '', false
  ) <> 'saved' then
    raise exception 'Server-side inquiry save did not succeed';
  end if;
end
$$;
rollback;
