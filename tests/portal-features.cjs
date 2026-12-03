const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");

function load(path, overrides = {}) {
  const target = new Module(path, module);
  const original = target.require.bind(target);
  target.require = name => overrides[name] ?? original(name);
  const {outputText} = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  });
  target._compile(outputText,path);
  return target.exports;
}

const ad = "11111111-1111-4111-8111-111111111111";
const merchant = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
const owner = "44444444-4444-4444-8444-444444444444";
const files = load("lib/documents/files.ts");
const workflow = load("lib/ad-workflow.ts");
const featureResponse = load("lib/feature-response.ts");
const plate = load("lib/connect-plate-customization.ts", {"./connect-plate":load("lib/connect-plate.ts")});

function request(query, user, body) {
  return new Request("https://portal.example/api/test"+query,{
    method:body?"POST":"GET",headers:{authorization:user??""},body:body?JSON.stringify(body):undefined,
  });
}

function harness() {
  const calls=[];
  const validProof = merchant + "/" + ad + "/55555555-5555-4555-8555-555555555555-proof.png";
  const data = {
    ad_requests:[{id:ad,user_id:merchant,preview_url:null}],
    ad_status_events:[{ad_request_id:ad,event_order:3,status:"In Design",actor_role:null,occurred_at:"2026-12-01T00:00:00Z"}],
    ad_communications:[],
    ad_legacy_snapshots:[],
    ad_proof_versions:[
      {ad_request_id:ad,id:"published",storage_path:validProof,published_at:"2026-12-01T00:00:00Z"},
      {ad_request_id:ad,id:"not-published",storage_path:validProof,published_at:null},
      {ad_request_id:ad,id:"other-path",storage_path:validProof.replace(merchant,other),published_at:"2026-12-01T00:00:00Z"},
    ],
    ad_schedule_metadata:[],
    administrator_ad_current_notes:[{ad_request_id:ad,id:ad,body:"Owner-only detail"}],
    merchant_documents:[{id:ad,merchants:{user_id:merchant}}],
    merchant_document_lifecycle:[{document_id:ad,archived_at:"2026-12-01T00:00:00Z"}],
    merchant_document_events:[{document_id:ad,event_order:1,kind:"archived",after_state:{agreement_status:"active",changed_by:owner}}],
    connect_plate_setups:[{id:ad,user_id:merchant}],
  };
  let failure;
  const db={
    from(table){
      calls.push(table);
      let rows=data[table]??[];
      return {
        select(){return this;},
        eq(field,value){
          rows=rows.filter(row=>field.split(".").reduce((entry,key)=>entry?.[key],row)===value);
          return this;
        },
        order(){return this;},
        limit(){return this;},
        async maybeSingle(){return {data:rows[0]??null,error:null};},
        then(resolve){resolve({data:rows,error:null});},
      };
    },
    async rpc(name,params){calls.push({name,params});return {error:failure};},
    storage:{from:()=>({async createSignedUrl(path){calls.push(path);return {data:{signedUrl:"https://storage.example/short-lived"}};}})},
  };
  const access={
    database:()=>db,
    async adminFor(req){return req.headers.get("authorization")===owner?{id:owner}:null;},
    async userFor(req){const id=req.headers.get("authorization");return id?{id}:null;},
  };
  const overrides={
    "@/lib/billing/server":access,"@/lib/documents/files":files,"@/lib/ad-workflow":workflow,
    "@/lib/feature-response":featureResponse,"@/lib/agreement-states":load("lib/agreement-states.ts"),
    "@/lib/lead-stages":load("lib/lead-stages.ts"),"@/lib/connect-plate-customization":plate,
  };
  return {calls,validProof,fail(code){failure={code};},route:path=>load(path,overrides)};
}

