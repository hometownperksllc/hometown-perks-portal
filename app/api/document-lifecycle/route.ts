import { adminFor, database, userFor } from "@/lib/billing/server";
import { validId } from "@/lib/documents/files";
import { databaseFeatureError, featureError, privateHeaders, revisionNumber } from "@/lib/feature-response";
import { agreementStates } from "@/lib/agreement-states";

export async function GET(request:Request) {
  try {
    const params=new URL(request.url).searchParams;
    const id=params.get("id");
    const owner=params.get("view")==="owner";
    const user=await (owner?adminFor(request):userFor(request));
    if(!user) return featureError(owner?"Owner access required.":"Sign in to view this document.",owner?403:401);
    if(!validId(id)) return featureError("Document not found.",404);
    const db=database();
    const document=await (owner
      ? db.from("merchant_documents").select("id").eq("id",id).maybeSingle()
      : db.from("merchant_documents").select("id,merchants!inner(user_id)").eq("id",id).eq("merchants.user_id",user.id).maybeSingle());
    if(document.error) throw document.error;
    if(!document.data) return featureError("Document not found.",404);
    const [lifecycle,history]=await Promise.all([
      db.from("merchant_document_lifecycle").select("category,agreement_status,signed_on,archived_at,revision").eq("document_id",id).maybeSingle(),
      db.from("merchant_document_events").select("event_order,kind,recorded_at,after_state").eq("document_id",id).order("event_order",{ascending:false}).limit(50),
    ]);
    if(lifecycle.error || history.error) throw lifecycle.error ?? history.error;
    return Response.json({lifecycle:lifecycle.data,history:(history.data??[]).map(({event_order,kind,recorded_at,after_state})=>({
      event_order,kind,recorded_at,title:after_state?.title ?? null,state:after_state?.agreement_status ?? null,
    }))},{headers:privateHeaders});
  } catch {return featureError("Unable to load document details.",503);}
}

export async function POST(request:Request) {
  try {
    const owner=await adminFor(request);
    if(!owner) return featureError("Owner access required.",403);
    const body=await request.json().catch(()=>null);
    if(!body||!validId(body.id)||!revisionNumber(body.revision)||typeof body.archived!=="boolean"||
      (body.category!=null&&(typeof body.category!=="string"||!/^[a-z][a-z0-9_]{0,47}$/.test(body.category)))||
      (body.agreement!=null&&(typeof body.agreement!=="string"||!Object.hasOwn(agreementStates,body.agreement)))||
      (body.signedOn!=null&&(typeof body.signedOn!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(body.signedOn)))) {
      return featureError("Check document category, agreement and date.",400);
    }
    const {error}=await database().rpc("save_portal_document_lifecycle",{
      p_actor:owner.id,p_document_id:body.id,p_expected_revision:body.revision,p_category:body.category ?? null,
      p_agreement_status:body.agreement ?? null,p_signed_on:body.signedOn ?? null,p_archived:body.archived,
    });
    if(error) return databaseFeatureError(error,"Unable to save document details.");
    return Response.json({success:true},{headers:privateHeaders});
  } catch {return featureError("Unable to save document details.",503);}
}
