import { adminFor, database, userFor } from "@/lib/billing/server";
import { isOwnedAdPath } from "@/lib/ad-workflow";
import { validId } from "@/lib/documents/files";
import { databaseFeatureError, featureError, privateHeaders, revisionNumber } from "@/lib/feature-response";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    const ownerView = params.get("view") === "owner";
    const user = await (ownerView ? adminFor(request) : userFor(request));
    if (!user) return featureError(ownerView ? "Owner access required." : "Sign in to view your ad history.", ownerView ? 403 : 401);
    if (!validId(id)) return featureError("Advertisement not found.", 404);
    const db = database();
    let lookup = db.from("ad_requests").select("id,user_id,preview_url").eq("id", id);
    if (!ownerView) lookup = lookup.eq("user_id", user.id);
    const { data: ad, error } = await lookup.maybeSingle();
    if (error) throw error;
    if (!ad) return featureError("Advertisement not found.", 404);

    const [stages, messages, proofs, legacy, schedule, notes] = await Promise.all([
      db.from("ad_status_events").select("event_order,status,actor_role,occurred_at").eq("ad_request_id", id).order("event_order", { ascending: false }).limit(50),
      db.from("ad_communications").select("event_order,direction,body,actor_user_id,occurred_at").eq("ad_request_id", id).order("event_order", { ascending: false }).limit(50),
      db.from("ad_proof_versions").select("id,storage_path,published_at,observed_at").eq("ad_request_id", id).order("observed_at", { ascending: false }).limit(20),
      db.from("ad_legacy_snapshots").select("status,owner_update,merchant_feedback").eq("ad_request_id", id).maybeSingle(),
      db.from("ad_schedule_metadata").select("revision,ad_type,confirmed_start_date,confirmed_end_date").eq("ad_request_id", id).order("revision", { ascending: false }).limit(1).maybeSingle(),
      ownerView ? db.from("administrator_ad_current_notes").select("id,revision,body,redacted,created_at").eq("ad_request_id", id).order("created_at", { ascending: false }).limit(50) : null,
    ]);
    for (const result of [stages, messages, proofs, legacy, schedule, notes]) if (result?.error) throw result.error;
    const versions = await Promise.all((proofs.data ?? []).filter(proof => {
      // Legacy pointers without a recorded publication stay in the owner's history.
      return proof.storage_path !== ad.preview_url &&
        (ownerView || proof.published_at !== null) && isOwnedAdPath(proof.storage_path, ad.user_id, id);
    }).map(async proof => {
      const {data} = await db.storage.from("ad-previews").createSignedUrl(proof.storage_path, 120);
      return { id: proof.id, publishedAt: proof.published_at, url: data?.signedUrl ?? null };
    }));
    const events = [
      ...(stages.data ?? []).map(({event_order, status, actor_role, occurred_at}) => ({
        order: event_order, text: status, actor: actor_role, time: occurred_at,
      })),
      ...(messages.data ?? []).map(({event_order, direction, body, actor_user_id, occurred_at}) => ({
        order: event_order, text: body, actor: actor_user_id ? (direction === "owner_to_merchant" ? "owner" : "merchant") : null, time: occurred_at,
      })),
    ].sort((a, b) => b.order - a.order);
    return Response.json({ events, versions, legacy: legacy.data, schedule: schedule.data, ...(ownerView ? {notes:notes?.data} : {}) }, {headers: privateHeaders});
  } catch {
    return featureError("Unable to load advertisement history.", 503);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await adminFor(request);
    if (!owner) return featureError("Owner access required.", 403);
    const body = await request.json().catch(() => null);
    if (!body || !validId(body.id)) return featureError("Invalid advertisement.", 400);
    const db = database();
    let result;
    if (body.action === "note" && typeof body.text === "string" && body.text.trim() && body.text.length <= 5000) {
      result = await db.rpc("add_portal_administrator_note", {p_actor:owner.id,p_ad_id:body.id,p_body:body.text.trim()});
    } else if (body.action === "revision" && validId(body.note) && revisionNumber(body.revision) &&
      typeof body.reason === "string" && body.reason.trim() && body.reason.length <= 500 &&
      (body.text === null || (typeof body.text === "string" && body.text.trim() && body.text.length <= 5000))) {
      const note = await db.from("administrator_ad_current_notes").select("id").eq("id",body.note).eq("ad_request_id",body.id).maybeSingle();
      if (note.error) throw note.error;
      if (!note.data) return featureError("Note not found.",404);
      result = await db.rpc("revise_portal_administrator_note",{p_actor:owner.id,p_note_id:body.note,p_expected_revision:body.revision,p_body:body.text?.trim() ?? null,p_reason:body.reason.trim()});
    } else if (body.action === "schedule" && revisionNumber(body.revision) && /^[a-z][a-z0-9_]{0,47}$/.test(body.type) &&
      typeof body.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.start) && typeof body.end === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(body.end) && body.end >= body.start &&
      (body.reason == null || (typeof body.reason === "string" && body.reason.length <= 500))) {
      result = await db.rpc("confirm_portal_ad_schedule",{p_actor:owner.id,p_ad_id:body.id,p_expected_revision:body.revision,
        p_type:body.type,p_start:body.start,p_end:body.end,p_reason:body.reason?.trim() || null});
    } else {
      return featureError("Check the fields before saving.", 400);
    }
    if (result.error) return databaseFeatureError(result.error,"Unable to save the ad details.");
    return Response.json({success:true},{headers:privateHeaders});
  } catch {
    return featureError("Unable to save the ad details.",503);
  }
}
