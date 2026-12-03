# Hometown Perks database migration review

This folder preserves the historical review, rollback reference and isolated tests. The seven approved forward files were applied only to `hometown-perks-development` (`xmugwsvdzdjywpejoprh`) on December 3, 2026. Their canonical copies are in `db/migrations/` under the versions Supabase recorded. See [the development migration report](../development-migration-20261203.md) for the mapping and verification results. Use the normal development bootstrap only for a fresh database.

The drafts add tables, functions and triggers. They do not backfill or change existing rows, tenant policies, Storage rules, Connect Plate slugs or destinations. Apart from recipient-scoped notification reads and mark-as-read access, new records and workflow functions are server-only. Private data uses row-level security and explicit grants. Server routes must derive actor IDs from verified authentication and keep service credentials on the server. The database checks the acting owner or ad/plate ownership where the workflow accepts an actor.

## 01. Advertisement history and attribution

The first tracked edit preserves the previous legacy status, decision, messages and proof reference as an observation. It copies an existing approval timestamp if present. The observation does not imply a date or author for any other historical action. Unedited advertisements retain their legacy data in the original row. The first replacement of a legacy proof can retain its object reference with unknown publication time. External or signed legacy references are private metadata. Existing Storage authorization still governs proof access.

New stage changes and messages carry a database event time, a shared ordered sequence and, when supplied by a verified server transaction, an actor. Same-write events share an event time and sort by `event_order`. Existing portal routes authenticate the session first and write through a separate service-role PostgREST request. Their writes record an unknown author. To enable attribution, a future server route must authenticate the actor, derive the actor ID from that verified session and invoke one service-only RPC that calls `set_portal_ad_actor` and performs the validated write in the same database transaction. Two independent PostgREST requests do not share the context. The local test demonstrates the RPC contract with a synthetic owner update and verifies rollback if the transaction fails. The test RPC is outside the migrations. Use this contract for submissions, stage updates, proof changes and reviews before enabling user-facing attribution.

Merchants should see past merchant-facing ad messages and permitted proof versions for their own ads. Serve only existing, eligible private proof objects through the authenticated backend with scoped, short-lived access. Keep raw legacy proof references and private administrator notes out of merchant responses. The proposals preserve current Storage policies while the application read path is pending.

Rollback drops the capture trigger, shared owner check, actor helper, sequence and history tables after reverting features that use them. Export any data that must be kept. Base ad records and proof objects remain in place.

## 02. Private administrator notes

Verified owners can add notes and append corrections or redactions with the acting owner, time, reason and expected revision. The service can read the current-notes view for the authorized owner interface. The view hides a redacted body and the service cannot read original or earlier bodies from the base tables. The view runs with its owner's access to make this projection possible and grants no access to browser roles. Merchant payloads, messages and notifications exclude these notes. Retained originals are reserved for a separately authorized audit process with logged access.

Rollback drops the view, workflow functions and note tables. Merchant-visible ad updates are unaffected. Export private audit material only under the accepted retention policy.

## 03. America/New_York schedule confirmations

The latest schedule revision is the active confirmation. Start and end are inclusive New York calendar dates. The generated UTC bounds are local midnight on the start date and local midnight after the end date. This yields 23- or 25-hour days on daylight-saving transitions as appropriate. Overlaps between ads are permitted. A verified owner confirms or reschedules an ad with an approved current internal proof. Rescheduling appends a revision with an owner, timestamp and reason. An expected revision guards against concurrent edits. The SQL does not change requested dates, set an existing ad stage, publish an ad or create a scheduler.

Rollback drops the scheduling function and revision table. Export the confirmed dates if needed. Existing requests and stages stay in place.

## 04. Advertiser lifecycle, reminders and conversion

Supports New, Contacted, Follow-up Needed, Interested, Onboarding, Converted and Not Interested. Original inquiries remain available without a workflow row and show as New until their first owner action. The save routine locks the inquiry, checks the expected revision, and writes the workflow and its actor-attributed activity in one transaction. Optional detail supports manual contact notes. Reminders have an exact due time and can be listed from the owner-only due query. Archived leads are excluded and can be restored. A terminal lead clears its due date. Conversion requires explicit action by a verified owner on an open Onboarding lead and an existing merchant link. Converted is terminal in this proposal. Archive and restore are audited and retain the original merchant link, actor and conversion time. Any future reversal requires a dedicated owner-approved action that records the reason, actor and original conversion before clearing current metadata. There is no automatic account provision, invitation or email.

