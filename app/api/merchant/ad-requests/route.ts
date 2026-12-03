import { notifyReview } from "@/lib/ad-notifications";
import { isStoredAdFile } from "@/lib/ad-storage";
import { AD_ATTACHMENT_LIMIT, AD_TEXT_LIMIT, canReviewAd, isAdDecision, isOwnedAdPath, validRequestedDates } from "@/lib/ad-workflow";
import { database, userFor } from "@/lib/billing/server";
import { validId } from "@/lib/documents/files";

const noStore = { "Cache-Control": "private, no-store" };

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

export async function POST(request: Request) {
  try {
    const user = await userFor(request);
    if (!user) return fail("Sign in to submit an advertisement request.", 401);
    const body = await request.json().catch(() => null);
    if (!validId(body?.id) || typeof body.title !== "string" || typeof body.notes !== "string" ||
        body.title.length > 160 || body.notes.length > AD_TEXT_LIMIT || !Array.isArray(body.files) ||
        body.files.length > AD_ATTACHMENT_LIMIT || new Set(body.files).size !== body.files.length ||
        !body.files.every((path: unknown) => isOwnedAdPath(path, user.id, body.id))) {
      return fail("Check the request details and attached files.", 400);
    }

    const title = body.title.trim();
    const notes = body.notes.trim();
    if (!notes && !body.files.length) return fail("Add advertisement instructions or attach a file.", 400);

    const db = database();
    const previous = await db.from("ad_requests").select("*").eq("id", body.id).eq("user_id", user.id).maybeSingle();
    if (previous.error) throw previous.error;
    if (previous.data) return Response.json({ success: true, request: previous.data }, { headers: noStore });

    if (!title) return fail("Enter a descriptive promotion title.", 400);
    if (!validRequestedDates(body.requestedStart, body.requestedEnd)) return fail("Check the requested advertising dates.", 400);

    const merchant = await db.from("merchants").select("business_name").eq("user_id", user.id).maybeSingle();
    if (merchant.error) throw merchant.error;
    if (!merchant.data) return fail("Complete your merchant account setup before submitting an advertisement.", 403);

    const files = await Promise.all(body.files.map((path: string) => isStoredAdFile(db, "ad-request-files", path)));
    if (files.some((valid) => !valid)) return fail("One or more attachments are unavailable. Attach the files again.", 400);

    const fields = {
      promotion_title: title,
      start_date: body.requestedStart || null,
      end_date: body.requestedEnd || null,
      promotion_details: notes || null,
      request_month: new Date().toISOString().slice(0, 7),
      uploaded_files: body.files,
    };
    const {data,error} = await (process.env.PORTAL_AD_ATTRIBUTION === "true"
      ? db.rpc("write_attributed_ad_request",{p_actor:user.id,p_ad_id:body.id,p_action:"submit",p_values:fields}).single()
      : db.from("ad_requests").insert({id:body.id,user_id:user.id,business_name:merchant.data.business_name,...fields}).select("*").single());
    if (error?.code === "23505") {
      const retry = await db.from("ad_requests").select("*").eq("id", body.id).eq("user_id", user.id).maybeSingle();
      if (!retry.error && retry.data) return Response.json({ success: true, request: retry.data }, { headers: noStore });
    }
    if (error) throw error;
    return Response.json({ success: true, request: data }, { status: 201, headers: noStore });
  } catch {
    return fail("Unable to submit the advertisement request. Try again.", 503);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await userFor(request);
    if (!user) return fail("Sign in to review your advertisement proof.", 401);
    const body = await request.json().catch(() => null);
    if (!validId(body?.id) || !isAdDecision(body.decision) || typeof body.preview_path !== "string") {
      return fail("Invalid advertisement review.", 400);
    }

    const feedback = typeof body.feedback === "string" ? body.feedback.trim() : "";
    if (body.decision === "Changes Requested" && (!feedback || feedback.length > AD_TEXT_LIMIT)) {
      return fail("Describe the changes you need in 5,000 characters or fewer.", 400);
    }

    const db = database();
    const ownedAd = () => db.from("ad_requests").select("*").eq("id", body.id).eq("user_id", user.id).maybeSingle();
    const { data: ad, error: lookupError } = await ownedAd();
    if (lookupError) throw lookupError;
    if (!ad) return fail("Advertisement request not found.", 404);

    async function savedReview(row: { preview_url: string | null; merchant_approval_status: string | null; merchant_feedback: string | null }) {
      if (row.preview_url !== body.preview_path || row.merchant_approval_status !== body.decision) return null;
      if (body.decision === "Changes Requested" && row.merchant_feedback !== feedback) {
        return fail("A different revision request has already been saved for this proof. Refresh the timeline to view it.", 409);
      }
      const recorded = await notifyReview(db,ad.id,body.preview_path,body.decision==="Approved");
      return Response.json({success:true,request:row,...(!recorded?{notificationRecorded:false}:{})},{headers:noStore});
    }

    const saved = await savedReview(ad);
    if (saved) return saved;
    if (!canReviewAd(ad, body.preview_path)) {
      return fail("This proof is no longer awaiting review. Refresh the timeline to see the latest proof and status.", 409);
    }
    if (!(await isStoredAdFile(db, "ad-previews", body.preview_path))) {
      return fail("This proof is unavailable. Ask Hometown Perks for a replacement proof before reviewing it.", 409);
    }

    const updates = body.decision === "Approved" ? { approved_at: new Date().toISOString() } : {
      approved_at: null,
      merchant_feedback: feedback,
    };
    const changes = {
      ...updates,
      status: body.decision,
      merchant_approval_status: body.decision,
    };
    const {data,error} = await (process.env.PORTAL_AD_ATTRIBUTION === "true"
      ? db.rpc("write_attributed_ad_request",{p_actor:user.id,p_ad_id:ad.id,p_action:"review",p_values:changes,
          p_expected:{status:"Ready for Review",preview_url:body.preview_path,merchant_approval_status:null}}).maybeSingle()
      : db.from("ad_requests").update(changes).eq("id",ad.id).eq("user_id",user.id).eq("status","Ready for Review")
          .eq("preview_url",body.preview_path).is("merchant_approval_status",null).select("*").maybeSingle());
    if (error) throw error;
    if (data) {
      const recorded = process.env.PORTAL_AD_ATTRIBUTION === "true" || await notifyReview(db,ad.id,body.preview_path,body.decision==="Approved");
      return Response.json({success:true,request:data,...(!recorded?{notificationRecorded:false}:{})},{headers:noStore});
    }

    const latest = await ownedAd();
    if (latest.error) throw latest.error;
    const completed = latest.data && await savedReview(latest.data);
    return completed || fail("This proof changed during review. Refresh the timeline and open the latest proof.", 409);
  } catch {
    return fail("Unable to save your review. Try again.", 503);
  }
}
