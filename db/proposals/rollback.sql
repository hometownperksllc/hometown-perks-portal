-- Review only. Revert application consumers first and preserve approved exports.
-- Removes records created in the proposed tables. Run on an approved target only.
begin;

-- 07. Notification records
drop table public.portal_notification_records;

-- 06. Document lifecycle and history
drop trigger record_portal_document_lifecycle on public.merchant_document_lifecycle;
drop trigger record_portal_document_event on public.merchant_documents;
drop function public.record_portal_document_event();
drop table public.merchant_document_events, public.merchant_document_lifecycle;

-- 05. Connect Plate customization
drop table public.connect_plate_buttons, public.connect_plate_customization;

-- 04. Lead workflow
drop trigger require_portal_lead_conversion_link on public.advertiser_lead_workflow;
drop function public.require_portal_lead_conversion_link();
drop table public.advertiser_lead_activity, public.advertiser_lead_workflow;

-- 03. Scheduling metadata
drop table public.ad_schedule_metadata;

-- 02. Private administrator notes
drop table public.administrator_ad_notes;

-- 01. Advertisement history
drop trigger record_portal_ad_history on public.ad_requests;
drop function public.record_portal_ad_history();
drop table public.ad_proof_versions, public.ad_communications, public.ad_status_events;

commit;
