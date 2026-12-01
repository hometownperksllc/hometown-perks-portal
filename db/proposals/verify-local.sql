\if :seed
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
insert into public.portal_admin_users (user_id) values ('00000000-0000-4000-8000-000000000003');
insert into public.merchants (id, user_id, business_name, email) values
  ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000001', 'Synthetic Shop', 'merchant@example.invalid'),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000002', 'Second Shop', 'second@example.invalid');
insert into public.ad_requests (id, user_id, business_name, status, start_date, admin_notes, preview_url) values
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000001', 'Synthetic Shop',
    'Ready for Review', '2030-01-03', 'Ready to review', '00000000-0000-4000-8000-000000000001/legacy.png');
insert into storage.objects (bucket_id, name) values
  ('ad-previews', '00000000-0000-4000-8000-000000000001/legacy.png'),
  ('ad-previews', '00000000-0000-4000-8000-000000000001/new.png');
insert into public.merchant_documents (id, merchant_id, title, file_name, storage_path, file_size, uploaded_by) values
  ('00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000010', 'Agreement', 'agreement.pdf',
    'private/agreement.pdf', 1200, '00000000-0000-4000-8000-000000000003');
insert into public.connect_plate_setups (id, user_id, slug, business_display_name, website) values
  ('00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-000000000001', 'permanent-slug', 'Synthetic Shop',
    'https://example.invalid');
insert into public.advertiser_inquiries (id, business_name, contact_name, email, service_area, contact_consent_at) values
  ('00000000-0000-4000-8000-000000000050', 'Synthetic Lead', 'Test Person', 'lead@example.invalid', 'Test Area', '2026-11-25');
\else
begin;
do $$
declare
  relation text;
  party text;
