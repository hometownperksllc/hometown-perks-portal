import { launchReady, settings, squareCheckoutConfiguration } from '@/lib/billing/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const closed = () => Response.json({ enabled: false }, { headers });

export async function GET() {
  if (process.env.PAID_ENROLLMENT_ENABLED !== 'true') return closed();
  try {
    squareCheckoutConfiguration();
    const config = await settings();
    if (!launchReady(config)) return closed();
    return Response.json({
      enabled: true,
      amountCents: config.amount_cents,
      termsVersion: config.terms_version,
      termsText: config.terms_text,
      launchDeadline: config.launch_deadline,
      locations: config.confirmed_locations,
    }, { headers });
  } catch {
    return closed();
  }
}
