import { createHash } from 'node:crypto';
import { database, square, squareEnvironment, userFor } from '@/lib/billing/server';
import { recurringEnabled, RECURRING_CONSENT_TEXT, RECURRING_CONSENT_VERSION } from '@/lib/billing/recurring';

const noStore = { 'Cache-Control': 'private, no-store' };
const cancellationError = 'Your renewal was canceled. Contact support before setting it up again.';

export async function POST(request: Request) {
  try {
    if (!recurringEnabled()) return Response.json({ error: 'Monthly billing setup is not open yet.' }, { status: 403 });
    const user = await userFor(request);
    if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });

    const body = await request.json().catch(() => null);
    if (body?.accept !== true || body.consentVersion !== RECURRING_CONSENT_VERSION || typeof body.sourceId !== 'string'
      || !body.sourceId.trim() || body.sourceId.length > 500) {
      return Response.json({ error: 'Accept the current autopay terms and provide a payment method.' }, { status: 400 });
    }

    const db = database();
    const { data: enrollment, error } = await db.from('paid_enrollments')
      .select('id,merchant_id,status,square_environment').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!enrollment || enrollment.status !== 'paid_pending_launch' || enrollment.square_environment !== squareEnvironment()) {
      return Response.json({ error: 'A verified prepaid enrollment awaiting launch is required.' }, { status: 409 });
    }

    const readBilling = () => db.from('enrollment_billing')
      .select('cancellation_requested_at,square_card_id,card_last_four,consent_at')
      .eq('enrollment_id', enrollment.id)
      .maybeSingle();
    const current = await readBilling();
    if (current.error) throw current.error;
    if (current.data?.cancellation_requested_at) return Response.json({ error: cancellationError }, { status: 409 });
    if (current.data?.square_card_id && current.data.consent_at) {
      return Response.json({ success: true, lastFour: current.data.card_last_four }, { headers: noStore });
    }
    if (current.data?.square_card_id) throw new Error('Stored consent is incomplete');

    const client = square();
    const ensured = await db.from('enrollment_billing')
      .upsert({ enrollment_id: enrollment.id }, { onConflict: 'enrollment_id', ignoreDuplicates: true });
    if (ensured.error) throw ensured.error;

    const merchant = await db.from('merchants').select('business_name,contact_name').eq('id', enrollment.merchant_id).single();
    if (merchant.error) throw merchant.error;

    const customer = await client.customers.create({
      idempotencyKey: 'customer-' + enrollment.id,
      emailAddress: user.email,
      givenName: merchant.data.contact_name ?? undefined,
      companyName: merchant.data.business_name,
      referenceId: enrollment.id,
    });
    if (!customer.customer?.id) throw new Error('Customer was not saved');

    const { card } = await client.cards.create({
      idempotencyKey: createHash('sha256').update(enrollment.id + body.sourceId).digest('hex').slice(0, 40),
      sourceId: body.sourceId,
      card: { customerId: customer.customer.id },
    });
    if (!card?.id || card.customerId !== customer.customer.id) throw new Error('Card was not saved');

    const now = new Date().toISOString();
    const saved = await db.from('enrollment_billing').update({
      square_customer_id: customer.customer.id,
      square_card_id: card.id,
      card_last_four: card.last4,
      card_brand: card.cardBrand,
      consent_version: RECURRING_CONSENT_VERSION,
      consent_text: RECURRING_CONSENT_TEXT,
      consent_at: now,
      updated_at: now,
    }).eq('enrollment_id', enrollment.id)
      .is('square_card_id', null)
      .is('cancellation_requested_at', null)
      .select('card_last_four')
      .maybeSingle();
    if (saved.error) throw saved.error;
    if (saved.data) return Response.json({ success: true, lastFour: saved.data.card_last_four }, { headers: noStore });

    const latest = await readBilling();
    if (latest.error || !latest.data) throw new Error('Stored consent could not be verified');
    // Only disable the card when the confirmed database state cannot reference it.
    if (latest.data.square_card_id !== card.id) {
      await client.cards.disable({ cardId: card.id }).catch(() => {
        console.error('[billing_card] unused_card_cleanup_requires_review');
      });
    }
    if (latest.data.cancellation_requested_at) return Response.json({ error: cancellationError }, { status: 409 });
    if (!latest.data.square_card_id || !latest.data.consent_at) throw new Error('Consent was not saved');
    return Response.json({ success: true, lastFour: latest.data.card_last_four }, { headers: noStore });
  } catch {
    return Response.json({ error: 'Unable to save the payment method. No renewal charge was made.' }, { status: 503 });
  }
}
