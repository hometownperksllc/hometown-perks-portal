-- Review only. Requires explicit approval before applying to development.
begin;

create function public.write_attributed_ad_request(
  p_actor uuid, p_ad_id uuid, p_action text, p_values jsonb, p_expected jsonb default null
)
returns setof public.ad_requests
language plpgsql security invoker set search_path = '' as $$
declare
  previous public.ad_requests;
  values_to_save public.ad_requests;
  expected public.ad_requests;
  merchant_name text;
  saved public.ad_requests;
  notification_kind text;
  proof_digest text;
begin
  if p_actor is null or p_ad_id is null or jsonb_typeof(p_values) is distinct from 'object' then
    raise invalid_parameter_value;
  end if;
  if p_action = 'submit' then
    if p_values - array['promotion_title','start_date','end_date','promotion_details','request_month','uploaded_files'] <> '{}'::jsonb then
      raise invalid_parameter_value;
    end if;
    select business_name into strict merchant_name from public.merchants where user_id = p_actor;
    values_to_save := jsonb_populate_record(null::public.ad_requests,p_values);
    perform public.set_portal_ad_actor(p_ad_id,p_actor);
    return query insert into public.ad_requests
      (id,user_id,business_name,promotion_title,start_date,end_date,promotion_details,request_month,uploaded_files)
    values
      (p_ad_id,p_actor,merchant_name,values_to_save.promotion_title,values_to_save.start_date,values_to_save.end_date,
        values_to_save.promotion_details,values_to_save.request_month,values_to_save.uploaded_files)
    returning *;
    return;
  end if;

  if p_action is null or p_action not in ('owner_update','review') or
    jsonb_typeof(p_expected) is distinct from 'object' or
    not (p_expected ?& array['status','preview_url','merchant_approval_status']) or
    p_expected - array['status','preview_url','merchant_approval_status','admin_notes','approved_at','merchant_feedback'] <> '{}'::jsonb then
    raise invalid_parameter_value;
  end if;
  if p_action = 'owner_update' then
    perform public.require_portal_owner(p_actor);
    if p_values - array['status','admin_notes','preview_url','merchant_approval_status','approved_at'] <> '{}'::jsonb then
      raise invalid_parameter_value;
    end if;
  elsif p_values - array['status','merchant_approval_status','merchant_feedback','approved_at'] <> '{}'::jsonb then
    raise invalid_parameter_value;
  end if;

  select * into previous from public.ad_requests
    where id = p_ad_id and (p_action = 'owner_update' or user_id = p_actor) for update;
  if not found then return; end if;
  expected := jsonb_populate_record(null::public.ad_requests,p_expected);
  if exists (select 1 from jsonb_object_keys(p_expected) keys(key)
    where to_jsonb(previous)->keys.key is distinct from to_jsonb(expected)->keys.key) then
    return;
  end if;
  values_to_save := jsonb_populate_record(previous,p_values);
  if p_action = 'review' and (
    previous.status <> 'Ready for Review' or previous.merchant_approval_status is not null or previous.preview_url is null or
    values_to_save.status not in ('Approved','Changes Requested') or
    values_to_save.merchant_approval_status is distinct from values_to_save.status
  ) then
    raise invalid_parameter_value;
  end if;
  perform public.set_portal_ad_actor(p_ad_id,p_actor);
  update public.ad_requests set status=values_to_save.status, admin_notes=values_to_save.admin_notes,
    preview_url=values_to_save.preview_url, merchant_approval_status=values_to_save.merchant_approval_status,
    merchant_feedback=values_to_save.merchant_feedback, approved_at=values_to_save.approved_at
    where id=p_ad_id returning * into saved;

  if p_action = 'review' then
    notification_kind := case when saved.status='Approved' then 'ad_approved' else 'ad_revision_requested' end;
    proof_digest := encode(sha256(convert_to(saved.preview_url,'UTF8')),'hex');
    insert into public.portal_notification_records (recipient_user_id,event_key,kind,ad_request_id)
      select user_id,'ad-review:' || proof_digest || ':' || notification_kind,notification_kind,p_ad_id
      from public.portal_admin_users
    on conflict (recipient_user_id,event_key) do nothing;
  elsif saved.preview_url is not null and saved.preview_url is distinct from previous.preview_url then
    if not exists (select from public.ad_proof_versions where ad_request_id=p_ad_id and storage_path=saved.preview_url) then
      raise invalid_parameter_value using message = 'Proof version was not recorded.';
    end if;
    proof_digest := encode(sha256(convert_to(saved.preview_url,'UTF8')),'hex');
    insert into public.portal_notification_records (recipient_user_id,event_key,kind,ad_request_id)
    values (saved.user_id,'ad-proof:' || proof_digest,'ad_proof_ready',p_ad_id)
    on conflict (recipient_user_id,event_key) do nothing;
  end if;
  return next saved;
end;
$$;

revoke all on function public.write_attributed_ad_request(uuid,uuid,text,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.write_attributed_ad_request(uuid,uuid,text,jsonb,jsonb) to service_role;

commit;
