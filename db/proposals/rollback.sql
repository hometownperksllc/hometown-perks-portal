-- Review only. Revert application consumers first and export records under the approved retention policy.
-- Drops proposed feature data. Run on an approved target only.
begin;

-- 07. Notification records
drop table public.portal_notification_records;
drop function public.guard_portal_notification_record();
drop function public.portal_notification_recipient_matches(uuid, text, uuid, uuid);

-- 06. Document lifecycle and history
drop trigger record_portal_document_event on public.merchant_documents;
drop trigger record_portal_document_lifecycle on public.merchant_document_lifecycle;
drop function public.record_portal_document_event();
drop function public.save_portal_document_lifecycle(uuid, uuid, integer, text, text, date, boolean);
drop table public.merchant_document_events, public.merchant_document_lifecycle;

-- 05. Connect Plate customization
drop function public.reorder_portal_connect_plate_buttons(uuid, uuid, text[]);
drop function public.get_portal_connect_plate_buttons(uuid);
drop table public.connect_plate_buttons, public.connect_plate_customization;
drop function public.portal_connect_https(text);

-- 04. Lead workflow
drop function public.get_due_portal_advertiser_follow_ups(uuid, timestamptz);
drop function public.save_portal_advertiser_lead(uuid, uuid, integer, text, timestamptz, boolean, uuid, text);
drop trigger guard_portal_lead_conversion on public.advertiser_lead_workflow;
drop function public.guard_portal_lead_conversion();
drop table public.advertiser_lead_activity, public.advertiser_lead_workflow;

-- 03. Scheduling metadata
drop function public.confirm_portal_ad_schedule(uuid, uuid, integer, text, date, date, text);
drop table public.ad_schedule_metadata;

-- 02. Private administrator notes
drop view public.administrator_ad_current_notes;
drop function public.add_portal_administrator_note(uuid, uuid, text);
drop function public.revise_portal_administrator_note(uuid, uuid, integer, text, text);
drop table public.administrator_ad_note_revisions, public.administrator_ad_notes;

-- 01. Advertisement history and shared owner check
drop trigger record_portal_ad_history on public.ad_requests;
drop function public.record_portal_ad_history();
drop function public.set_portal_ad_actor(uuid, uuid);
drop table public.ad_proof_versions, public.ad_communications, public.ad_status_events, public.ad_legacy_snapshots;
drop sequence public.portal_ad_event_order;
drop function public.require_portal_owner(uuid);

commit;
