import type { SupabaseClient } from '@supabase/supabase-js';
import type { SquareClient } from 'square';
import { stopRenewal } from './cancellation';

export async function stopRefundedEnrollment(client: SquareClient, db: SupabaseClient, orderId: string, environment: string) {
  const enrollment = await db.from('paid_enrollments').select('id')
    .eq('square_order_id', orderId).eq('square_environment', environment).maybeSingle();
  if (enrollment.error) throw enrollment.error;
  if (!enrollment.data) return;

  const id = enrollment.data.id;
  const now = new Date().toISOString();
  const inserted = await db.from('enrollment_billing').upsert({ enrollment_id: id, cancellation_requested_at: now },
    { onConflict: 'enrollment_id', ignoreDuplicates: true });
  if (inserted.error) throw inserted.error;
  const recorded = await db.from('enrollment_billing').update({ cancellation_requested_at: now, updated_at: now })
    .eq('enrollment_id', id).is('cancellation_requested_at', null);
  if (recorded.error) throw recorded.error;

  const billing = await db.from('enrollment_billing').select('square_subscription_id,cancellation_confirmed_at')
    .eq('enrollment_id', id).single();
  if (billing.error) throw billing.error;
  if (!billing.data.square_subscription_id || billing.data.cancellation_confirmed_at) return;

  const stopped = await stopRenewal(client, billing.data.square_subscription_id);
  const saved = await db.from('enrollment_billing').update({
    cancellation_confirmed_at: now,
    square_subscription_status: stopped.status,
    updated_at: now,
  }).eq('enrollment_id', id);
  if (saved.error) throw saved.error;
}
