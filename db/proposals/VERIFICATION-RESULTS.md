# Hometown Perks migration verification results

December 1, 2026. The revised proposals were verified against the checked-in development bootstrap in an isolated PostgreSQL 17 container. The harness used synthetic fixtures and modeled Supabase roles and Storage policies. It did not contact the hosted development or production databases.

| Check | Result |
| --- | --- |
| Seven forward migrations and rollback | Passed. Existing accounts, ad data, document paths, inquiry consent, permanent plate slug and fixture Storage rows survived. |
| Advertisement history | Passed. Verified merchant and owner attribution, shared event ordering, legacy snapshots and proof references with unknown publication date, and compatibility with unattributed legacy saves. Cross-tenant attribution and merchant-authored owner updates were rejected. |
| Private notes | Passed. Verified owner-only creation, audited correction and redaction, a hidden redacted body in the current view, and rejection of stale edits or editing after redaction. |
| Scheduling | Passed. Verified owner authorization, current proof approval, inclusive dates, 23- and 25-hour New York days, reschedule history, stale revision rejection and permissible overlap. |
| Lead workflow | Passed. Verified contact activity, due reminders, archive and restore, Onboarding and explicit owner conversion to an existing merchant. |
| Connect Plate | Passed. Verified custom HTTPS and typed built-ins, ordering, cross-tenant denial, unsafe link rejection and preservation of the slug and existing destination. |
| Documents and retention | Passed. Verified all six agreement states, archive and restore events, unchanged file references and rejection of parent hard deletes that would lose ad, lead or document history. |
| Notifications | Passed. Verified eligible recipient creation, deduplication, one-time database-stamped read status, cross-tenant denial, existing document and proof visibility, and removal of inbox access after owner membership is revoked. |

The current run validates the SQL and rollback with synthetic data. End-to-end application integration for the new tables and actor context is a separate phase. The previous application review recorded 80 passing automated tests, lint, type checking and a local production build. No application code changed in this proposal revision.
