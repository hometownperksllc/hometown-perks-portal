begin;

-- Browser roles keep row-scoped reads. The portal API validates and persists submissions
-- and decisions as a unit, so clients cannot approve a proof that is missing or superseded.
revoke insert (user_id, business_name, promotion_title, promotion_details, preferred_wording,
  start_date, end_date, images_notes, request_month, uploaded_files)
  on public.ad_requests from authenticated;
revoke update (merchant_approval_status, merchant_feedback, approved_at)
  on public.ad_requests from authenticated;
revoke insert, update on public.ad_requests from public, anon, authenticated;
-- Earlier portal versions recorded a decision without advancing the stage.
-- An approval counts only when the current private proof predates that approval.
update public.ad_requests as ad
set status = ad.merchant_approval_status
where status = 'Ready for Review'
  and nullif(preview_url, '') is not null
  and (merchant_approval_status = 'Changes Requested' or (
    merchant_approval_status = 'Approved' and exists (
      select from storage.objects as proof
      where proof.bucket_id = 'ad-previews' and proof.name = ad.preview_url and proof.created_at <= ad.approved_at
    )
  ));

update public.ad_requests
set merchant_approval_status = null, approved_at = null
where status = 'Ready for Review' and merchant_approval_status = 'Approved';

alter policy "Read own private ad files" on storage.objects
  using (
    bucket_id = 'ad-request-files' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Read own current ad proof" on storage.objects
  for select to authenticated using (
    bucket_id = 'ad-previews'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select from public.ad_requests as ad
      where ad.user_id = (select auth.uid()) and ad.preview_url = storage.objects.name
    )
  );

create policy "Require a merchant account for ad attachments" on storage.objects
  as restrictive for insert to authenticated with check (
    bucket_id <> 'ad-request-files' or exists (
      select from public.merchants as merchant where merchant.user_id = (select auth.uid())
    )
  );

-- A merchant can clear their own staged uploads after a failed submission.
-- Submitted attachments are protected and remain available in the request history.
create policy "Delete own unsubmitted ad attachments" on storage.objects
  for delete to authenticated using (
    bucket_id = 'ad-request-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (
      select from public.ad_requests as ad
      where ad.user_id = (select auth.uid()) and storage.objects.name = any(ad.uploaded_files)
    )
  );

commit;
