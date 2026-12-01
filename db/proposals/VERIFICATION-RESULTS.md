# Hometown Perks migration verification results

Review prepared December 1, 2026. The verification run used the portal and SQL drafts prepared on `portal-development` from base commit `2c76024`. Proposed Supabase target is `hometown-perks-development`. The hosted development schema was inspected read-only.

## Recorded results

| Check | Result |
| --- | --- |
| All seven forward proposals | Passed against the checked-in development schema in an isolated PostgreSQL 17 Docker container |
| Rollback SQL | Passed against the same disposable database. Baseline accounts, ad request, document reference, lead consent, permanent Connect Plate slug and fixture storage records were still present |
| Access controls | Passed with two synthetic merchant identities and a synthetic owner. Tests checked row isolation, existing proof and document access rules, row-level security and grants on the proposed tables, and the separation of private notes from merchant-visible messages |
| Data constraints and compatibility | Passed. Exercised legacy ad and document writes, proof version capture, lead conversion, date validation, Connect Plate links and button ordering, document history, and notification deduplication |
| Application tests | 80 passed, 0 failed, 0 skipped |
| Lint, TypeScript check and local production build | Passed |
| Chromium check of the merchant ad timeline's no-match and filter-reset behavior | Passed at 390 px and 1366 px with mocked data |

The database harness used synthetic fixtures and modeled Supabase roles and storage-policy helpers. It did not validate a hosted installation of these proposals or test end-to-end application flows that rely on the new tables. This folder includes the exact reviewed SQL and both verification scripts for reproducibility.

These are the recorded results from the original review. No migrations or rollback scripts were run while preparing this commit. The SQL is for review and requires explicit approval before applying to a hosted database.
