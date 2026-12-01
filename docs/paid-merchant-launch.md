# Paid merchant enrollment

Enrollment is disabled by default in both the server environment and database. The $149 reservation prepays the first 30 calendar days of advertising, starting when the approved ad goes live. Monthly renewal requires separate merchant consent and owner activation.

## Required server-only environment variables

- SUPABASE_SECRET_KEY (server only; existing deployments can use SUPABASE_SERVICE_ROLE_KEY)
- PAID_ENROLLMENT_ENABLED=false
- RECURRING_BILLING_ENABLED=false
- SQUARE_ENVIRONMENT=sandbox while testing, production only after verification
- SQUARE_ACCESS_TOKEN for the same environment and Hometown Perks Square account
- SQUARE_LOCATION_ID for Hometown Perks
- SQUARE_WEBHOOK_SIGNATURE_KEY
- SQUARE_WEBHOOK_NOTIFICATION_URL with the exact HTTPS callback registered in the chosen Square environment
- PORTAL_ORIGIN with the HTTPS portal origin for the chosen environment
- SQUARE_APPLICATION_ID and SQUARE_MONTHLY_PLAN_VARIATION_ID for separately authorized monthly renewal

Do not put credentials in this repository or chat. Use Vercel environment settings.

## Launch checks

1. Confirm host contracts. Populate enrollment_settings with the confirmed locations, a future launch_deadline, approved terms_text and terms_version. Keep enabled=false until verification. The deadline uses the America/New_York business date.
2. Configure Supabase email confirmation and allow /enroll redirect URL. Configure an email delivery provider and password recovery before live recruitment.
3. Register the Square webhook for payment.created, payment.updated, refund.created, refund.updated. Use the subscription and invoice events listed in `lib/billing/setup.ts` for monthly renewals. Notification URL must exactly match the configured URL. The full checkout test uses the sandbox configuration on `/api/square/webhook`. The owner sandbox tool uses its separate credentials and `/api/square/sandbox-webhook` callback.
4. Sandbox-test verified signup, checkout, abandoned checkout, duplicate/concurrent requests, payment completion, webhook replay, wrong amount, cross-account access, refund, and recovery after a database outage. Test credentials must be separate from production.
5. Confirm tax treatment and approved cancellation/refund terms. Checkout presently charges exactly $149 USD, without separately calculated tax.
6. Verify optional card storage, separate monthly consent, owner activation, invoice reconciliation and cancellation in Square sandbox. Confirm the configured catalog variation is a fixed $149 USD monthly plan and the first renewal is scheduled after the prepaid period.
7. After approval, enable enrollment through both PAID_ENROLLMENT_ENABLED and enrollment_settings.enabled. Enable monthly billing separately after that workflow is verified and approved.

## Status behavior

Authenticated merchants can view their own enrollment. Square-hosted checkout collects prepayments. A verified webhook or an owner reconciliation records payment and moves the enrollment to paid_pending_launch. Activation requires verified prepayment, separate renewal consent, signed and installed hosts, and approved creative. Refunds on the initial reservation update the enrollment state and stop renewal where applicable.

## Operations still needed

The owner portal provides launch activation, payment reconciliation, host agreement tracking and private signed PDF delivery. Complete end-to-end Square sandbox verification and confirm billing policies, customer notifications and ad allowances before launch. Issued Square links can remain usable after the portal closes enrollment. Disable them in Square when suspending an offer.
