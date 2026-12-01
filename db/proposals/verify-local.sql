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
begin
  foreach relation in array array[
    'ad_legacy_snapshots','ad_status_events','ad_communications','ad_proof_versions',
    'administrator_ad_notes','administrator_ad_note_revisions','ad_schedule_metadata',
    'advertiser_lead_workflow','advertiser_lead_activity','connect_plate_customization',
    'connect_plate_buttons','merchant_document_lifecycle','merchant_document_events','portal_notification_records'
  ] loop
    assert (select relrowsecurity from pg_class where oid = to_regclass('public.' || relation)), 'RLS missing: ' || relation;
    assert not has_table_privilege('anon', 'public.' || relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
    if relation <> 'portal_notification_records' then
      assert not has_table_privilege('authenticated', 'public.' || relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
    end if;
  end loop;
  assert not has_table_privilege('authenticated', 'public.administrator_ad_current_notes', 'SELECT');
  assert not has_function_privilege('authenticated', 'public.set_portal_ad_actor(uuid,uuid)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.require_portal_owner(uuid)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.add_portal_administrator_note(uuid,uuid,text)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.get_portal_connect_plate_buttons(uuid)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.record_portal_document_event()', 'EXECUTE');
  assert (select count(*) = 3 from auth.users);
  assert (select count(*) = 2 from public.merchants);
  assert (select count(*) = 1 from public.ad_requests where start_date = '2030-01-03' and admin_notes = 'Ready to review');
  assert (select count(*) = 1 from public.connect_plate_setups where slug = 'permanent-slug' and website = 'https://example.invalid');
  assert (select count(*) = 1 from public.merchant_documents where storage_path = 'private/agreement.pdf');
  assert (select count(*) = 1 from public.advertiser_inquiries where contact_consent_at = '2026-11-25');
  assert (select count(*) = 2 from storage.objects);
  assert not exists (select from public.ad_legacy_snapshots);
  assert not exists (select from public.ad_status_events);
  assert not exists (select from public.ad_communications);
  assert not exists (select from public.ad_proof_versions);
  assert not exists (select from public.merchant_document_events);
end;
$$;

set local role service_role;
do $$
declare
  merchant uuid := '00000000-0000-4000-8000-000000000001';
  other_merchant uuid := '00000000-0000-4000-8000-000000000002';
  owner_id uuid := '00000000-0000-4000-8000-000000000003';
  merchant_record uuid := '00000000-0000-4000-8000-000000000010';
  ad_id uuid := '00000000-0000-4000-8000-000000000020';
  other_ad uuid := '00000000-0000-4000-8000-000000000021';
  document_id uuid := '00000000-0000-4000-8000-000000000030';
  new_document uuid := '00000000-0000-4000-8000-000000000031';
  plate_id_value uuid := '00000000-0000-4000-8000-000000000040';
  lead_id uuid := '00000000-0000-4000-8000-000000000050';
  custom_button text := 'custom:00000000-0000-4000-8000-000000000099';
  note_id_value uuid;
  converted_before public.advertiser_lead_workflow;
  confirmation public.ad_schedule_metadata;
  agreement_state text;
begin
  begin
    perform public.set_portal_ad_actor(ad_id, other_merchant);
    raise exception 'cross-tenant advertisement attribution accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_portal_ad_actor(ad_id, merchant);
    update public.ad_requests set admin_notes = 'Wrong author' where id = ad_id;
    raise exception 'merchant authored an owner update';
  exception when insufficient_privilege then null;
  end;
  perform public.set_portal_ad_actor(ad_id, merchant);
  update public.ad_requests set status = 'Changes Requested', merchant_approval_status = 'Changes Requested',
    merchant_feedback = 'Please enlarge the headline.' where id = ad_id;
  perform public.set_portal_ad_actor(ad_id, owner_id);
  update public.ad_requests set status = 'Ready for Review', merchant_approval_status = null, merchant_feedback = null,
    admin_notes = 'Updated proof', preview_url = merchant::text || '/new.png' where id = ad_id;
  update public.ad_requests set status = status where id = ad_id;
  -- Legacy server write records the event time and leaves the author unknown.
  update public.ad_requests set admin_notes = 'Unattributed legacy write' where id = ad_id;
  assert (select count(*) = 1 from public.ad_legacy_snapshots
    where owner_update = 'Ready to review' and status = 'Ready for Review' and existing_approved_at is null);
  assert (select count(*) = 2 from public.ad_status_events where ad_request_id = ad_id);
  assert (select count(*) = 3 from public.ad_communications where ad_request_id = ad_id);
  assert (select array_agg(actor_user_id order by event_order) = array[merchant, owner_id, null::uuid]
    from public.ad_communications where ad_request_id = ad_id);
  assert (select array_agg(actor_role order by event_order) = array['merchant','owner']
    from public.ad_status_events where ad_request_id = ad_id);
  assert (select s.event_order < c.event_order and s.occurred_at = c.occurred_at
    from public.ad_status_events s cross join public.ad_communications c
    where s.ad_request_id = ad_id and s.status = 'Changes Requested' and c.direction = 'merchant_to_owner');
  assert (select count(*) = 1 from public.ad_proof_versions where published_at is null and actor_user_id is null and storage_path like '%/legacy.png');
  assert (select count(*) = 1 from public.ad_proof_versions where published_at is not null and actor_user_id = owner_id and storage_path like '%/new.png');
  begin
    delete from public.ad_requests where id = ad_id;
    raise exception 'advertisement deletion silently erased audit history';
  exception when foreign_key_violation then null;
  end;

  begin
    perform public.add_portal_administrator_note(merchant, ad_id, 'Merchant note');
    raise exception 'merchant created a private owner note';
  exception when insufficient_privilege then null;
  end;
  note_id_value := public.add_portal_administrator_note(owner_id, ad_id, 'Original private note');
  assert public.revise_portal_administrator_note(owner_id, note_id_value, 0, 'Corrected private note', 'Clarified detail') = 1;
  assert (select body = 'Corrected private note' and revision = 1 from public.administrator_ad_current_notes where id = note_id_value);
  begin
    perform public.revise_portal_administrator_note(owner_id, note_id_value, 0, 'Stale edit', 'Concurrent changes');
    raise exception 'stale note revision accepted';
  exception when serialization_failure then null;
  end;
  assert public.revise_portal_administrator_note(owner_id, note_id_value, 1, null, 'Remove from ordinary display') = 2;
  assert (select redacted and body is null from public.administrator_ad_current_notes where id = note_id_value);
  assert (select array_agg(action order by revision) = array['corrected', 'redacted']
    from public.administrator_ad_note_revisions where note_id = note_id_value);
  begin
    perform body from public.administrator_ad_notes where id = note_id_value;
    raise exception 'ordinary service could read an original redacted note';
  exception when insufficient_privilege then null;
  end;
  begin
    perform body from public.administrator_ad_note_revisions where note_id = note_id_value;
    raise exception 'ordinary service could read prior note text';
  exception when insufficient_privilege then null;
  end;
  assert not exists (select from public.ad_communications where body like '%private note%');
  begin
    perform public.revise_portal_administrator_note(owner_id, note_id_value, 2, 'Restore a redaction', 'Attempt');
    raise exception 'redacted note could be restored via ordinary editing';
  exception when serialization_failure then null;
  end;

  begin
    perform public.confirm_portal_ad_schedule(owner_id, ad_id, 0, 'seasonal', '2030-03-10', '2030-03-10');
    raise exception 'unapproved proof was scheduled';
  exception when check_violation then null;
  end;
  perform public.set_portal_ad_actor(ad_id, merchant);
  update public.ad_requests set status = 'Approved', merchant_approval_status = 'Approved', approved_at = clock_timestamp() where id = ad_id;
  begin
    perform public.confirm_portal_ad_schedule(merchant, ad_id, 0, 'seasonal', '2030-03-10', '2030-03-10');
    raise exception 'merchant confirmed a schedule';
  exception when insufficient_privilege then null;
  end;
  confirmation := public.confirm_portal_ad_schedule(owner_id, ad_id, 0, 'seasonal', '2030-03-10', '2030-03-10');
  assert confirmation.schedule_timezone = 'America/New_York';
  assert confirmation.starts_at = timestamptz '2030-03-10 05:00+00' and confirmation.ends_before = timestamptz '2030-03-11 04:00+00';
  begin
    perform public.confirm_portal_ad_schedule(owner_id, ad_id, 1, 'seasonal', '2030-03-11', '2030-03-10', 'Reversed');
    raise exception 'reversed dates accepted';
  exception when check_violation then null;
  end;
  confirmation := public.confirm_portal_ad_schedule(owner_id, ad_id, 1, 'seasonal', '2030-11-03', '2030-11-03', 'Owner rescheduled');
  assert confirmation.ends_before - confirmation.starts_at = interval '25 hours';
  assert (select count(*) = 2 from public.ad_schedule_metadata where ad_request_id = ad_id);
  assert (select status = 'Approved' and start_date = date '2030-01-03' from public.ad_requests where id = ad_id);
  begin
    perform public.confirm_portal_ad_schedule(owner_id, ad_id, 1, 'seasonal', '2030-11-03', '2030-11-03', 'Stale');
    raise exception 'stale schedule revision accepted';
  exception when serialization_failure then null;
  end;
  perform public.set_portal_ad_actor(other_ad, other_merchant);
  insert into public.ad_requests (id, user_id, business_name) values (other_ad, other_merchant, 'Second Shop');
  assert (select actor_user_id = other_merchant from public.ad_status_events where ad_request_id = other_ad);
  insert into storage.objects (bucket_id, name) values ('ad-previews', other_merchant::text || '/proof.png');
  update public.ad_requests set status = 'Approved', merchant_approval_status = 'Approved', approved_at = clock_timestamp(),
    preview_url = other_merchant::text || '/proof.png' where id = other_ad;
  confirmation := public.confirm_portal_ad_schedule(owner_id, other_ad, 0, 'seasonal', '2030-11-03', '2030-11-03');
  assert confirmation.revision = 1;

  perform public.save_portal_advertiser_lead(owner_id, lead_id, 0, 'new', null, false);
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 1, 'contacted', null, false, null, 'Manual call');
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 2, 'follow_up_needed', '2026-11-27 16:00+00', false);
  assert (select count(*) = 1 from public.get_due_portal_advertiser_follow_ups(owner_id, '2026-11-28'));
  assert not exists (select from public.get_due_portal_advertiser_follow_ups(owner_id, '2026-11-26'));
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 3, 'follow_up_needed', '2026-11-27 16:00+00', true);
  assert not exists (select from public.get_due_portal_advertiser_follow_ups(owner_id, '2026-11-28'));
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 4, 'interested', null, false);
  begin
    perform public.save_portal_advertiser_lead(owner_id, lead_id, 5, 'converted', null, false, merchant_record);
    raise exception 'conversion bypassed onboarding';
  exception when check_violation then null;
  end;
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 5, 'onboarding', null, false);
  begin
    perform public.save_portal_advertiser_lead(merchant, lead_id, 6, 'converted', null, false, merchant_record);
    raise exception 'merchant approved a lead conversion';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_portal_advertiser_lead(owner_id, lead_id, 6, 'converted', null, false);
    raise exception 'conversion accepted without a merchant';
  exception when check_violation then null;
  end;
  converted_before := public.save_portal_advertiser_lead(owner_id, lead_id, 6, 'converted', null, false, merchant_record, 'Owner approved');
  assert (select status = 'converted' and converted_by = owner_id and merchant_id = merchant_record
    from public.advertiser_lead_workflow where inquiry_id = lead_id);
  assert (select count(*) = 7 from public.advertiser_lead_activity where inquiry_id = lead_id);
  begin
    perform public.save_portal_advertiser_lead(owner_id, lead_id, 7, 'onboarding', null, false);
    raise exception 'the save routine reopened a converted lead';
  exception when check_violation then
    assert sqlerrm = 'Converted leads cannot be reopened or relinked.';
  end;
  begin
    perform public.save_portal_advertiser_lead(owner_id, lead_id, 7, 'converted', null, false,
      '00000000-0000-4000-8000-000000000011');
    raise exception 'the save routine relinked a converted lead';
  exception when check_violation then null;
  end;
  begin
    update public.advertiser_lead_workflow set status = 'interested',
      converted_at = null, converted_by = null, merchant_id = null where inquiry_id = lead_id;
    raise exception 'a direct update bypassed the terminal conversion guard';
  exception when check_violation then null;
  end;
  assert (select to_jsonb(w) = to_jsonb(converted_before) from public.advertiser_lead_workflow w where inquiry_id = lead_id);
  assert (select count(*) = 7 from public.advertiser_lead_activity where inquiry_id = lead_id);
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 7, 'converted', null, true, null, 'Archive converted lead');
  perform public.save_portal_advertiser_lead(owner_id, lead_id, 8, 'converted', null, false, null, 'Restore converted lead');
  assert (select archived_at is null and status = 'converted' and merchant_id = merchant_record
      and converted_at = converted_before.converted_at and converted_by = owner_id
    from public.advertiser_lead_workflow where inquiry_id = lead_id);
  assert (select count(*) = 9 from public.advertiser_lead_activity where inquiry_id = lead_id);
  begin
    delete from public.advertiser_inquiries where id = lead_id;
    raise exception 'inquiry deletion silently erased lead history';
  exception when foreign_key_violation then null;
  end;

  assert (select destination = 'https://example.invalid' from public.get_portal_connect_plate_buttons(plate_id_value) where button_type = 'website');
  insert into public.connect_plate_customization (plate_id, business_hours, accent_color, business_email)
    values (plate_id_value, 'Mon–Fri', '#142B73', 'contact@example.invalid');
  insert into public.connect_plate_buttons (plate_id, button_key, position, label, target_url) values
    (plate_id_value, 'website', 1, null, null),
    (plate_id_value, custom_button, 2, 'Menu', 'https://example.invalid/menu?view=mobile');
  perform public.reorder_portal_connect_plate_buttons(merchant, plate_id_value, array[custom_button,'website']);
  assert (select array_agg(button_key order by position) = array[custom_button,'website'] and
    array_agg(position order by position) = array[1,2] from public.connect_plate_buttons where plate_id = plate_id_value);
  assert (select array_agg(button_type order by display_order) = array['custom','website','email']
    from public.get_portal_connect_plate_buttons(plate_id_value));
  perform public.reorder_portal_connect_plate_buttons(merchant, plate_id_value, array['website',custom_button]);
  assert (select array_agg(button_key order by position) = array['website',custom_button] and
    array_agg(position order by position) = array[1,2] from public.connect_plate_buttons where plate_id = plate_id_value);
  assert (select destination = 'contact@example.invalid' from public.get_portal_connect_plate_buttons(plate_id_value) where button_type = 'email');
  assert (select slug = 'permanent-slug' and website = 'https://example.invalid'
    from public.connect_plate_setups where id = plate_id_value);
  begin
    perform public.reorder_portal_connect_plate_buttons(other_merchant, plate_id_value, array['website',custom_button]);
    raise exception 'another merchant could reorder buttons';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.reorder_portal_connect_plate_buttons(merchant, plate_id_value, array['website','website']);
    raise exception 'duplicated order allowed';
  exception when check_violation then null;
  end;
  begin
    update public.connect_plate_buttons set target_url = 'https://example.invalid@different.invalid'
      where plate_id = plate_id_value and button_key = custom_button;
    raise exception 'credentialed custom URL allowed';
  exception when check_violation then null;
  end;
  begin
    update public.connect_plate_buttons set target_url = 'https://different.invalid'
      where plate_id = plate_id_value and button_key = 'website';
    raise exception 'built-in destination overridden';
  exception when check_violation then null;
  end;
  assert not public.portal_connect_https('javascript:alert(1)');
  assert not public.portal_connect_https('https://example.invalid/menu%0d%0a');

  insert into public.merchant_documents (id, merchant_id, title, file_name, storage_path, file_size, uploaded_by) values
    (new_document, merchant_record, 'Terms', 'terms.pdf', 'private/terms.pdf', 1200, owner_id);
  update public.merchant_documents set title = 'Updated Terms' where id = new_document;
  perform public.save_portal_document_lifecycle(owner_id, document_id, 0, 'agreement', 'pending', null, false);
  foreach agreement_state in array array['signed', 'active', 'expired', 'terminated', 'superseded'] loop
    perform public.save_portal_document_lifecycle(owner_id, document_id,
      (select revision from public.merchant_document_lifecycle d where d.document_id = '00000000-0000-4000-8000-000000000030'),
      'agreement', agreement_state, '2026-11-01', false);
  end loop;
  begin
    perform public.save_portal_document_lifecycle(merchant, document_id, 6, 'agreement', 'superseded', '2026-11-01', true);
    raise exception 'merchant could archive an owner document';
  exception when insufficient_privilege then null;
  end;
  perform public.save_portal_document_lifecycle(owner_id, document_id, 6, 'agreement', 'superseded', '2026-11-01', true);
  assert (select archived_at is not null from public.merchant_document_lifecycle where merchant_document_lifecycle.document_id = '00000000-0000-4000-8000-000000000030');
  perform public.save_portal_document_lifecycle(owner_id, document_id, 7, 'agreement', 'superseded', '2026-11-01', false);
  assert (select archived_at is null and agreement_status = 'superseded' and signed_on = '2026-11-01' from public.merchant_document_lifecycle);
  assert (select count(*) = 2 from public.merchant_document_events where kind in ('archived', 'restored') and actor_user_id = owner_id);
  assert (select count(*) = 2 from public.merchant_document_events where kind in ('uploaded', 'renamed'));
  assert (select storage_path = 'private/agreement.pdf' from public.merchant_documents where id = document_id);
  perform public.save_portal_document_lifecycle(owner_id, new_document, 0, 'agreement', 'pending', null, true);
  begin
    delete from public.merchant_documents where id = document_id;
    raise exception 'document deletion silently erased history';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.portal_notification_records (recipient_user_id, event_key, kind, ad_request_id)
    values (other_merchant, 'wrong-tenant', 'ad_proof_ready', ad_id);
    raise exception 'notification can be created for the wrong tenant';
  exception when check_violation then null;
  end;
  begin
    insert into public.portal_notification_records (recipient_user_id, event_key, kind, ad_request_id)
    values (other_merchant, 'wrong-owner', 'ad_approved', ad_id);
    raise exception 'owner notification can target a merchant';
  exception when check_violation then null;
  end;
  insert into public.portal_notification_records (recipient_user_id, event_key, kind, ad_request_id) values
    (merchant, 'event:proof-1', 'ad_proof_ready', ad_id),
    (owner_id, 'event:approval-1', 'ad_approved', ad_id);
  insert into public.portal_notification_records (recipient_user_id, event_key, kind, ad_request_id)
    values (merchant, 'event:proof-1', 'ad_proof_ready', ad_id) on conflict (recipient_user_id, event_key) do nothing;
  insert into public.portal_notification_records (recipient_user_id, event_key, kind, document_id)
    values (merchant, 'event:document-1', 'document_available', document_id);
  assert (select count(*) = 3 from public.portal_notification_records);
  assert not exists (select from public.portal_notification_records where read_at is not null);
