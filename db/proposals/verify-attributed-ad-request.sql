-- Run only in an isolated database seeded by the existing review harness.
begin;
set local role service_role;
do $$
declare
  merchant uuid := '00000000-0000-4000-8000-000000000001';
  unrelated uuid := '00000000-0000-4000-8000-000000000002';
  owner_id uuid := '00000000-0000-4000-8000-000000000003';
  ad_id uuid := '00000000-0000-4000-8000-000000000061';
  snap jsonb := '{"status":"Request Submitted","preview_url":null,"merchant_approval_status":null}';
  proof text := merchant::text || '/' || ad_id::text || '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-proof.png';
  saved public.ad_requests;
begin
  assert not has_function_privilege('authenticated','public.write_attributed_ad_request(uuid,uuid,text,jsonb,jsonb)','EXECUTE');
  select * into strict saved from public.write_attributed_ad_request(merchant,ad_id,'submit',
    '{"promotion_title":"Synthetic winter offer","uploaded_files":[]}');
  assert saved.user_id = merchant;
  assert (select actor_user_id = merchant from public.ad_status_events where ad_request_id=ad_id and status='Request Submitted');
  select * into strict saved from public.write_attributed_ad_request(owner_id,ad_id,'owner_update',
    jsonb_build_object('status','Ready for Review','preview_url',proof,'admin_notes','Proof is ready'),snap);
  assert saved.preview_url=proof;
  assert (select actor_user_id=owner_id from public.ad_communications where ad_request_id=ad_id and body='Proof is ready');
  assert (select actor_user_id=owner_id from public.ad_proof_versions where ad_request_id=ad_id);
  assert (select recipient_user_id=merchant from public.portal_notification_records where ad_request_id=ad_id and kind='ad_proof_ready');
  assert not exists(select from public.write_attributed_ad_request(owner_id,ad_id,'owner_update',
    '{"admin_notes":"Stale"}',snap));
  snap := jsonb_build_object('status','Ready for Review','preview_url',proof,'merchant_approval_status',null);
  assert not exists(select from public.write_attributed_ad_request(unrelated,ad_id,'review',
    '{"status":"Changes Requested","merchant_approval_status":"Changes Requested"}',snap));
  select * into strict saved from public.write_attributed_ad_request(merchant,ad_id,'review',
    '{"status":"Changes Requested","merchant_approval_status":"Changes Requested","merchant_feedback":"Please update the headline."}',snap);
  assert saved.status='Changes Requested';
  assert (select actor_user_id=merchant from public.ad_communications where ad_request_id=ad_id and direction='merchant_to_owner');
  assert (select recipient_user_id=owner_id from public.portal_notification_records where ad_request_id=ad_id and kind='ad_revision_requested');
  begin
    perform * from public.write_attributed_ad_request(owner_id,ad_id,'owner_update',
      '{"status":"Ready for Review","preview_url":"invalid-proof","merchant_approval_status":null,"admin_notes":"Do not persist"}',
      jsonb_build_object('status','Changes Requested','preview_url',proof,'merchant_approval_status','Changes Requested'));
    raise exception 'The invalid proof did not fail';
  exception when invalid_parameter_value then null;
  end;
  assert not exists(select from public.ad_communications where body='Do not persist');
  assert (select preview_url=proof and status='Changes Requested' from public.ad_requests where id=ad_id);
  update public.ad_requests set admin_notes='Legacy update' where id=ad_id;
  assert (select actor_user_id is null from public.ad_communications where ad_request_id=ad_id and body='Legacy update');
end;
$$;
rollback;
