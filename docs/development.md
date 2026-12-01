# Hometown Perks development setup

Use the Supabase project named **hometown-perks-development**. The merchant portal owns the database and storage schema. The public website only calls the portal's inquiry endpoint.

## Configure keys

Open the development project's **Settings → API Keys**. In Codex environment settings, set these values and allow the exact project hostname, such as `<project-ref>.supabase.co`.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Development Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Development publishable key beginning with `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | Development secret key beginning with `sb_secret_`, stored as a private server runtime value |

Keep `SUPABASE_SECRET_KEY` out of browser variables, logs, and tracked files. It bypasses row-level security. Keep enrollment and recurring billing disabled for routine development. The application also accepts the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` names. A modern value takes precedence over its corresponding legacy value. Restart the development server after changing configuration. For a production-mode development build, set the two `NEXT_PUBLIC_` Supabase values before building because Next.js embeds them in the browser bundle.

## Apply the initial schema

Use this bootstrap for a fresh development Supabase database. It expects the Supabase-provisioned Auth and Storage schemas and runs in one transaction. From the portal checkout, generate a file for the Supabase SQL Editor.

```bash
bash db/development-bootstrap.sh > /tmp/hometown-development-bootstrap.sql
```

1. Open the SQL Editor under **hometown-perks-development** and run the generated file once.
2. Under **Authentication → Users**, create and confirm `merchant@example.test` and `owner@example.test` with distinct private passwords. These are synthetic accounts for manual sign-in. For email recovery tests, use an inbox you control in the development project and permit the local reset redirect in its Auth URL settings.
3. Run [development-seed.sql](../db/development-seed.sql) in the same project's SQL Editor. It adds example merchant, ad, Connect Plate, host and inquiry records and grants owner access only to the test owner. You can rerun the seed safely.
4. Run [development-policy-check.sql](../db/development-policy-check.sql). It verifies enrollment is disabled, private buckets stay private, merchant access is scoped, the test owner can read ad requests, and server-side inquiry persistence works. Its changes roll back.

The baseline defines merchants, ad requests, Connect Plate records and their original storage buckets. The remaining scripts install access policies, enrollment and billing, Square sandbox records, merchant documents and advertiser inquiries. All billing and host activation settings start disabled.

The bootstrap also includes every versioned file under [db/migrations](../db/migrations). For an initialized development project, apply only the missing versioned migrations in filename order. The ad and Connect Plate migrations require the portal version in this branch because decisions, submissions, and publication now go through verified server routes. Run the rollback-only policy check after upgrading.

## Start and test locally

Run `npm ci` in each checkout. Start the portal on port 3000 and the public site on port 3001.

```bash
# Portal checkout
npm run dev -- --port 3000

# Public website checkout
npm run dev -- --port 3001
```

Open the two apps using `localhost`. For a different development origin, configure `NEXT_PUBLIC_PORTAL_ORIGIN` in the public app and `INQUIRY_PUBLIC_ORIGIN` in the portal. Use exact origins with scheme and port. When validating production-mode builds locally, explicitly configure both values. The deployed public site defaults to the deployed portal.

Sign in as the test merchant and check the dashboard, ad timeline and Connect Plate. Sign in as the test owner and check the inquiry inbox. Submit a synthetic inquiry from the public merchant-signup page and confirm it appears in the development portal. Run `npm run lint` and `npm run build` in both checkouts, and `node --test tests/*.cjs` in the portal checkout.

## Automated portal checks

From the portal checkout, run lint, type checking, and the isolated cases.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The Chromium suite starts the portal on localhost port 3100 and requires the configured development project. It creates synthetic owner and merchant accounts, and removes its accounts, documents and storage objects afterward. It disables paid enrollment and recurring billing and clears payment and mail provider tokens for the server. The password-reset case uses an Auth-generated recovery token without sending email.

```bash
npx playwright install chromium
npm run test:e2e
PORTAL_E2E_BUILD=1 npm run test:e2e
```

Set `PORTAL_E2E_CHROMIUM` to use an installed Chromium executable. In a managed environment that requires an HTTPS proxy, use `NODE_USE_ENV_PROXY=1` with Node 24 and `PORTAL_E2E_PROXY=1` for Chromium. If Chromium lacks the managed proxy's CA, `PORTAL_E2E_TRUSTED_SPKI` accepts a base64 SHA-256 public-key pin from the proxy certificate chain after verifying that chain for the development Supabase hostname. Screenshots are saved under `test-results` or the path set in `PORTAL_E2E_OUTPUT`.

## Development links

The portal recognizes the development Supabase hostname even in a production-mode local build. You can also set `NEXT_PUBLIC_PORTAL_ENV=development` explicitly. The development build requires the dedicated Supabase project and refuses production Square mode or open billing switches.

Set `NEXT_PUBLIC_WEBSITE_ORIGIN=http://localhost:3001` in the portal and `NEXT_PUBLIC_PORTAL_ORIGIN=http://localhost:3000` in the local public website before testing its inquiry form. The development portal accepts inquiries from `http://localhost:3001` by default. Set `INQUIRY_PUBLIC_ORIGIN` for a different development public origin. Use exact origins without a trailing slash. Development QR codes use the open portal origin. A localhost code works on the computer running the portal.
