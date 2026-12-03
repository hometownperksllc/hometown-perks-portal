"use client";

import { useState, type FormEvent } from "react";
import { ownerRequest } from "@/app/admin/owner-request";

type History = {
  events: {order:number;text:string;actor:string|null;time:string}[];
  versions: {id:string;url:string|null;publishedAt:string|null}[];
  legacy: {status:string;owner_update:string|null;merchant_feedback:string|null}|null;
  schedule: {revision:number;ad_type:string;confirmed_start_date:string;confirmed_end_date:string}|null;
  notes?: {id:string;revision:number;body:string|null;redacted:boolean}[];
};

export default function AdHistory({id,owner=false}:{id:string;owner?:boolean}) {
  const [history,setHistory]=useState<History|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [edited,setEdited]=useState<string|null>(null);
  const path = `/api/ad-history?id=${id}${owner?"&view=owner":""}`;

  async function run(body?:Record<string,unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    let saved = false;
    try {
      if (body) {
        await ownerRequest(path,{body:{id,...body}});
        saved = true;
      }
      setHistory(await ownerRequest<History>(path,{signInMessage:"Sign in to see advertisement history."}));
      setEdited(null);
    } catch (err) {
      if (saved) {
        setHistory(null);
        setError("Saved. Load the history again to see the updated record.");
      } else {
        setError(err instanceof Error ? err.message : "Unable to load ad history.");
      }
    } finally {setBusy(false);}
  }
  function save(event:FormEvent<HTMLFormElement>, body:(form:FormData)=>Record<string,unknown>) {
    event.preventDefault();
    void run(body(new FormData(event.currentTarget)));
  }

  return <section className="space-y-3 rounded-xl border border-slate-700 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Advertisement history</h3>
      <button type="button" className="portal-button" disabled={busy} onClick={()=>void run()}>{busy?"Loading…":history?"Refresh history":"Load history"}</button></div>
    {error&&<p role="alert" className="text-rose-200">{error}</p>}
    {history&&<>
      <p>{history.schedule ? `Confirmed: ${history.schedule.confirmed_start_date} to ${history.schedule.confirmed_end_date} · ${history.schedule.ad_type.replaceAll("_"," ")} (New York)` : "No confirmed dates yet."}</p>
      {history.legacy&&(history.legacy.owner_update||history.legacy.merchant_feedback)&&<div className="space-y-1"><h4>Earlier updates · dates and authors unavailable</h4>
        {[history.legacy.owner_update,history.legacy.merchant_feedback].filter(Boolean).map((body,index)=><p className="whitespace-pre-wrap break-words" key={index}>{body}</p>)}</div>}
      {history.events.length>0&&<ol className="space-y-2">{history.events.map(event=><li key={event.order} className="border-t border-slate-700 pt-2">
        <p className="portal-muted text-xs">{new Date(event.time).toLocaleString()} · {event.actor==="owner"?"Hometown Perks":event.actor==="merchant"?"Merchant":"Author unknown"}</p>
        <p className="whitespace-pre-wrap break-words">{event.text}</p>
      </li>)}</ol>}
      {history.versions.length>0&&<ul className="space-y-1">{history.versions.map(proof=><li key={proof.id}>{proof.url?
        <a href={proof.url} target="_blank" rel="noreferrer" className="text-blue-300 underline">Open previous proof {proof.publishedAt?new Date(proof.publishedAt).toLocaleDateString():"(date unknown)"}</a>:"Previous proof unavailable"}</li>)}</ul>}
      {owner&&<>
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={event=>save(event, f=>({action:"schedule",revision:history.schedule?.revision ?? 0,type:f.get("type"),start:f.get("start"),end:f.get("end"),reason:f.get("reason")}))}>
          <label>Ad type<input name="type" className="portal-field" required pattern="[a-z][a-z0-9_]{0,47}" placeholder="e.g. seasonal" defaultValue={history.schedule?.ad_type}/></label>
          <label>Start date<input name="start" className="portal-field" type="date" required defaultValue={history.schedule?.confirmed_start_date}/></label>
          <label>End date<input name="end" className="portal-field" type="date" required defaultValue={history.schedule?.confirmed_end_date}/></label>
          <label>Schedule reason<input name="reason" className="portal-field" required={Boolean(history.schedule)} maxLength={500}/></label>
          <button className="portal-button sm:col-span-2" disabled={busy}>Confirm schedule</button>
        </form>
        <h4 className="font-semibold">Private administrator notes</h4>
        {history.notes?.map(note=><div key={note.id} className="space-y-2">
          <p className="whitespace-pre-wrap break-words">{note.redacted?"Redacted note":note.body}</p>
          {!note.redacted&&<button type="button" className="portal-button" onClick={()=>setEdited(edited===note.id?null:note.id)}>{edited===note.id?"Cancel":"Correct or redact"}</button>}
          {edited===note.id&&<form className="space-y-2" onSubmit={event=>save(event,f=>({action:"revision",note:note.id,revision:note.revision,text:f.get("redact")?null:f.get("text"),reason:f.get("reason")}))}>
            <label>Corrected note<textarea name="text" className="portal-field" defaultValue={note.body??""} maxLength={5000}/></label>
            <label className="block"><input name="redact" type="checkbox"/> Redact note</label>
            <label>Correction or redaction reason<input name="reason" className="portal-field" required maxLength={500}/></label>
            <button className="portal-button" disabled={busy}>Save revision</button>
          </form>}
        </div>)}
        <form className="space-y-2" onSubmit={event=>save(event,f=>({action:"note",text:f.get("text")}))}>
          <label>New private note<textarea name="text" className="portal-field" required maxLength={5000}/></label>
          <button className="portal-button" disabled={busy}>Save private note</button>
        </form>
      </>}
    </>}
  </section>;
}
