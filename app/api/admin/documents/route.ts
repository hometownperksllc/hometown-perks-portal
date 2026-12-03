import { adminFor, database } from '@/lib/billing/server';
import { DOCUMENT_LIMIT, documentName, validId, validPdf } from '@/lib/documents/files';

const noStore = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  try {
    if (!await adminFor(request)) return Response.json({ error: 'Owner access required.' }, { status: 403 });
    const merchantId = new URL(request.url).searchParams.get('merchantId');
    if (merchantId && !validId(merchantId)) return Response.json({ error: 'Invalid merchant.' }, { status: 400 });

    const db = database();
    const [merchants, documents] = await Promise.all([
      db.from('merchants').select('id,business_name,email,user_id').order('business_name'),
      merchantId
        ? db.from('merchant_documents').select('id,title,file_name,file_size,created_at')
          .eq('merchant_id', merchantId).order('created_at', { ascending: false })
        : { data: [], error: null },
    ]);
    if (merchants.error) throw merchants.error;
    if (documents.error) throw documents.error;
    return Response.json({
      merchants: merchants.data.map(merchant => ({
        id: merchant.id,
        businessName: merchant.business_name,
        email: merchant.email,
        accountLinked: Boolean(merchant.user_id),
      })),
      documents: documents.data,
    }, { headers: noStore });
  } catch {
    return Response.json({ error: 'Unable to load merchant documents.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const owner = await adminFor(request);
    if (!owner) return Response.json({ error: 'Owner access required.' }, { status: 403 });
    if (Number(request.headers.get('content-length')) > DOCUMENT_LIMIT + 65536) {
      return Response.json({ error: 'Choose a PDF no larger than 3 MB.' }, { status: 413 });
    }
    const form = await request.formData().catch(() => null);
    const merchantId = form?.get('merchantId');
    const rawTitle = form?.get('title');
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    const file = form?.get('file');
    if (!validId(merchantId) || !title || title.length > 160 || !(file instanceof File) || !file.size
      || !['', 'application/pdf', 'application/octet-stream'].includes(file.type)) {
      return Response.json({ error: 'Select a merchant, enter a title and choose a PDF.' }, { status: 400 });
    }
    if (file.size > DOCUMENT_LIMIT) return Response.json({ error: 'Choose a PDF no larger than 3 MB.' }, { status: 413 });
    if (form?.get('confirmMerchant') !== 'yes') {
      return Response.json({ error: 'Confirm that the document belongs to the selected merchant.' }, { status: 400 });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!validPdf(bytes)) return Response.json({ error: 'The selected file is not a valid PDF.' }, { status: 400 });

    const db = database();
    const merchant = await db.from('merchants').select('id,user_id').eq('id', merchantId).maybeSingle();
    if (merchant.error) throw merchant.error;
    if (!merchant.data) return Response.json({ error: 'Merchant not found.' }, { status: 404 });

    const id = crypto.randomUUID();
    const path = `${merchantId}/${id}.pdf`;
    const storage = db.storage.from('merchant-documents');
    const upload = await storage.upload(path, bytes, { contentType: 'application/pdf', upsert: false });
    if (upload.error) throw upload.error;

    const saved = await db.from('merchant_documents').insert({
      id,
      merchant_id: merchantId,
      title,
      file_name: documentName(file.name),
      storage_path: path,
      file_size: file.size,
      uploaded_by: owner.id,
    });
    if (saved.error) {
      // Remove the object only if the database confirms the insert did not succeed.
      const current = await db.from('merchant_documents').select('id').eq('id', id).maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) {
        await storage.remove([path]);
        throw saved.error;
      }
    }
    let notificationRecorded = true;
    if (merchant.data.user_id) {
      try {
        const { error } = await db.from('portal_notification_records').upsert({
          recipient_user_id: merchant.data.user_id, event_key: 'document:' + id, kind: 'document_available', document_id: id,
        }, { onConflict: 'recipient_user_id,event_key', ignoreDuplicates: true });
        notificationRecorded = !error;
      } catch {
        notificationRecorded = false;
      }
    }
    return Response.json({ success: true, id, ...(!notificationRecorded ? { notificationRecorded } : {}) }, { headers: noStore });
  } catch {
    return Response.json({ error: 'Document upload could not be confirmed. Refresh the document list before retrying.' }, { status: 503 });
  }
}
