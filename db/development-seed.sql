-- Run after the bootstrap, in hometown-perks-development only.
-- Create and confirm these two Auth test users before running this seed:
-- merchant@example.test and owner@example.test.
begin;
do $$
declare
  merchant_user uuid;
  owner_user uuid;
  merchant_id uuid;
begin
  select id into strict merchant_user from auth.users where email = 'merchant@example.test';
  select id into strict owner_user from auth.users where email = 'owner@example.test';

  insert into public.portal_admin_users(user_id) values (owner_user)
  on conflict (user_id) do nothing;

  insert into public.merchants(user_id, business_name, email, contact_name)
  values (merchant_user, 'Example Corner Shop', 'merchant@example.test', 'Example Merchant')
  on conflict (user_id) do update set user_id = excluded.user_id
  returning id into merchant_id;

  insert into public.connect_plate_setups(user_id, merchant_id, slug, business_display_name, website)
  values (merchant_user, merchant_id, 'example-corner-shop', 'Example Corner Shop', 'https://example.test')
  on conflict (user_id) do nothing;

  insert into public.ad_requests(id, user_id, business_name, promotion_title, promotion_details)
  values ('a1100000-1111-4111-8111-111111111111', merchant_user, 'Example Corner Shop',
    'Sample community promotion', 'Synthetic development fixture.')
  on conflict (id) do nothing;

  insert into public.screen_hosts(display_name) values ('Example Community Center')
  on conflict (display_name) do nothing;

  insert into public.advertiser_inquiries(id, business_name, contact_name, email, service_area)
  values ('a1100000-2222-4222-8222-222222222222', 'Example Bakery', 'Example Advertiser',
    'advertiser@example.test', 'Example County')
  on conflict (id) do nothing;
end
$$;
commit;
