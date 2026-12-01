# Hometown Perks database migration review

**Review only.** These seven SQL files are proposed for the Supabase development project `hometown-perks-development` (`xmugwsvdzdjywpejoprh`) and were prepared from portal-development commit `2c76024`. They are outside `db/migrations/` and are omitted by the development bootstrap. Each forward file opens and commits its own transaction. The SQL itself is portable PostgreSQL and does not verify the project name. Before any authorized application, verify the project reference and compare its migration history with the reviewed baseline.

The design uses separate tables keyed to existing records. It leaves existing account, advertisement, document, lead and Connect Plate rows in place and performs no backfill. The two baseline-table triggers start gathering history on future writes. No forward file contains a DROP, DELETE, TRUNCATE, storage operation or existing-policy change. The REVOKE statements apply only to newly created objects and protect them from default browser-role grants. Existing public Connect Plate behavior and existing private-file authorization are unaffected.

On a future parent-record deletion, the foreign keys intentionally cascade to that record's new metadata and history. Deleting an Auth user clears nullable actor references, except notification records addressed to that user are removed. Removing a linked merchant clears its ID from the lead record and preserves the conversion. These actions occur only on a future parent deletion. If retention after deletion is required, revise the foreign keys and retention design before approval.

## 01. Advertisement status, communications and proof versions

Adds status and merchant-decision events, two-way communication entries and a manifest of internal proof object paths. Existing review routes continue reading and writing their existing fields. The trigger captures changed status or decision values and changed, nonblank messages. It captures a previous internal path when first replaced and flags it as a legacy observation. This does not infer its original publication date or recover older versions that are absent from the database rows. Current and previous external proof URLs remain in their existing legacy workflow only. The service retains one version per distinct path, and future proof uploads should continue using new paths.

New tables are server-only. The trigger runs with the writer's permissions in the same transaction. Future routes must check ad ownership before returning any history and sign only approved private file paths. Existing storage policies continue to expose the current proof to its merchant. Historical file access is a separate business decision. Owner identity and merchant identity are not inferred for existing service-role writes.

Rollback removes the trigger on `ad_requests` and the new function and tables. The current stage, decision, legacy messages, current proof and storage objects stay in place. Export any recorded history required before dropping the tables.

## 02. Private administrator notes

Creates a separate, append-only notes table with optional author attribution. The current `ad_requests.admin_notes` column is an update already visible to merchants and stays in use for that purpose. No old content is copied into the private table. The future administrator endpoint must verify membership in `portal_admin_users` on every request. Private notes must be excluded from merchant payloads, notifications and proof links.

Rollback removes the notes table after the owner UI/API is reverted. Existing advertisement text is unaffected. Export private notes under the agreed retention rules before removal.

## 03. Advertisement types and confirmed dates

Adds optional ad type, a paired confirmed start/end date, confirmation time and confirming user. Date ordering and required field combinations are enforced in PostgreSQL. Existing requested dates and stage are untouched. Future owner writes should check that the current proof is approved, confirm or amend dates atomically with any applicable stage change and use the confirmed dates in the merchant view. The database does not change dates or promote a request to Scheduled or Running when a metadata row is saved.

Rollback removes the metadata table. Existing requests, prior stage changes and proof approvals remain. Export confirmed schedules before dropping the metadata.

## 04. Advertiser leads and onboarding

Adds one optional workflow record and an append-only activity log per existing inquiry. Represents contact, follow-up, archive and conversion activity. A new conversion must link to an existing merchant. The existing inquiry retains its submission and consent timestamp. The draft allows multiple inquiries to link to the same merchant. It creates no accounts or invitations. In the future, the owner service should verify the linked merchant, derive activity authors from authentication, and commit a status change and its activity record together.

Rollback removes the trigger, helper function and two lead tables. Original inquiries and consent timestamps remain. If a separately approved app flow ever provisions accounts, application rollback must preserve those accounts and reconcile their links using an export.

## 05. Connect Plate customization

