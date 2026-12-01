import { database, userFor } from '@/lib/billing/server';
import {
  businessLogoBucket,
  connectPlateName,
  connectPlateSlug,
  merchantLogoPath,
  parseConnectPlateFields,
  validatedLogoExtension,
} from '@/lib/connect-plate';

const columns = 'id,slug,business_display_name,website,facebook,instagram,google_review_link,phone,featured_message,logo_url';
const noStore = { 'Cache-Control': 'private, no-store' };
const recordId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function currentPlate(db: ReturnType<typeof database>, userId: string) {
  return db.from('connect_plate_setups').select(columns).eq('user_id', userId)
    .order('created_at', { ascending: false }).order('id').limit(1).maybeSingle();
}

function merchantAccount(db: ReturnType<typeof database>, userId: string) {
  return db.from('merchants').select('id').eq('user_id', userId).maybeSingle();
}

export async function GET(request: Request) {
  try {
    const user = await userFor(request);
    if (!user) return Response.json({ error: 'Sign in to manage your Connect Plate.' }, { status: 401 });
    const db = database();
    const { data: plate, error } = await currentPlate(db, user.id);
    if (error) throw error;
    if (plate) return Response.json({ plate, canPublish: true }, { headers: noStore });
    const merchant = await merchantAccount(db, user.id);
    if (merchant.error) throw merchant.error;
    return Response.json({ plate: null, canPublish: !!merchant.data }, { headers: noStore });
  } catch {
    return Response.json({ error: 'Your Connect Plate could not be loaded. Try again.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await userFor(request);
    if (!user) return Response.json({ error: 'Sign in to manage your Connect Plate.' }, { status: 401 });
    const data: unknown = await request.json().catch(() => null);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return Response.json({ error: 'Enter valid setup fields.' }, { status: 400 });
    }
    const fields = data as Record<string, unknown>;
    const id = fields.id;
    const isUpdate = id !== undefined;
    if (isUpdate && (typeof id !== 'string' || !recordId.test(id))) {
      return Response.json({ error: 'Invalid Connect Plate record.' }, { status: 400 });
    }
    const parsed = parseConnectPlateFields(fields);
    if ('error' in parsed) return Response.json(parsed, { status: 400 });
    const name = connectPlateName(fields.business_display_name);
    if ((!isUpdate || fields.business_display_name !== undefined) && !name) {
      return Response.json({ error: 'Enter a business name of up to 120 characters.' }, { status: 400 });
    }
    if (fields.removeLogo !== undefined && (fields.removeLogo !== true || !isUpdate || fields.logoPath !== undefined)) {
      return Response.json({ error: 'Choose either removing or replacing the current logo.' }, { status: 400 });
    }
    const values = { ...parsed.fields, ...(name ? { business_display_name: name } : {}) } as Record<string, string | null>;
    if (fields.removeLogo === true) values.logo_url = null;

    const db = database();
    if (!isUpdate) {
      const merchant = await merchantAccount(db, user.id);
      if (merchant.error) throw merchant.error;
      if (!merchant.data) {
        return Response.json({ error: 'Ask Hometown Perks to finish setting up your merchant account before publishing.' }, { status: 403 });
      }
      values.merchant_id = merchant.data.id;
    }
    if (fields.logoPath !== undefined) {
      const logoPath = merchantLogoPath(fields.logoPath, user.id);
      if (!logoPath) return Response.json({ error: 'Choose a logo from your account.' }, { status: 400 });
      const storage = db.storage.from(businessLogoBucket);
      const { data: logo, error } = await storage.download(logoPath);
      const extension = logo && await validatedLogoExtension(logo);
      if (error || !extension || !logoPath.endsWith(`.${extension}`)) {
        return Response.json({ error: 'The uploaded logo could not be verified. Choose a JPG, PNG or WebP image up to 5 MB.' }, { status: 400 });
      }
      values.logo_url = storage.getPublicUrl(logoPath).data.publicUrl;
    }

    if (isUpdate) {
      const { data: plate, error } = await db.from('connect_plate_setups').update(values)
        .eq('id', id).eq('user_id', user.id).select(columns).maybeSingle();
      if (error) throw error;
      if (!plate) return Response.json({ error: 'Connect Plate not found.' }, { status: 404 });
      return Response.json({ success: true, plate }, { headers: noStore });
    }

    const base = connectPlateSlug(name ?? "");
    for (const slug of [base, `${base}-${crypto.randomUUID().slice(0, 8)}`]) {
      const { data: plate, error } = await db.from('connect_plate_setups')
        .insert({ ...values, user_id: user.id, slug }).select(columns).single();
      if (!error) return Response.json({ success: true, plate }, { status: 201, headers: noStore });
      if (error.code !== '23505') throw error;
      const existing = await currentPlate(db, user.id);
      if (existing.error) throw existing.error;
      if (existing.data) {
        return Response.json({ error: 'A Connect Plate already exists. Reload the form to edit it.' }, { status: 409 });
      }
    }
    return Response.json({ error: 'A public address could not be assigned. Try again.' }, { status: 409 });
  } catch {
    return Response.json({ error: 'Your Connect Plate could not be saved. Try again.' }, { status: 503 });
  }
}