begin
  foreach relation in array array[
    'ad_status_events','ad_communications','ad_proof_versions','administrator_ad_notes','ad_schedule_metadata',
    'advertiser_lead_workflow','advertiser_lead_activity','connect_plate_customization','connect_plate_buttons',
    'merchant_document_lifecycle','merchant_document_events','portal_notification_records'
  ] loop
    assert (select relrowsecurity from pg_class where oid = to_regclass('public.' || relation)), 'RLS missing on ' || relation;
    foreach party in array array['anon', 'authenticated'] loop
      assert not has_table_privilege(party, 'public.' || relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
        party || ' can reach ' || relation;
    end loop;
  end loop;
  assert not has_function_privilege('authenticated', 'public.record_portal_ad_history()', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.record_portal_document_event()', 'EXECUTE');
  assert (select count(*) = 3 from auth.users);
  assert (select count(*) = 2 from public.merchants);
  assert (select count(*) = 1 from public.ad_requests where start_date = '2030-01-03' and admin_notes = 'Ready to review');
  assert (select count(*) = 1 from public.connect_plate_setups where slug = 'permanent-slug' and website = 'https://example.invalid');
  assert (select count(*) = 1 from public.merchant_documents where storage_path = 'private/agreement.pdf');
  assert (select count(*) = 1 from public.advertiser_inquiries where contact_consent_at = '2026-11-25');
  assert (select count(*) = 2 from storage.objects);
  assert not exists (select from public.ad_status_events);
  assert not exists (select from public.ad_communications);
  assert not exists (select from public.ad_proof_versions);
  assert not exists (select from public.merchant_document_events);
end;
$$;

set local role service_role;
update public.ad_requests set status = 'Changes Requested', merchant_approval_status = 'Changes Requested',
  merchant_feedback = 'Please enlarge the headline.';
update public.ad_requests set status = 'Ready for Review', merchant_approval_status = null, merchant_feedback = null,
  admin_notes = 'Updated proof', preview_url = '00000000-0000-4000-8000-000000000001/new.png';
update public.ad_requests set status = status, admin_notes = admin_notes;
insert into public.administrator_ad_notes (ad_request_id, author_user_id, body)
  values ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000003', 'Private note');
insert into public.ad_schedule_metadata (ad_request_id, ad_type, confirmed_start_date, confirmed_end_date, confirmed_at, confirmed_by)
  values ('00000000-0000-4000-8000-000000000020', 'seasonal', '2030-01-04', '2030-01-04', now(), '00000000-0000-4000-8000-000000000003');
insert into public.advertiser_lead_workflow (inquiry_id, status, converted_at, merchant_id) values
  ('00000000-0000-4000-8000-000000000050', 'converted', now(), '00000000-0000-4000-8000-000000000010');
insert into public.advertiser_lead_activity (inquiry_id, kind, details) values
  ('00000000-0000-4000-8000-000000000050', 'merchant_linked', 'Linked to existing merchant');
insert into public.connect_plate_customization (plate_id, business_hours, accent_color) values
  ('00000000-0000-4000-8000-000000000040', 'Mon–Fri', '#142B73');
insert into public.connect_plate_buttons (plate_id, button_key, position, label, target_url) values
  ('00000000-0000-4000-8000-000000000040', 'website', 1, null, null),
  ('00000000-0000-4000-8000-000000000040', 'custom:00000000-0000-4000-8000-000000000099', 2, 'Menu', 'https://example.invalid/menu');
update public.connect_plate_buttons set position = 3 - position;
insert into public.merchant_documents (id, merchant_id, title, file_name, storage_path, file_size, uploaded_by) values
  ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000010', 'Terms', 'terms.pdf',
    'private/terms.pdf', 1200, '00000000-0000-4000-8000-000000000003');
update public.merchant_documents set title = 'Signed Terms' where id = '00000000-0000-4000-8000-000000000031';
insert into public.merchant_document_lifecycle (document_id, category, agreement_status, archived_at, archived_by)
  values ('00000000-0000-4000-8000-000000000031', 'agreement', 'signed', now(), '00000000-0000-4000-8000-000000000003');
update public.merchant_document_lifecycle set archived_at = null, archived_by = null;
insert into public.portal_notification_records (recipient_user_id, event_key, kind, ad_request_id) values
  ('00000000-0000-4000-8000-000000000001', 'event:proof-1', 'ad_proof_ready', '00000000-0000-4000-8000-000000000020')
  on conflict (recipient_user_id, event_key) do nothing;
insert into public.portal_notification_records (recipient_user_id, event_key, kind, ad_request_id) values
  ('00000000-0000-4000-8000-000000000001', 'event:proof-1', 'ad_proof_ready', '00000000-0000-4000-8000-000000000020')
  on conflict (recipient_user_id, event_key) do nothing;
update public.portal_notification_records set read_at = statement_timestamp() where event_key = 'event:proof-1';

do $$
begin
  assert (select count(*) = 2 from public.ad_status_events);
  assert (select count(*) = 2 from public.ad_communications);
  assert (select count(*) = 1 from public.ad_communications where direction = 'merchant_to_owner');
  assert (select count(*) = 1 from public.ad_proof_versions where legacy_observation and storage_path like '%/legacy.png');
  assert (select count(*) = 1 from public.ad_proof_versions where not legacy_observation and storage_path like '%/new.png');
  assert (select count(*) = 1 from public.administrator_ad_notes where body = 'Private note');
  assert not exists (select from public.ad_communications where body = 'Private note');
  assert (select count(*) = 1 from public.advertiser_lead_workflow where status = 'converted' and merchant_id is not null);
  begin
    update public.advertiser_lead_workflow set merchant_id = null, converted_at = converted_at + interval '1 minute';
    raise exception 'new conversion accepted without a merchant';
  exception when check_violation then null;
  end;
  assert (select count(*) = 1 from public.ad_requests where status = 'Ready for Review' and start_date = '2030-01-03');
  assert (select count(*) = 1 from public.connect_plate_buttons where button_key = 'website' and position = 2);
  assert (select count(*) = 4 from public.merchant_document_events);
  assert (select count(*) = 1 from public.merchant_documents where storage_path = 'private/terms.pdf');
  assert (select count(*) = 1 from public.portal_notification_records where read_at is not null);
  begin
    update public.ad_schedule_metadata set confirmed_end_date = '2030-01-02';
    raise exception 'reversed schedule accepted';
  exception when check_violation then null;
  end;
  begin
    update public.connect_plate_buttons set target_url = 'javascript:alert(1)' where button_key like 'custom:%';
    raise exception 'non-HTTPS custom link accepted';
  exception when check_violation then null;
  end;
  begin
    update public.portal_notification_records set kind = 'ad_approved';
    raise exception 'notification kind editable by service role';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
begin
  assert (select count(*) = 1 from public.ad_requests);
  assert (select count(*) = 2 from public.merchant_documents);
  assert (select count(*) = 1 from storage.objects where bucket_id = 'ad-previews' and name like '%/new.png');
  assert not exists (select from storage.objects where name like '%/legacy.png');
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  assert not exists (select from public.ad_requests);
  assert not exists (select from public.merchant_documents);
  assert not exists (select from storage.objects where bucket_id = 'ad-previews');
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
do $$
begin
  assert (select count(*) = 2 from public.merchant_documents);
  assert (select count(*) = 2 from storage.objects where bucket_id = 'ad-previews');
end;
$$;
rollback;
\endif
