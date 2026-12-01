# Hometown Perks migration verification results

December 1, 2026. The revised proposals were verified against the checked-in development bootstrap in isolated PostgreSQL 17 and PostgREST 16.6 containers. The harness used synthetic fixtures, local test JWTs, and modeled Supabase roles and Storage policies. No hosted infrastructure was used.

| Check | Result |
| --- | --- |
| Seven forward migrations and rollback | Passed. Existing accounts, ad data, document paths, inquiry consent, permanent plate slug and fixture Storage rows survived. |
| Advertisement history | Passed. Verified merchant and owner attribution, shared event ordering, legacy snapshots and proof references with unknown publication date, and compatibility with unattributed legacy saves. Cross-tenant attribution and merchant-authored owner updates were rejected. |
| Advertisement transaction over HTTP | Passed. A signed service request to a test-only PostgREST RPC wrote the owner-attributed status and message in one transaction. A forced error rolled back both the write and its audit. The browser role and an ineligible actor were denied. Calling the context setter and the update in two requests left the author unknown. |
| Private notes | Passed. Verified owner-only creation, audited correction and redaction, and rejection of stale or post-redaction edits. The ordinary service can see the current view, with historical bodies restricted to privileged audit access. |
| Scheduling | Passed. Verified owner authorization, current proof approval, inclusive dates, 23- and 25-hour New York days, reschedule history, stale revision rejection and permissible overlap. |
| Lead workflow | Passed. Verified contact activity, due reminders, Onboarding, owner conversion to an existing merchant, and rejection of reopening or relinking via the save function or direct update. Failed changes leave the row and audit untouched. Archive and restore append audit records and preserve conversion metadata. |
| Connect Plate | Passed. Swapped two occupied positions and swapped them back under the proposed unique constraint. Verified typed destinations, cross-tenant denial, unsafe link rejection and permanent slug preservation. |
| Documents and retention | Passed. Verified six agreement states, archive and restore events, merchant access to a previously shared archived document, unchanged file references, and hard-delete protection for retained history. |
| Notifications | Passed. Verified eligible recipient creation, deduplication, one-time database-stamped read status, cross-tenant denial, existing document and proof visibility, and removal of inbox access after owner membership is revoked. |

The HTTP test uses a fixture RPC outside the forward migrations. The current application routes still write through the service client without actor context. Attribution remains disabled in those routes until their validated writes use one RPC per mutation. The previous application review recorded 80 passing automated tests, lint, type checking and a local production build. This revision changes proposal files and the local verification harness only.
