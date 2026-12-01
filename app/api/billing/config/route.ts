import { database, userFor } from '@/lib/billing/server';
import { recurringEnabled, RECURRING_CONSENT_TEXT, RECURRING_CONSENT_VERSION } from '@/lib/billing/recurring';

const noStore = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  try {
    const user = await userFor(request);
    if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });

    const db = database();
    const { data: enrollment, error } = await db.from('paid_enrollments')
      .select('id,status,square_environment,launch_started_at').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!enrollment) return Response.json({ enabled: false, enrollment: null }, { headers: noStore });

    const [billingResult, paymentsResult] = await Promise.all([
      db.from('enrollment_billing')
        .select('card_last_four,card_brand,consent_at,live_date,renewal_start_date,square_subscription_status,cancellation_requested_at,cancellation_confirmed_at,paid_through')
        .eq('enrollment_id', enrollment.id).maybeSingle(),
      db.from('merchant_payments').select('status,amount_cents,refunded_cents,square_updated_at')
        .eq('enrollment_id', enrollment.id).order('square_updated_at', { ascending: false }).limit(10),
    ]);
    if (billingResult.error || paymentsResult.error) throw Error('Billing records are unavailable');
    const billing = billingResult.data;

    const environment = process.env.SQUARE_ENVIRONMENT;
    const applicationId = process.env.SQUARE_APPLICATION_ID ?? process.env.NEXT_PUBLIC_SQUARE_APPLICATION_ID
      ?? process.env.NEXT_PUBLIC_SQUARE_APP_ID;
    const locationId = process.env.SQUARE_LOCATION_ID;
    const enabled = recurringEnabled() && (environment === 'sandbox' || environment === 'production')
      && enrollment.square_environment === environment && Boolean(applicationId && locationId);
    return Response.json({
      enabled,
      enrollment: { status: enrollment.status, launch_started_at: enrollment.launch_started_at },
      billing,
      paymentEnvironment: enrollment.square_environment,
      payments: paymentsResult.data ?? [],
      consentVersion: RECURRING_CONSENT_VERSION,
      consentText: RECURRING_CONSENT_TEXT,
      ...(enabled ? { applicationId, locationId, environment } : {}),
    }, { headers: noStore });
  } catch {
    return Response.json({ error: 'Billing details are unavailable.' }, { status: 503 });
  }
}
