"use client";
import { useState, type FormEvent } from "react";
import { ownerRequest } from "@/app/admin/owner-request";
import { plateButtonLabels, platePublicFields, type PlateButton, type PlateFields } from "@/lib/connect-plate-customization";

type Result={custom:PlateFields|null;buttons:PlateButton[]};
const endpoint="/api/connect-plate/customization";

export default function PlateCustomization() {
  const [data,setData]=useState<Result|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [draft,setDraft]=useState<{body:Record<string,unknown>;preview:string[]}|null>(null);
  const [generation,setGeneration]=useState(0);
  const [button,setButton]=useState("custom");

  async function load(body?:Record<string,unknown>) {
    setBusy(true);
    setError("");
    try {
      if(body){await ownerRequest(endpoint,{body,signInMessage:"Sign in to customize your Connect Plate."});setDraft(null);}
      setData(await ownerRequest<Result>(endpoint,{signInMessage:"Sign in to customize your Connect Plate."}));
      if(body)setGeneration(value=>value+1);
      if(body?.action==="remove")setButton("custom");
    } catch(err) {setError(err instanceof Error?err.message:"Unable to load customization.");}
    finally {setBusy(false);}
  }
  function showFields(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const fields=Object.fromEntries(Object.keys(platePublicFields).map(key=>[key,String(form.get(key)??"")]));
    const preview=Object.entries(platePublicFields).flatMap(([key,[label]])=>fields[key]?[label+": "+fields[key]]:[]);
    setDraft({body:{action:"fields",fields},preview});
  }
  function editButton(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const label=String(form.get("label")??"").trim();
    const url=String(form.get("url")??"");
    const visible=form.has("visible");
    const name=label || plateButtonLabels[button as keyof typeof plateButtonLabels] || "Custom button";
    setDraft({body:{action:"button",key:button,label,url,visible},preview:[name+(visible?" · Visible":" · Hidden"),...(url?[url]:[])]});
  }
  function move(index:number,offset:number) {
    if(!data)return;
    const order=[...data.buttons];
    [order[index],order[index+offset]]=[order[index+offset],order[index]];
    setDraft({body:{action:"order",keys:order.map(row=>row.button_key)},preview:order.map(row=>row.label||plateButtonLabels[row.button_key as keyof typeof plateButtonLabels]||"Custom button")});
  }
  const selection=data?.buttons.find(row=>row.button_key===button);
  return <section className="portal-panel mt-6 space-y-4 p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Connect Plate customization</h2>
      <button type="button" className="portal-button" disabled={busy} onClick={()=>void load()}>{data?"Reload customization":"Manage customization"}</button></div>
    {error&&<p role="alert" className="text-rose-200">{error}</p>}
    {data&&<>
      <form className="grid gap-3 sm:grid-cols-2" key={generation} onSubmit={showFields}>
        {Object.entries(platePublicFields).map(([key,[label,limit]])=><label key={key}>{label}<input name={key} className="portal-field"
          maxLength={limit} placeholder={key==="accent_color"?"#193C79":undefined} defaultValue={data.custom?.[key as keyof PlateFields]??""}/></label>)}
        <button className="portal-button sm:col-span-2" disabled={busy}>Preview public details</button>
      </form>
      <div className="space-y-3 border-t border-slate-700 pt-4"><h3 className="font-semibold">Buttons and ordering</h3>
        <p className="portal-muted text-sm">Configured buttons appear first. Other business links keep their existing order.</p>
        <ol className="space-y-2">{data.buttons.map((row,index)=><li key={row.button_key} className="flex flex-wrap items-center gap-2">
          <span className="min-w-32">{row.label||plateButtonLabels[row.button_key as keyof typeof plateButtonLabels]||"Custom button"}{!row.visible?" · Hidden":""}</span>
          <button type="button" className="portal-button" disabled={busy||index===0} onClick={()=>move(index,-1)}>Move up</button>
          <button type="button" className="portal-button" disabled={busy||index+1===data.buttons.length} onClick={()=>move(index,1)}>Move down</button>
        </li>)}</ol>
        <form className="grid gap-2" onSubmit={editButton} key={button+"-"+generation}>
          <label>Button to edit<select aria-label="Button to edit" className="portal-field" value={button} onChange={event=>setButton(event.target.value)}>
            <option value="custom">New custom link</option>
            {Object.entries(plateButtonLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            {data.buttons.filter(row=>row.button_type==="custom").map(row=><option key={row.button_key} value={row.button_key}>{row.label||"Custom link"}</option>)}
          </select></label>
          <label>Button label<input name="label" className="portal-field" maxLength={80} defaultValue={selection?.label??""}/></label>
          {button.startsWith("custom")&&<label>Custom HTTPS link<input name="url" type="url" className="portal-field" required maxLength={1000} defaultValue={selection?.target_url??""}/></label>}
          <label><input type="checkbox" name="visible" defaultChecked={selection?.visible??true}/> Show on public page</label>
          <div className="flex flex-wrap gap-2">
            <button className="portal-button" disabled={busy}>Preview button</button>
            {button.startsWith("custom:")&&<button type="button" className="portal-button" onClick={()=>setDraft({body:{action:"remove",key:button},preview:[`Remove ${selection?.label||"custom button"}`]})}>Preview removal</button>}
          </div>
        </form>
      </div>
    </>}
    {draft&&<section className="space-y-3 rounded-xl border border-blue-500/40 p-4" aria-label="Pending public changes">
      <h3 className="font-semibold">Preview before publishing</h3>
      {draft.preview.length?<ol className="space-y-1 break-all">{draft.preview.map((item,index)=><li key={index}>{item}</li>)}</ol>:<p>Clear extended business details.</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className="portal-button portal-button-primary" disabled={busy} onClick={()=>void load(draft.body)}>Publish customization</button>
        <button type="button" className="portal-button" disabled={busy} onClick={()=>setDraft(null)}>Cancel preview</button></div>
    </section>}
  </section>;
}
