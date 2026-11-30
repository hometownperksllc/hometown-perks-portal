import { billingOrigin, database, launchReady, settings, square, squareEnvironment, userFor } from '@/lib/billing/server';

const noStore = { 'Cache-Control': 'private, no-store' };
const termsError = 'Complete your business details and accept the current launch terms.';

export async function POST(request: Request) {
  try {
    if (process.env.PAID_ENROLLMENT_ENABLED !== 'true') {
      return Response.json({ error: 'Paid enrollment is not open yet.' }, { status: 403 });
    }

    const user = await userFor(request);
    if (!user?.email) {
      return Response.json({ error: 'Sign in with a confirmed email first.' }, { status: 401 });
    }

    const config = await settings();
    if (!launchReady(config)) {
      return Response.json({ error: 'Paid enrollment is not open yet.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const businessName = typeof body?.businessName === 'string' ? body.businessName.trim() : '';
    const contactName = typeof body?.contactName === 'string' ? body.contactName.trim() : '';
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
    if ([businessName, contactName, phone].some(value => !value || value.length > 150)
      || body.acceptTerms !== true || body.termsVersion !== config.terms_version) {
      return Response.json({ error: termsError }, { status: 400 });
    }

    const db = database();
    const environment = squareEnvironment();
    const readEnrollment = () => db.from('paid_enrollments').select('*').eq('user_id', user.id).maybeSingle();
    const existing = await readEnrollment();
    if (existing.error) throw existing.error;

    let enrollment = existing.data;
    if (!enrollment) {
      // Check the configuration before creating a merchant or recording consent.
      square();
      billingOrigin();

      const merchantWrite = await db.from('merchants').upsert({
        user_id: user.id,
        email: user.email,
        business_name: businessName,
        contact_name: contactName,
        phone,
        onboarding_status: 'Awaiting Payment',
      }, { onConflict: 'user_id', ignoreDuplicates: true });
      if (merchantWrite.error) throw merchantWrite.error;

      const merchant = await db.from('merchants').select('id').eq('user_id', user.id).single();
      if (merchant.error) throw merchant.error;

      const reservation = await db.from('paid_enrollments').upsert({
        user_id: user.id,
        merchant_id: merchant.data.id,
        amount_cents: config.amount_cents,
        terms_version: config.terms_version,
        terms_text: config.terms_text,
        launch_deadline: config.launch_deadline,
        confirmed_locations: config.confirmed_locations,
        square_environment: environment,
      }, { onConflict: 'user_id', ignoreDuplicates: true });
      if (reservation.error) throw reservation.error;

      const reserved = await readEnrollment();
      if (reserved.error || !reserved.data) throw new Error('Enrollment could not be read');
      enrollment = reserved.data;
    }

    if (enrollment.status !== 'awaiting_payment') {
      return Response.json({ error: 'Your enrollment already has a payment. Check its status.' }, { status: 409 });
    }
    if (enrollment.square_environment !== environment) {
      return Response.json({ error: 'Enrollment environment has changed. Contact support.' }, { status: 409 });
    }
    if (enrollment.terms_version !== config.terms_version || enrollment.terms_text !== config.terms_text
      || enrollment.launch_deadline !== config.launch_deadline || enrollment.amount_cents !== config.amount_cents
      || JSON.stringify(enrollment.confirmed_locations) !== JSON.stringify(config.confirmed_locations)) {
      return Response.json({ error: 'Your reservation terms have changed. Contact support before paying.' }, { status: 409 });
    }
    if (enrollment.checkout_url) return Response.json({ url: enrollment.checkout_url }, { headers: noStore });

    const result = await square().checkout.paymentLinks.create({
      idempotencyKey: enrollment.id,
      quickPay: {
        name: 'Hometown Perks - First Month Advertising Reservation',
        priceMoney: { amount: BigInt(enrollment.amount_cents), currency: 'USD' },
        locationId: process.env.SQUARE_LOCATION_ID!,
      },
      checkoutOptions: { redirectUrl: billingOrigin() + '/enroll?checkout=returned', allowTipping: false },
      prePopulatedData: { buyerEmail: user.email },
      paymentNote: 'First month credit; service begins at launch. ' + enrollment.id,
    });
    const link = result.paymentLink;
    if (!link?.url || !link.orderId || !link.id) throw new Error('Missing checkout link');

    const saved = await db.from('paid_enrollments')
      .update({ square_order_id: link.orderId, square_link_id: link.id, checkout_url: link.url })
      .eq('id', enrollment.id)
      .eq('status', 'awaiting_payment')
      .is('checkout_url', null)
      .select('checkout_url')
      .maybeSingle();
    if (saved.error) throw saved.error;
    if (saved.data) return Response.json({ url: saved.data.checkout_url }, { headers: noStore });

    const current = await readEnrollment();
    if (current.error || !current.data) throw new Error('Enrollment could not be read');
    if (current.data.status !== 'awaiting_payment') {
      return Response.json({ error: 'Your enrollment already has a payment. Check its status.' }, { status: 409 });
    }
    if (!current.data.checkout_url) throw new Error('Checkout link could not be saved');
    return Response.json({ url: current.data.checkout_url }, { headers: noStore });
  } catch {
    return Response.json({ error: 'Checkout is unavailable. Please try again later.' }, { status: 503 });
  }
}