Adds optional public-facing business email, address and hours, TikTok, YouTube and directions links, an accent color and a promotion expiry. Adds visibility, captions and unique positions for built-in and custom buttons. Existing settings remain the fallback when customization is absent. This proposal does not write to the slug, URL, QR code destination or existing business link fields. Existing click tracking for the original buttons stays in place. Tracking new button types would require a separate approved analytics decision and schema change.

Future server reads must verify the current owner or merchant for editing and return a narrow projection for a published plate. Validate and normalize HTTPS links as URLs and enforce accessible contrast before publishing. Store changes to button ordering within one transaction. The unique position constraint can be deferred for multi-statement reordering.

Rollback removes only the customization and button tables and restores the legacy rendering path after reverting its new consumers. The existing slug, scan history and links remain in place.

## 06. Document categories, agreements, archiving and upload history

Adds optional categories, an agreement status and signed date, plus reversible archive metadata. Captures future uploads, renames and lifecycle changes. Existing uploads keep their original file and timestamp. Their current upload metadata can be displayed with an explicit original-upload label. The migration does not generate historical change events, implement electronic signing or change the private PDF bucket or its 3 MiB cap. An archive is metadata. Legacy endpoints will still return archived files until a separately added app filter implements the selected visibility rules.

New metadata is server-only. Use the document's existing merchant association for future authorization. History captures document titles, filenames and size but excludes storage paths. Existing uploads record the uploader where available. The legacy rename call does not supply an acting user to the database. An archive row can record the acting owner when the future API enables it.

Rollback removes both event triggers, their function and the two document tables. The original document rows and uploaded files remain. Export any needed agreement, archive or event data before dropping the tables.

## 07. Future notification records

Adds recipient-scoped event records, deduplication and a read timestamp. The table references ads or documents by type and contains no copied message text, notes, file URLs or email addresses. There are no event producers, provider keys, jobs or delivery attempts. Future server endpoints must derive eligible recipients from verified merchant ownership or administrator membership and enforce recipient scope on reads and updates. A later email integration can add opt-in and delivery tracking only after those policies are confirmed.

Rollback removes the notification table after reverting consumers. Ads, documents and accounts remain in place. Export notification state only if required.

## Rollback and local verification

For each migration, revert its application consumers first. For a non-destructive rollback, keep the new tables under their existing access restrictions and disable future capture by removing the applicable trigger under separate approval. If the new tables need to be removed, take a restricted backup and review `rollback.sql` before running any relevant section. The explicit DROP statements in that file remove **new feature data**. They are separate from the forward proposals and do not delete base records, policies or files.

`bash db/proposals/verify-local.sh` tests the bootstrap, all seven proposals and the rollback against synthetic fixtures in an isolated PostgreSQL 17 Docker container. It models the Supabase roles, `auth.uid()` and storage-policy functions. It checks database behavior and grants locally, without issuing hosted API calls or contacting an email or payment provider.

## Decisions for Hometown Perks

| Feature | Decision to confirm |
| --- | --- |
| Advertisement history | Which prior messages and proof versions should merchants see? How long should versioned files and their records be retained? |
| Private notes | Which owner or administrator roles should be able to view notes? Can notes be corrected or redacted, and how long should they be retained? |
| Scheduling | What ad types should appear in the UI? Are dates inclusive and which local timezone applies? Who can confirm or reschedule, and are overlaps allowed? |
| Leads and onboarding | What follow-up stages and reminders should the owner see? Should converting a new lead eventually create an invitation, and who confirms it? When may stale inquiries be archived or purged? |
| Connect Plate | Which business fields should be public by default? Should merchants approve a preview before updates appear? Are custom URLs and unrestricted accessible brand colors acceptable? |
| Documents | Which categories and agreement states do you use? Can merchants still see archived files? Who can archive, restore or record a signature, and what retention is required? |
| Notifications | Which events should notify merchants or owners? Which should be in-portal versus email? What email consent and retention rules apply? |

Until decisions are made, the draft assumes manual owner actions, additive metadata, stable public URLs, and no automated publication, billing, invitation or email delivery.