Rollback drops the workflow and reminder functions, guard trigger and activity tables. Original inquiries, consent and merchant accounts remain.

## 05. Connect Plate customization

New metadata uses sidecar tables. Existing built-in destinations come from the original plate fields and are returned unchanged for the portal's existing URL and phone normalizers. New buttons have a stable key and derived type. Website, Facebook, Instagram, Google review, phone, TikTok, YouTube, email and directions are typed built-ins. Custom button links use HTTPS and a caption. SQL rejects malformed host syntax, embedded credentials, backslashes and encoded control characters in new HTTPS values. The future server must still parse and normalize the URL and validate new public details before displaying them.

Button reordering uses one atomic update and a deferrable position constraint, so two occupied positions can be swapped directly. It checks the whole configured list for duplicates and omissions and requires the plate merchant or a verified owner. Explicitly ordered buttons render first. Unconfigured built-ins keep their original relative order. A stored visibility flag can hide a button without changing its destination. The server-only resolver follows the same permanent public slug and returns destinations and button types. Existing tracking continues to use the original five button types until broader tracking is approved.

Rollback drops only the new sidecars and their functions. Existing permanent URLs, QR destinations, branding and analytics stay in place.

## 06. Agreements, archive and retained document history

The agreement states are Pending, Signed, Active, Expired, Terminated and Superseded. A signed date may remain unknown. Owner actions can archive or restore a document without changing its agreement state or touching its file. An expected revision guards against concurrent edits. The history records uploads, renames, lifecycle edits, archive and restore, with author attribution where established. Legacy rename calls do not establish an actor. Existing documents retain their current upload timestamps and Storage paths. Previously shared documents remain visible to their authorized merchant after archival unless expressly revoked through a separate access action. These metadata states leave sharing, e-signing, expiry processing and deletion unchanged.

Rollback drops the lifecycle and event triggers, workflow function and sidecar tables. Base documents and uploaded files stay in place.

## 07. Recipient-scoped notifications

The server can insert only a recipient eligible for the notification type and current subject. Proof and document notifications target the corresponding merchant. Review and approval notifications target portal owners. Authenticated recipients can read and mark read only their own currently eligible rows through RLS. A revoked owner cannot read their old owner notifications. The mark-as-read trigger stamps database time once. The server deduplicates on recipient and event key, and notification rows contain no message bodies or private file URLs. There are no automatic producers, scheduled jobs, send attempts or email integration.

Rollback drops the inbox table, policies and notification functions. Ads, approvals, document files and users remain.

## Retention and rollback

Important audit, lead and document records use restrictive foreign keys. A hard deletion of a parent with retained records is blocked, including a cascading account deletion that would otherwise remove such an ad. Prior actors are stored as stable UUIDs so removal of an identity does not rewrite authorship. Legacy rows are not bulk-backfilled. Document Storage deletion is separate from database row deletion and still requires its own explicitly approved workflow. Disposable notification and plate-configuration rows can follow the relevant parent deletion.

Revert application consumers before rollback. Retaining the new tables is safer once they contain history. Before using the explicit destructive `rollback.sql`, export data under the approved retention policy. That SQL removes new objects and their collected data and does not delete existing business rows or uploaded files.

## Decisions before applying or enabling features

- Finalize the documented retention and lawful erasure policy before production. Specify the retention periods, legal holds, separately authorized auditors, and how approved erasure covers linked audit rows, Storage objects, exports and backups.
- Confirm the ad-type values and intended public Connect Plate fields before enabling their interfaces. Integrate and verify the single-RPC actor path before displaying new ad authors. Owner reminders remain in-portal. Any email or account invitations require separate approval.
- Explicitly approve applying the seven drafts to the development database. No hosted database application is part of this review.

Run `bash db/proposals/verify-local.sh` from the repository root. It requires Node.js and locally available Docker images `postgres:17` and `ghcr.io/supabase/postgrest:v16.6`. The harness verifies the base schema, all seven proposals and rollback, models Supabase roles and Storage policies with synthetic fixtures, and tests the actor transaction through an isolated PostgREST instance. See `VERIFICATION-RESULTS.md` for the recorded run.
