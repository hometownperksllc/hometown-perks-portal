import { adminFor, database } from "@/lib/billing/server";
import { validId } from "@/lib/documents/files";
import { databaseFeatureError, featureError, privateHeaders, revisionNumber } from "@/lib/feature-response";
import { leadStages } from "@/lib/lead-stages";

export async function GET(request: Request) {
  try {
    const owner = await adminFor(request);
    if (!owner) return featureError("Owner access required.", 403);
    const id = new URL(request.url).searchParams.get("id");
    const db = database();
    if (id === null) {
      const {data,error} = await db.rpc("get_due_portal_advertiser_follow_ups",{p_actor:owner.id}).limit(50);
      if (error) throw error;
      const ids = (data ?? []).map((item:{inquiry_id:string})=>item.inquiry_id);
      const matches = ids.length ? await db.from("advertiser_inquiries").select("id,business_name").in("id",ids) : null;
      if(matches?.error) throw matches.error;
      const names = new Map(matches?.data?.map(row=>[row.id,row.business_name]));
      return Response.json({ due: (data ?? []).map((row:{inquiry_id:string;follow_up_at:string})=>({
        id:row.inquiry_id,name:names.get(row.inquiry_id) ?? "Advertiser",time:row.follow_up_at,
      })) },{headers:privateHeaders});
    }
    if (!validId(id)) return featureError("Inquiry not found.",404);
    const [inquiry, workflow, activity, merchants] = await Promise.all([
      db.from("advertiser_inquiries").select("id").eq("id",id).maybeSingle(),
      db.from("advertiser_lead_workflow").select("status,follow_up_at,archived_at,revision,merchant_id,converted_at").eq("inquiry_id",id).maybeSingle(),
      db.from("advertiser_lead_activity").select("revision,detail,after_state,created_at").eq("inquiry_id",id).order("revision",{ascending:false}).limit(40),
      db.from("merchants").select("id,business_name").order("business_name").limit(1000),
    ]);
    for (const part of [inquiry,workflow,activity,merchants]) if(part.error) throw part.error;
    if (!inquiry.data) return featureError("Inquiry not found.",404);
    return Response.json({workflow:workflow.data, activity:activity.data, merchants:merchants.data},{headers:privateHeaders});
  } catch {
    return featureError("Unable to load advertiser workflow.",503);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await adminFor(request);
    if (!owner) return featureError("Owner access required.",403);
    const body=await request.json().catch(()=>null);
    if (!body || !validId(body.id) || !revisionNumber(body.revision) || typeof body.status!=="string" ||
      !Object.hasOwn(leadStages,body.status) || typeof body.archived!=="boolean" ||
      (body.merchant != null && !validId(body.merchant)) ||
      (body.detail != null && (typeof body.detail!=="string" || body.detail.length>5000)) ||
      (body.followUp != null && (typeof body.followUp !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(body.followUp) || !Number.isFinite(Date.parse(body.followUp))))) {
      return featureError("Check the stage, follow-up date and merchant selection.",400);
    }
    const {error}=await database().rpc("save_portal_advertiser_lead",{
      p_actor:owner.id,p_inquiry_id:body.id,p_expected_revision:body.revision,p_status:body.status,
      p_follow_up_at:["converted","not_interested"].includes(body.status)?null:body.followUp ?? null,
      p_archived:body.archived,p_merchant_id:body.merchant ?? null,p_detail:body.detail?.trim() || null,
    });
    if(error) return databaseFeatureError(error,"Unable to save lead workflow.");
    return Response.json({success:true},{headers:privateHeaders});
  } catch {
    return featureError("Unable to save lead workflow.",503);
  }
}
