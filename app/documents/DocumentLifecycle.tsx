"use client";
import { useState, type FormEvent } from "react";
import { ownerRequest } from "@/app/admin/owner-request";
import { agreementStates, type AgreementState } from "@/lib/agreement-states";

type Lifecycle = {category:string|null;agreement_status:AgreementState|null;signed_on:string|null;archived_at:string|null;revision:number};
type Result = {lifecycle:Lifecycle|null;history:{event_order:number;kind:string;recorded_at:string;title:string|null;state:AgreementState|null}[]};

export default function DocumentLifecycle({id,owner}:{id:string;owner:boolean}) {
  const [data,setData]=useState<Result|null>(null);
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const path=`/api/document-lifecycle?id=${id}${owner?"&view=owner":""}`;
  async function update(body?:Record<string,unknown>) {
    setSaving(true);
    setError("");
    try {
      if(body) await ownerRequest(path,{body:{id,...body}});
      setData(await ownerRequest<Result>(path,{signInMessage:"Sign in to see document history."}));
    } catch(err){setError(err instanceof Error?err.message:"Could not load document details.");}
    finally{setSaving(false);}
  }
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    void update({revision:data?.lifecycle?.revision??0,category:fields.get("category")||null,agreement:fields.get("agreement")||null,
      signedOn:fields.get("signedOn")||null,archived:fields.get("archived")==="on"});
  }
  const state=data?.lifecycle;
  return <section className="mt-3 space-y-2">
    <button type="button" className="portal-button" disabled={saving} onClick={()=>void update()}>{data?"Reload document details":"Document details and history"}</button>
    {error&&<p className="text-rose-200" role="alert">{error}</p>}
    {data&&<>
      <p className="portal-muted text-sm">{state?.category?.replaceAll("_"," ")||"Uncategorized"} · {state?.agreement_status?agreementStates[state.agreement_status]:"No agreement status"}{state?.archived_at?" · Archived":""}</p>
      {state?.signed_on&&<p className="text-sm">Signed on {state.signed_on}</p>}
      {owner&&<form className="grid gap-2 sm:grid-cols-2" key={state?.revision??0} onSubmit={save}>
        <label>Category<input className="portal-field" name="category" pattern="[a-z][a-z0-9_]{0,47}" placeholder="e.g. agreement" defaultValue={state?.category??""}/></label>
        <label>Agreement status<select className="portal-field" name="agreement" defaultValue={state?.agreement_status??""}><option value="">No status</option>{Object.entries(agreementStates).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>Signed on<input type="date" name="signedOn" className="portal-field" defaultValue={state?.signed_on??""}/></label>
        <label className="self-end"><input type="checkbox" name="archived" defaultChecked={Boolean(state?.archived_at)}/> Archive document</label>
        <button className="portal-button sm:col-span-2" disabled={saving}>Save document details</button>
      </form>}
      {data.history.length>0&&<ul className="space-y-1 text-sm" aria-label="Document history">{data.history.map(item=><li key={item.event_order}>
        {item.kind.replaceAll("_"," ")} · {new Date(item.recorded_at).toLocaleString()}{item.state?` · ${agreementStates[item.state]}`:""}{item.title?` · ${item.title}`:""}
      </li>)}</ul>}
    </>}
  </section>;
}
