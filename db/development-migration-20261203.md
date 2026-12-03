# Development migration report

Applied December 3, 2026 to Supabase project `hometown-perks-development` only, reference `xmugwsvdzdjywpejoprh`. The source of the approved SQL was commit `e60ab2b7ad9faea143ae180065ae9db5f41fe72b`.

## Verified recovery point

The owner created a private, 471,293-byte PostgreSQL 17.12 custom-format database archive on December 1 and backed up both Storage images under their original bucket and object names. The archive listing, full archive read and all three SHA-256 checks passed. The owner restored the database inside an isolated Supabase PostgreSQL 17.12 container and verified all 10 record counts, four migration records, 17 public and 11 Storage policies, the Connect Plate route, both image paths and byte counts, and both PNG files. The restored `ensure_rls` event trigger and `public.rls_auto_enable()` function belonged to `postgres`. The trigger was enabled and the browser roles could not execute the function.

The local image assigned `pg_stat_statements`, `pgcrypto` and `uuid-ossp` to `supabase_admin` instead of the hosted owner, `postgres`. This is a rehearsal limitation of the custom archive and local platform. It does not alter the hosted extensions, the restored application access controls, or the approved SQL, which leaves those extensions untouched. The rehearsal supports recovery of development application data and its security objects. It does not demonstrate exact reproduction of the managed platform catalog.

## Preflight and tracked application

The project identity, all 12 original record fingerprints, all nine catalog fingerprints and all four prior migration records were checked again before application. All matched. The seven forward files were compared byte for byte with the approved commit, then submitted in the approved filename order through Supabase's tracked migration operation. Each operation was followed by a check of its generated version and a comparison of the exact recorded SQL, ignoring trailing whitespace in the history comparison.

| Approved draft version | Recorded version | Migration |
| --- | --- | --- |
| `20261201180130` | `20261203190110` | `ad_audit_history` |
| `20261201180131` | `20261203190130` | `private_administrator_notes` |
| `20261201180132` | `20261203190136` | `ad_schedule_metadata` |
| `20261201180133` | `20261203190144` | `advertiser_lead_workflow` |
| `20261201180134` | `20261203190151` | `connect_plate_customization` |
| `20261201180135` | `20261203190158` | `document_lifecycle` |
| `20261201180136` | `20261203190205` | `portal_notification_records` |

The canonical SQL lives in `db/migrations/` under the recorded versions. The original approved SQL is available at the reviewed commit. There is one runnable copy in the current tree. Existing hosted development is already at these versions and should not replay them.

## Post-application verification

- All 11 expected migration records were present. All 12 data fingerprints and the nine fingerprints for the pre-existing catalog objects matched again. The snapshots included two confirmed Auth accounts, one merchant, one owner membership, two ads, two inquiries, zero document records, two Storage objects, one Connect Plate, one scan, zero clicks and zero paid enrollments.
- All 14 new tables had RLS enabled and started empty. Anonymous access was denied. Authenticated users could read and mark eligible notifications for their own account under the recipient policies, with no insert grant. The service-only note view was readable by the service role, while the original and historical note bodies were restricted. The ad and document history triggers were enabled. The previous `ensure_rls` safeguards remained intact.
- Both existing synthetic accounts authenticated via development test sessions without sending email. The merchant dashboard and document list, owner overview, ad queue, inquiry inbox and document route responded as expected. The merchant was denied owner routes. Hosted Data API reads verified ad scope and denied private notes, proofs and audit history to browser roles. Authenticated inbox reads succeeded with zero notifications, and anonymous inbox access was denied.
- The existing slug `example-corner-shop`, QR destination path `/biz/example-corner-shop` and all Connect Plate settings were unchanged. The route resolved from the local portal without reporting a scan.
- All 80 portal automated tests passed. The isolated historical migration, PostgREST and rollback suite passed again, and a fresh local bootstrap applied the canonical files exactly once. Behavior involving populated notification records, private note revisions and attributed audit writes was exercised in the isolated PostgreSQL and PostgREST harness. No synthetic business or audit rows were added to the hosted project. The existing portal still needs the single-transaction actor integration before it can display verified authors for new ad events.

No hosted rollback or verification script was run. No production changes, deployments, billing activation, payments, real emails or advertisement publications were performed.
