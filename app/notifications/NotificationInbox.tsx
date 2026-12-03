"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

const labels = {
  ad_proof_ready: "A new proof is ready",
  ad_revision_requested: "An advertiser requested changes",
  ad_approved: "An advertiser approved a proof",
  document_available: "A document is available",
} as const;
type Item = {id:string;kind:keyof typeof labels;ad_request_id:string|null;document_id:string|null;created_at:string;read_at:string|null};

export default function NotificationInbox({owner=false}:{owner?:boolean}) {
  const [items,setItems]=useState<Item[]|null>(null);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  const [busy,setBusy]=useState<string|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    async function load() {
      try {
        const db=getSupabase();
        const {data:{session}}=await db.auth.getSession();
        if(!session) throw new Error("Sign in to see your notifications.");
        if(owner) {
          const membership=await db.from("portal_admin_users").select("user_id").eq("user_id",session.user.id).maybeSingle();
          if(membership.error||!membership.data) throw new Error("Owner access required.");
        }
        const {data,error:issue}=await db.from("portal_notification_records").select("id,kind,ad_request_id,document_id,created_at,read_at")
          .order("created_at",{ascending:false}).limit(100).abortSignal(controller.signal);
        if(issue) throw new Error("Unable to load your notifications.");
        if(!controller.signal.aborted) setItems(data);
      } catch(err) {
        if(!controller.signal.aborted) setError(err instanceof Error?err.message:"Unable to load your notifications.");
      }
    }
    void load();
    return ()=>controller.abort();
  },[attempt,owner]);

  async function mark(id:string) {
    setBusy(id);
    setError("");
    try {
      const {data,error:issue}=await getSupabase().from("portal_notification_records")
        .update({read_at:null}).eq("id",id).select("id,read_at").maybeSingle();
      if(issue||!data?.read_at) throw new Error("Unable to mark this notification read.");
      setItems(rows=>rows?.map(row=>row.id===id?{...row,read_at:data.read_at}:row)??null);
    } catch {setError("Unable to mark this notification read. Try again.");}
    finally {setBusy(null);}
  }

  return <main className="portal-workspace"><div className="portal-container space-y-5">
    <header className="flex flex-wrap justify-between gap-3"><h1 className="portal-heading">Notifications</h1>
      <button className="portal-button" type="button" onClick={()=>{setError("");setItems(null);setAttempt(value=>value+1);}}>Refresh notifications</button></header>
    {error&&<p role="alert" className="portal-panel p-4 text-rose-200">{error}</p>}
    {!items&&!error&&<p role="status">Loading notifications…</p>}
    {items?.length===0&&<p role="status" className="portal-panel p-4">You have no notifications yet.</p>}
    {items&&items.length>0&&<ul className="space-y-3">
      {items.map(row=><li className="portal-panel flex flex-wrap items-center justify-between gap-3 p-4" key={row.id}>
        <div><Link className="font-semibold text-blue-200 underline" href={row.ad_request_id?
          (owner?`/admin/ad-requests?q=${row.ad_request_id}`:`/ad-timeline#request-${row.ad_request_id}`):(owner?"/admin/documents":"/documents")}>{labels[row.kind]}</Link>
          <p className="portal-muted text-sm">{new Date(row.created_at).toLocaleString()} · {row.read_at?"Read":"Unread"}</p></div>
        {!row.read_at&&<button type="button" className="portal-button" disabled={busy!==null} onClick={()=>void mark(row.id)}>Mark as read</button>}
      </li>)}
    </ul>}
  </div></main>;
}
