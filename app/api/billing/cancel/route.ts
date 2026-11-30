import { database, square, squareEnvironment, userFor } from '@/lib/billing/server';
import { stopRenewal } from '@/lib/billing/cancellation';

export async function POST(request: Request) {
  try {
    const user = await userFor(request);
    if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });

    const db = database();
    const { data: enrollment, error } = await db.from('paid_enrollments')
      .select('id,status,square_environment').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!enrollment) return Response.json({ error: 'Enrollment not found.' }, { status: 404 });
    if (enrollment.status === 'awaiting_payment') {
      return Response.json({ error: 'This enrollment has no renewals to cancel.' }, { status: 409 });
    }

    const now = new Date().toISOString();
    const inserted = await db.from('enrollment_billing').upsert({
      enrollment_id: enrollment.id,
      cancellation_requested_at: now,
    }, { onConflict: 'enrollment_id', ignoreDuplicates: true });
    if (inserted.error) throw inserted.error;

    const recorded = await db.from('enrollment_billing')
      .update({ cancellation_requested_at: now, updated_at: now })
      .eq('enrollment_id', enrollment.id)
      .is('cancellation_requested_at', null);
    if (recorded.error) throw recorded.error;

    const { data: billing, error: readError } = await db.from('enrollment_billing')
      .select('square_subscription_id,cancellation_confirmed_at,live_date,paid_through')
      .eq('enrollment_id', enrollment.id)
      .single();
    if (readError) throw readError;

    if (billing.square_subscription_id && !billing.cancellation_confirmed_at) {
      if (enrollment.square_environment !== squareEnvironment()) {
        return Response.json({ error: 'Cancellation was recorded. Contact support for Square confirmation.' }, { status: 409 });
      }
      const stopped = await stopRenewal(square(), billing.square_subscription_id);
      const saved = await db.from('enrollment_billing').update({
        cancellation_confirmed_at: now,
        square_subscription_status: stopped.status,
        updated_at: now,
      }).eq('enrollment_id', enrollment.id);
      if (saved.error) throw saved.error;
    }

    // Activation can be in flight after a live date has been prepared.
    const pendingConfirmation = !billing.cancellation_confirmed_at && Boolean(billing.live_date && !billing.square_subscription_id);
    return Response.json({ success: true, renewalCanceled: !pendingConfirmation, paidThrough: billing.paid_through, pendingConfirmation },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Cancellation confirmation is unavailable. Retry or email michael@hometownperksusa.com.' }, { status: 503 });
  }
}