test("ad history stops at the ownership check and signs only published proofs under the ad's folder",async()=>{
  const h=harness();
  const api=h.route("app/api/ad-history/route.ts");
  assert.equal((await api.GET(request("?id="+ad,other))).status,404);
  assert.deepEqual(h.calls,["ad_requests"]);
  const merchantHistory=await api.GET(request("?id="+ad,merchant));
  const body=await merchantHistory.json();
  assert.equal(merchantHistory.status,200);
  assert.equal(body.events[0].actor,null);
  assert.deepEqual(body.versions.map(row=>row.id),["published"]);
  assert.equal(body.notes,undefined);
  assert(!h.calls.includes("administrator_ad_current_notes"));
  assert(h.calls.includes(h.validProof));
  const privateHistory=await api.GET(request("?view=owner&id="+ad,owner));
  assert.equal((await privateHistory.json()).notes[0].body,"Owner-only detail");
});

test("document history keeps archived access scoped and excludes captured actor IDs",async()=>{
  const h=harness();
  const api=h.route("app/api/document-lifecycle/route.ts");
  assert.equal((await api.GET(request("?id="+ad,other))).status,404);
  assert.deepEqual(h.calls,["merchant_documents"]);
  const body=await (await api.GET(request("?id="+ad,merchant))).json();
  assert(body.lifecycle.archived_at);
  assert.equal(body.history[0].state,"active");
  assert(!JSON.stringify(body).includes(owner));
  assert.equal((await api.POST(request("",merchant,{}))).status,403);
});

test("lead changes derive their owner from authentication and report a stale revision",async()=>{
  const h=harness();
  const api=h.route("app/api/admin/leads/route.ts");
  const body={id:ad,actor:other,revision:6,status:"converted",archived:false,merchant};
  assert.equal((await api.POST(request("",merchant,body))).status,403);
  assert.deepEqual(h.calls,[]);
  h.fail("40001");
  assert.equal((await api.POST(request("",owner,body))).status,409);
  assert.equal(h.calls[0].params.p_actor,owner);
  assert.equal(h.calls[0].params.p_expected_revision,6);
});

test("Connect Plate requests ignore supplied owner and plate IDs; reject unsafe custom links",async()=>{
  const h=harness();
  const api=h.route("app/api/connect-plate/customization/route.ts");
  assert.equal((await api.POST(request("",other,{action:"order",plateId:ad,keys:[]}))).status,404);
  assert.equal((await api.POST(request("",merchant,{action:"button",key:"custom",label:"Menu",visible:true,url:"https://name@example.invalid"}))).status,400);
  assert.equal((await api.POST(request("",merchant,{action:"order",plateId:other,actor:owner,keys:[]}))).status,200);
  assert.deepEqual(h.calls.at(-1).params,{p_actor:merchant,p_plate_id:ad,p_keys:[]});
});

test("in-portal notifications use trusted recipients, stable keys and safe retries",async()=>{
  const {notifyProof,notifyReview}=load("lib/ad-notifications.ts",{"server-only":{}});
  const deliveries=[];
  let deny=false;
  const db={from(table) {
    if(table==="portal_admin_users")return {async select(){return {data:[{user_id:owner}],error:null};}};
    assert.equal(table,"portal_notification_records");
    return {async upsert(value,options){deliveries.push({value,options});return {error:deny?{code:"08006"}:null};}};
  }};
  const path=merchant+"/"+ad+"/simulated-proof.png";
  assert.equal(await notifyProof(db,{id:ad,user_id:merchant},path),true);
  assert.equal(await notifyProof(db,{id:ad,user_id:merchant},path),true);
  assert.deepEqual(deliveries[0],deliveries[1]);
  assert.equal(deliveries[0].value.recipient_user_id,merchant);
  assert.equal(deliveries[0].options.ignoreDuplicates,true);
  assert.equal(await notifyReview(db,ad,path,false),true);
  assert.equal(deliveries[2].value[0].recipient_user_id,owner);
  assert.equal(deliveries[2].value[0].kind,"ad_revision_requested");
  deny=true;
  assert.equal(await notifyReview(db,ad,path,false),false);
});
