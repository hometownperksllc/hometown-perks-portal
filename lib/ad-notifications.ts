import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

function proofDigest(path:string) {
  return createHash("sha256").update(path,"utf8").digest("hex");
}

export async function notifyProof(db:SupabaseClient,ad:{id:string;user_id:string},proof:string) {
  try {
    const {error}=await db.from("portal_notification_records").upsert({
      recipient_user_id:ad.user_id,event_key:"ad-proof:"+proofDigest(proof),kind:"ad_proof_ready",ad_request_id:ad.id,
    },{onConflict:"recipient_user_id,event_key",ignoreDuplicates:true});
    return !error;
  } catch {return false;}
}

export async function notifyReview(db:SupabaseClient,adId:string,proof:string,approved:boolean) {
  const kind=approved?"ad_approved":"ad_revision_requested";
  try {
    const owners=await db.from("portal_admin_users").select("user_id");
    if(owners.error)return false;
    if(!owners.data.length)return true;
    const {error}=await db.from("portal_notification_records").upsert(owners.data.map(({user_id})=>({
      recipient_user_id:user_id,event_key:"ad-review:"+proofDigest(proof)+":"+kind,kind,ad_request_id:adId,
    })),{onConflict:"recipient_user_id,event_key",ignoreDuplicates:true});
    return !error;
  } catch {return false;}
}
