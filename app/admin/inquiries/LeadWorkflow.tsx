"use client";
import { useState, type FormEvent } from "react";
import { ownerRequest } from "../owner-request";
import { leadStages, type LeadStage } from "@/lib/lead-stages";

type LeadData = {
  workflow: { status:LeadStage;follow_up_at:string|null;archived_at:string|null;revision:number;merchant_id:string|null;converted_at:string|null } | null;
  activity: { revision:number;detail:string|null;after_state:{status:LeadStage;archived_at:string|null};created_at:string }[];
  merchants: {id:string;business_name:string}[];
};

function localInput(value?:string|null) {
  if (!value) return "";
  const date=new Date(value);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

export function LeadReminders({revision}:{revision:number}) {
  return <DueList key={revision}/>;
}

function DueList() {
  const [due,setDue]=useState<{id:string;name:string;time:string}[]|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function load() {
    setBusy(true);
    setError("");
    try {setDue((await ownerRequest<{due:NonNullable<typeof due>}>("/api/admin/leads")).due);}
    catch {setError("Unable to load follow-up reminders.");}
    finally {setBusy(false);}
  }
  return <section className="portal-panel space-y-2 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Follow-up reminders</h2>
      <button type="button" className="portal-button" disabled={busy} onClick={()=>void load()}>{busy?"Loading…":"Check due follow-ups"}</button></div>
    {error&&<p role="alert">{error}</p>}
    {due&&(due.length?<ul className="space-y-1">{due.map(row=><li key={row.id}>{row.name} · {new Date(row.time).toLocaleString()}</li>)}</ul>:<p role="status">No follow-ups are due.</p>)}
  </section>;
}

export default function LeadWorkflow({id,onSaved}:{id:string;onSaved:()=>void}) {
  const [data,setData]=useState<LeadData|null>(null);
  const [stage,setStage]=useState<LeadStage>("new");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const path=`/api/admin/leads?id=${id}`;
  async function update(body?:Record<string,unknown>) {
    setBusy(true);
    setError("");
    try {
      if(body) await ownerRequest(path,{body:{id,...body}});
      const current=await ownerRequest<LeadData>(path);
      setData(current);
      setStage(current.workflow?.status ?? "new");
      if(body) onSaved();
    } catch(err){setError(err instanceof Error?err.message:"Unable to load lead.");}
    finally{setBusy(false);}
  }
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const due=String(form.get("due")??"");
    void update({revision:data?.workflow?.revision??0,status:stage,followUp:due?new Date(due).toISOString():null,
      archived:form.get("archived")==="on",merchant:form.get("merchant")||null,detail:form.get("detail")||null});
  }
  const converted=data?.workflow?.status==="converted";
  return <section className="mt-4 space-y-3 border-t border-slate-700 pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Lead workflow</h3>
      <button type="button" className="portal-button" disabled={busy} onClick={()=>void update()}>{data?"Reload lead":"Manage lead"}</button></div>
    {error&&<p role="alert" className="text-rose-200">{error}</p>}
    {data&&<>
      <form className="grid gap-3" key={data.workflow?.revision??0} onSubmit={save}>
        <label>Stage<select className="portal-field" disabled={busy||converted} value={stage} onChange={event=>setStage(event.target.value as LeadStage)}>
          {Object.entries(leadStages).filter(([value])=>value!=="converted"||converted||(data.workflow?.status==="onboarding"&&!data.workflow.archived_at))
            .map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        {stage==="converted"&&!converted&&<label>Approve conversion to existing merchant<select name="merchant" required className="portal-field">
          <option value="">Select merchant</option>{data.merchants.map(row=><option key={row.id} value={row.id}>{row.business_name}</option>)}</select></label>}
        {converted&&<p>Converted to {data.merchants.find(row=>row.id===data.workflow?.merchant_id)?.business_name??"linked merchant"}.</p>}
        {stage!=="converted"&&stage!=="not_interested"&&<label>Follow-up (local time)<input type="datetime-local" name="due" className="portal-field" defaultValue={localInput(data.workflow?.follow_up_at)}/></label>}
        <label>Contact or activity note<textarea name="detail" className="portal-field" maxLength={5000}/></label>
        <label><input type="checkbox" name="archived" defaultChecked={Boolean(data.workflow?.archived_at)}/> Archive lead</label>
        <button className="portal-button" disabled={busy}>{stage==="converted"&&!converted?"Approve conversion":"Save lead"}</button>
      </form>
      {data.activity.length>0&&<div><h4 className="font-semibold">Activity</h4><ul className="space-y-2">{data.activity.map(row=><li key={row.revision} className="break-words">
        <span className="portal-muted text-sm">{new Date(row.created_at).toLocaleString()} · {leadStages[row.after_state.status]}{row.after_state.archived_at?" · Archived":""}</span>
        {row.detail&&<p className="whitespace-pre-wrap">{row.detail}</p>}</li>)}</ul></div>}
    </>}
  </section>;
}
