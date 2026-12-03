import { notifyProof } from "@/lib/ad-notifications";
import { isStoredAdFile } from "@/lib/ad-storage";
import { AD_TEXT_LIMIT, adStatus, canSetOwnerAdStatus, isAdStatus, isOwnedAdPath } from "@/lib/ad-workflow";
import { adminFor, database } from "@/lib/billing/server";
import { validId } from "@/lib/documents/files";

const noStore = { "Cache-Control": "private, no-store" };

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

export async function GET(request: Request) {
  try {
    if (!(await adminFor(request))) return fail("Owner access required.", 403);
    const db = database();
    const requests = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await db.from("ad_requests").select("*")
        .order("created_at", { ascending: false }).order("id")
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      requests.push(...data);
      if (data.length < pageSize) break;
    }
    return Response.json({ requests }, { headers: noStore });
  } catch {
    return fail("Unable to load advertisement requests.", 503);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await adminFor(request);
    if (!owner) return fail("Owner access required.", 403);
    const body = await request.json().catch(() => null);
    if (!validId(body?.id)) return fail("Invalid advertisement request.", 400);
    if (body.status !== undefined && !isAdStatus(body.status)) return fail("Invalid advertisement status.", 400);
    if (body.admin_notes !== undefined && (typeof body.admin_notes !== "string" || body.admin_notes.length > AD_TEXT_LIMIT)) {
      return fail("Enter an update of no more than 5,000 characters.", 400);
    }

    const changesProof = body.preview_url !== undefined;
    const changesStatus = changesProof || body.status !== undefined;
    const changesNotes = body.admin_notes !== undefined;
    if (!changesStatus && !changesNotes) return fail("No changes to save.", 400);

    const db = database();
    const { data: ad, error: lookupError } = await db.from("ad_requests").select("*").eq("id", body.id).maybeSingle();
    if (lookupError) throw lookupError;
    if (!ad) return fail("Advertisement request not found.", 404);

    if (changesProof && !isOwnedAdPath(body.preview_url, ad.user_id, ad.id)) return fail("Invalid ad proof.", 400);
    const proofSaved = changesProof && body.preview_url === ad.preview_url;
    if (proofSaved && !changesNotes) {
      const recorded = await notifyProof(db,ad,body.preview_url);
      return Response.json({success:true,request:ad,...(!recorded?{notificationRecorded:false}:{})},{headers:noStore});
    }

    const conflict = (body.expected_status !== undefined && body.expected_status !== adStatus(ad)) ||
      (body.expected_preview_path !== undefined && body.expected_preview_path !== ad.preview_url) ||
      (body.expected_admin_notes !== undefined && body.expected_admin_notes !== ad.admin_notes);
    if (conflict) return fail("This request changed while you were editing. Refresh the request and try again.", 409);

    const updates: Record<string, string | null> = {};
    if (changesNotes) updates.admin_notes = body.admin_notes.trim();

    if (changesProof && !proofSaved) {
      if (!(await isStoredAdFile(db, "ad-previews", body.preview_url))) {
        return fail("The uploaded proof could not be found or did not match the file requirements.", 400);
      }
      updates.preview_url = body.preview_url;
      updates.status = "Ready for Review";
      updates.merchant_approval_status = null;
      updates.approved_at = null;
    } else if (body.status !== undefined && body.status !== adStatus(ad)) {
      if (!canSetOwnerAdStatus(ad, body.status)) {
        return fail("The request needs a current proof or a merchant decision before it can move to that stage.", 409);
      }
      const requiresApproval = body.status === "Scheduled" || body.status === "Running";
      if ((requiresApproval || body.status === "Ready for Review") &&
        !(await isStoredAdFile(db, "ad-previews", ad.preview_url, requiresApproval ? (ad.approved_at ?? null) : undefined))) {
        return fail("The current proof or its required approval could not be verified. Send a replacement proof before advancing the request.", 409);
      }
      updates.status = body.status;
    }

    if (!Object.keys(updates).length) return Response.json({ success: true, request: ad }, { headers: noStore });

    if (process.env.PORTAL_AD_ATTRIBUTION === "true") {
      const {data,error} = await db.rpc("write_attributed_ad_request", {
        p_actor:owner.id,p_ad_id:ad.id,p_action:"owner_update",p_values:updates,
        p_expected:{status:ad.status,preview_url:ad.preview_url,merchant_approval_status:ad.merchant_approval_status,
          approved_at:ad.approved_at,...(changesNotes ? {admin_notes:ad.admin_notes} : {})},
      }).maybeSingle();
      if(error)throw error;
      if(!data)return fail("This request changed while you were editing. Refresh the request and try again.",409);
      return Response.json({success:true,request:data},{headers:noStore});
    }

    let save = db.from("ad_requests").update(updates).eq("id", ad.id);
    if (changesStatus) {
      save = save.eq("status", ad.status);
      save = ad.preview_url === null ? save.is("preview_url", null) : save.eq("preview_url", ad.preview_url);
      save = ad.merchant_approval_status === null ? save.is("merchant_approval_status", null) : save.eq("merchant_approval_status", ad.merchant_approval_status);
    }
    if (changesNotes) save = ad.admin_notes === null ? save.is("admin_notes", null) : save.eq("admin_notes", ad.admin_notes);
    const { data, error } = await save.select("*").maybeSingle();
    if (error) throw error;
    if (!data) return fail("This request changed while you were editing. Refresh the request and try again.", 409);
    const recorded = !changesProof || await notifyProof(db,data,body.preview_url);
    return Response.json({success:true,request:data,...(!recorded?{notificationRecorded:false}:{})},{headers:noStore});
  } catch {
    return fail("Unable to update the advertisement request.", 503);
  }
}
