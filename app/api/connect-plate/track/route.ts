import { database } from '@/lib/billing/server';
import { connectPlateHref, connectPlateLinkTypes, isConnectPlateSlug } from '@/lib/connect-plate';

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if ((fetchSite && fetchSite !== 'same-origin') || (!fetchSite && origin && origin !== new URL(request.url).origin)) {
    return Response.json({ error: 'Invalid event origin.' }, { status: 403 });
  }
  const data: unknown = await request.json().catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return Response.json({ error: 'Invalid event.' }, { status: 400 });
  }
  const body = data as Record<string, unknown>;
  const event = body.eventType ?? body.linkType;
  const isPageView = event === 'page_view';
  const linkType = connectPlateLinkTypes.find(type => type === event);
  if (!isConnectPlateSlug(body.slug) || (!isPageView && !linkType)) {
    return Response.json({ error: 'Invalid event.' }, { status: 400 });
  }

  try {
    const db = database();
    const { data: plate, error } = await db.from('connect_plate_setups')
      .select('id,user_id,slug,website,facebook,instagram,google_review_link,phone')
      .eq('slug', body.slug).maybeSingle();
    if (error) throw error;
    if (!plate || (linkType && !connectPlateHref(plate, linkType))) {
      return Response.json({ error: 'Connect Plate or link not found.' }, { status: 404 });
    }
    const ownership = { plate_id: plate.id, user_id: plate.user_id, slug: plate.slug };
    const result = isPageView
      ? await db.from('connect_plate_scans').insert({ ...ownership, source: 'page_view' })
      : await db.from('connect_plate_link_clicks').insert({ ...ownership, link_type: linkType });
    if (result.error) throw result.error;
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: 'Unable to record this event.' }, { status: 503 });
  }
}
