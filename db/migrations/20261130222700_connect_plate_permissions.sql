begin;

-- Plate writes use the verified merchant endpoint, which validates fields and preserves published slugs.
revoke insert, update on public.connect_plate_setups from public, anon, authenticated;
revoke insert (user_id, business_display_name, slug, website, facebook, instagram, google_review_link, phone, featured_message, logo_url),
       update (business_display_name, slug, website, facebook, instagram, google_review_link, phone, featured_message, logo_url)
  on public.connect_plate_setups from public, anon, authenticated;
-- Public object URLs still serve published images. Authenticated and guest directory listings stay closed.
alter policy "Read public logos" on storage.objects using (false);
create policy "Connect Plate logo upload entitlement" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'business-logos' or (
    (storage.foldername(name))[1] = (select auth.uid())::text and (
      exists (select 1 from public.merchants where user_id = (select auth.uid()))
      or exists (select 1 from public.connect_plate_setups where user_id = (select auth.uid()))
    )
  ));

commit;
