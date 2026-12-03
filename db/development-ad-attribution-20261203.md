# Development advertisement attribution

Applied December 3, 2026 to Supabase project `hometown-perks-development` (`xmugwsvdzdjywpejoprh`). The only migration applied was `20261203194354_write_attributed_ad_request`, using the exact SQL approved at commit `f1592c1bd20b5f7725d4f0a4c8b223f097ffc36e`. Supabase recorded one statement with SHA-256 `7a1e6610708b6706420bd9c6c641e610c61abd693e1d2f121b2891f7f5f81700`. The sole runnable copy is [in the canonical migration directory](migrations/20261203194354_write_attributed_ad_request.sql).

## Baseline and recovery

All 11 existing migration records matched their original SQL digests. The expected public schema and Storage policies matched a fresh isolated PostgreSQL 17 bootstrap. The two extra hosted catalog entries are Supabase's `ensure_rls` event trigger and its `rls_auto_enable()` helper. Both belong to `postgres`, the trigger is enabled, and browser roles cannot execute the function.

The business and Storage fingerprints matched the original preflight across 11 record sets. The two existing Auth accounts were still confirmed and linked to their existing merchant and owner records. Their updated Auth timestamps aligned with the previous no-email smoke-test sign-ins. All 14 tables from the seven previous migrations still had zero rows. The [December 1 verified recovery point](development-migration-20261203.md) remains appropriate for development recovery. Its scope includes the verified application data and files, with the already documented managed extension ownership difference. Recovering to the archive would require replaying the tracked migrations after the archive in their recorded order.

## Hosted results

- All 12 migration records are present. The 11 original records are unchanged. All 705 existing catalog fingerprints, including table grants and row-level policies, still match. The new RPC uses invoker privileges and grants execution only to the service role.
- A rollback-only hosted transaction verified merchant submission, owner status changes and communications, proof-version attribution, merchant revision requests and approval, stale-edit rejection, cross-merchant denial, notification deduplication, and rollback of a failed proof update. It retained no synthetic rows. PostgreSQL audit sequence numbers can have gaps after diagnostic transactions.
- Hosted PostgREST allowed the service role to call the RPC and denied anonymous and authenticated merchant callers. The existing owner signed in without sending email, uploaded and read back a temporary private proof, and the merchant was denied access to the unshared proof. The test removed its own object and confirmed it was gone. No advertisement was published.
- The original development data remained intact. The merchant and owner Auth account links, two existing advertisements, two storage objects, inquiries, and Connect Plate details including its permanent slug are preserved.

## Application verification

All 86 automated tests and seven Chromium workflow checks passed, along with lint, TypeScript, and the optimized build. The application route tests verified that submission, owner updates and proof confirmation, and merchant review each pass the authenticated actor to one write RPC. The new Chromium check verified that a merchant can recover from a stale proof review and see accurate owner and merchant labels in the resulting history. The Chromium checks used network fixtures. Hosted database and Storage behavior was verified separately to avoid leaving synthetic business history in development. The isolated PostgreSQL regression passed, and the canonical bootstrap emits the approved function once.

## Activation

`PORTAL_AD_ATTRIBUTION=true` is set in the ignored local `.env.development.local` after hosted verification. The example environment keeps the switch off. A local production-mode test or build against the development backend can set the same variable in its shell. Portal startup refuses an enabled flag against any other project or in a Vercel production environment. No Vercel environment setting was changed.

The server supplies the actor from verified authentication. The database checks owner permissions or merchant ownership, locks the advertisement row, verifies the expected state, and records the mutation, attributed history and any notification in one transaction. Existing historical authors remain unknown wherever no actor was recorded. To deactivate application attribution, unset the flag and restart the local portal. Removing the database function would require separate approval.

No other migration was applied. No production configuration, deployment, billing activity, payment, real email, or advertisement publication was involved.
