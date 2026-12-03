import { database, userFor } from "@/lib/billing/server";
import { databaseFeatureError, featureError, privateHeaders } from "@/lib/feature-response";
import { plateButtonLabels, plateHttps, platePublicFields, type PlateFields } from "@/lib/connect-plate-customization";

async function ownPlate(request:Request) {
  const user=await userFor(request);
  if(!user)return null;
  const db=database();
  const {data,error}=await db.from("connect_plate_setups").select("id").eq("user_id",user.id).maybeSingle();
  if(error)throw error;
  return {user,db,plate:data};
}

export async function GET(request:Request) {
  try {
    const context=await ownPlate(request);
    if(!context)return featureError("Sign in to manage your Connect Plate.",401);
    if(!context.plate)return featureError("Connect Plate not found.",404);
    const {db,plate}=context;
    const [custom,buttons]=await Promise.all([
      db.from("connect_plate_customization").select(Object.keys(platePublicFields).join(",")).eq("plate_id",plate.id).maybeSingle(),
      db.from("connect_plate_buttons").select("button_key,button_type,label,target_url,position,visible").eq("plate_id",plate.id).order("position"),
    ]);
    if(custom.error||buttons.error)throw custom.error??buttons.error;
    return Response.json({custom:custom.data,buttons:buttons.data},{headers:privateHeaders});
  } catch{return featureError("Unable to load customization.",503);}
}

export async function POST(request:Request) {
  try {
    const context=await ownPlate(request);
    if(!context)return featureError("Sign in to manage your Connect Plate.",401);
    if(!context.plate)return featureError("Connect Plate not found.",404);
    const {db,plate,user}=context;
    const body=await request.json().catch(()=>null);
    let result;
    if(body?.action==="fields"&&body.fields&&typeof body.fields==="object") {
      const fields:PlateFields={};
      for(const key of Object.keys(platePublicFields) as (keyof PlateFields)[]){
        const raw=body.fields[key];
        if(typeof raw!=="string"||raw.length>platePublicFields[key][1])return featureError("Check the business details.",400);
        const value=raw.trim();
        let normalized= value || null;
        if(value&&key.endsWith("_url")){
          normalized=plateHttps(value);
          if(!normalized)return featureError("Use a complete HTTPS link.",400);
        }
        if(key==="accent_color"&&value&&!/^#[0-9a-f]{6}$/i.test(value))return featureError("Use a six-digit hex accent color.",400);
        if(key==="business_email"&&value&&!/^[a-z0-9._+\-]+@[a-z0-9.\-]+$/i.test(value))return featureError("Enter a valid business email.",400);
        fields[key]=normalized;
      }
      result=await db.from("connect_plate_customization").upsert({plate_id:plate.id,...fields});
    } else if(body?.action==="order"&&Array.isArray(body.keys)&&body.keys.length<=30&&body.keys.every((key:unknown)=>typeof key==="string"&&key.length<=43)){
      result=await db.rpc("reorder_portal_connect_plate_buttons",{p_actor:user.id,p_plate_id:plate.id,p_keys:body.keys});
    } else if(body?.action==="button"){
      const key=body.key==="custom"?`custom:${crypto.randomUUID()}`:body.key;
      const custom=typeof key==="string"&&/^custom:[a-f0-9-]{36}$/.test(key);
      if(typeof key!=="string"||(!custom&&!Object.hasOwn(plateButtonLabels,key))||typeof body.visible!=="boolean"||
        typeof body.label!=="string"||body.label.length>80)return featureError("Check the button settings.",400);
      const url=custom&&typeof body.url==="string"?plateHttps(body.url.trim()):null;
      if(custom&&(!url||!body.label.trim()))return featureError("Custom buttons need a name and a valid HTTPS link.",400);
      const current=await db.from("connect_plate_buttons").select("button_key,position").eq("plate_id",plate.id);
      if(current.error)throw current.error;
      const existing=current.data.find(row=>row.button_key===key);
      const position=existing?.position ?? Array.from({length:30},(_,index)=>index+1).find(slot=>!current.data.some(row=>row.position===slot));
      if(!position)return featureError("This Connect Plate already has 30 configured buttons.",400);
      const fields={label:body.label.trim()||null,target_url:url,visible:body.visible};
      result=existing
        ? await db.from("connect_plate_buttons").update(fields).eq("plate_id",plate.id).eq("button_key",key)
        : await db.from("connect_plate_buttons").insert({plate_id:plate.id,button_key:key,position,...fields});
    } else if(body?.action==="remove"&&typeof body.key==="string"&&/^custom:[a-f0-9-]{36}$/.test(body.key)) {
      result=await db.from("connect_plate_buttons").delete().eq("plate_id",plate.id).eq("button_key",body.key);
    } else{return featureError("Invalid customization.",400);}
    if(result.error?.code==="23505")return featureError("Button positions changed. Reload and try again.",409);
    if(result.error)return databaseFeatureError(result.error,"Unable to save Connect Plate customization.");
    return Response.json({success:true},{headers:privateHeaders});
  } catch{return featureError("Unable to save Connect Plate customization.",503);}
}