end;
$$;
reset role;
do $$
begin
  assert (select count(*) = 1 from public.administrator_ad_notes where body = 'Original private note');
  assert (select count(*) = 1 from public.administrator_ad_note_revisions
    where body = 'Corrected private note' and editor_user_id = '00000000-0000-4000-8000-000000000003');
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare first_read timestamptz;
begin
  assert (select count(*) = 1 from public.ad_requests);
  assert (select count(*) = 2 from public.merchant_documents);
  assert exists (select from public.merchant_documents where id = '00000000-0000-4000-8000-000000000031');
  assert (select count(*) = 1 from storage.objects where bucket_id = 'ad-previews' and name like '%/new.png');
  assert not exists (select from storage.objects where name like '%/legacy.png');
  assert (select count(*) = 2 from public.portal_notification_records);
  assert not public.portal_notification_recipient_matches(
    '00000000-0000-4000-8000-000000000003', 'ad_approved', '00000000-0000-4000-8000-000000000020', null);
  begin
    update public.portal_notification_records set kind = 'ad_approved';
    raise exception 'merchant could change notification type';
  exception when insufficient_privilege then null;
  end;
  update public.portal_notification_records set read_at = '1999-01-01'
    where event_key = 'event:proof-1' returning read_at into first_read;
  assert first_read >= transaction_timestamp();
  update public.portal_notification_records set read_at = null where event_key = 'event:proof-1';
  assert (select read_at = first_read from public.portal_notification_records where event_key = 'event:proof-1');
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  assert (select count(*) = 1 from public.ad_requests);
  assert not exists (select from public.merchant_documents);
  assert not exists (select from storage.objects where name like '%/new.png');
  assert not exists (select from public.portal_notification_records);
  update public.portal_notification_records set read_at = clock_timestamp();
  assert not found;
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
do $$
begin
  assert (select count(*) = 2 from public.merchant_documents);
  assert (select count(*) = 3 from storage.objects where bucket_id = 'ad-previews');
  assert (select count(*) = 1 from public.portal_notification_records where kind = 'ad_approved');
end;
$$;
reset role;
delete from public.portal_admin_users where user_id = '00000000-0000-4000-8000-000000000003';
set local role authenticated;
do $$
begin
  assert not exists (select from public.portal_notification_records);
end;
$$;
rollback;
\endif
