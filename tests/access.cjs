const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),Module=require('node:module'),ts=require('typescript');
function load(path, overrides = {}) {
 const m = new Module(path, module);
 m.paths = module.paths;
 const req = m.require.bind(m);
 m.require = name => overrides[name] ?? (name.startsWith('@/lib/') ? load(`${name.slice(2)}.ts`, overrides) : req(name));
 m._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
 }).outputText, path);
 return m.exports;
}
test('public diagnostic and arbitrary email endpoints cannot call external services',async()=>{
 assert.equal((await load('app/api/test-square/route.ts').GET()).status,404);
 assert.equal((await load('app/api/send-email/route.ts').POST()).status,410);
});
test('Connect Plate writes reject signed-out requests before reading a body or database',async()=>{
 const {POST}=load('app/api/update-connect-plate/route.ts',{'@/lib/billing/server':{userFor:async()=>null,database(){throw Error('must not reach db');}}});
 assert.equal((await POST(new Request('https://portal.example/api',{method:'POST',body:'invalid json'}))).status,401);
});
test('owner management rejects merchants before reading private records',async()=>{
 for(const path of ['app/api/admin/overview/route.ts','app/api/admin/ad-requests/route.ts']){
  const route=load(path,{'@/lib/billing/recurring':{},'@/lib/ad-storage':{},'@/lib/ad-notifications':{},'@/lib/ad-workflow':{},'@/lib/documents/files':{},'@/lib/billing/server':{adminFor:async()=>null,database(){throw Error('must not reach db');}}});
  assert.equal((await (route.GET??route.POST)(new Request('https://portal.example/api'))).status,403);
 }
});
test('Connect Plate changes constrain both record ID and authenticated owner and reject javascript links',async()=>{
 const filters=[];let updates=0;
 const builder={update(){updates++;return this;},eq(k,v){filters.push([k,v]);return this;},select(){return this;},async maybeSingle(){return {data:null,error:null};}};
 const {POST}=load('app/api/update-connect-plate/route.ts',{'@/lib/billing/server':{userFor:async()=>({id:'owner-id'}),database:()=>({from:()=>builder})}});
 const body={id:'11111111-1111-1111-1111-111111111111',website:'',facebook:'',instagram:'',google_review_link:'',phone:'',featured_message:''};
 const request=b=>new Request('https://portal.example/api',{method:'POST',body:JSON.stringify(b)});
 assert.equal((await POST(request({...body,website:'javascript:alert(1)'}))).status,400);assert.equal(updates,0);
 assert.equal((await POST(request(body))).status,404);assert.deepEqual(filters,[['id',body.id],['user_id','owner-id']]);
});

test('attributed advertisement routes use the authenticated actor and a single write RPC', async (t) => {
 const adId = '11111111-1111-4111-8111-111111111111';
 const merchantId = '22222222-2222-4222-8222-222222222222';
 const ownerId = '33333333-3333-4333-8333-333333333333';
 const path = `${merchantId}/${adId}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-proof.png`;
 const replacement = `${merchantId}/${adId}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb-proof.png`;
 const ad = { id: adId, user_id: merchantId, status: 'Ready for Review', preview_url: path, merchant_approval_status: null, approved_at: null, admin_notes: null };
 const request = (method, body) => new Request('https://portal.example/api', { method, body: JSON.stringify(body) });
 const oldFlag = process.env.PORTAL_AD_ATTRIBUTION;
 process.env.PORTAL_AD_ATTRIBUTION = 'true';
 t.after(() => {
  if (oldFlag === undefined) delete process.env.PORTAL_AD_ATTRIBUTION;
  else process.env.PORTAL_AD_ATTRIBUTION = oldFlag;
 });

 const actions = [
  ['merchant', 'POST', { id: adId, title: 'Sample ad', notes: 'Example instructions', files: [] }, 'submit', merchantId],
  ['admin', 'POST', { id: adId, admin_notes: 'Update for the merchant' }, 'owner_update', ownerId],
  ['admin', 'POST', { id: adId, preview_url: replacement }, 'owner_update', ownerId],
  ['merchant', 'PATCH', { id: adId, decision: 'Changes Requested', feedback: 'Larger heading', preview_path: path }, 'review', merchantId],
 ];
 for (const [route, method, body, action, actor] of actions) {
  const calls = [];
  const db = {
   from(table) {
    return {
     select() { return this; },
     eq() { return this; },
     async maybeSingle() {
      return { data: table === 'merchants' ? { business_name: 'Sample shop' } : action === 'submit' ? null : ad, error: null };
     },
    };
   },
   rpc(name, args) {
    calls.push({ name, args });
    const result = async () => ({ data: ad, error: null });
    return { maybeSingle: result, single: result };
   },
  };
  const handlers = load(`app/api/${route}/ad-requests/route.ts`, {
   '@/lib/billing/server': { userFor: async () => ({ id: merchantId }), adminFor: async () => ({ id: ownerId }), database: () => db },
   '@/lib/ad-storage': { isStoredAdFile: async () => true },
   '@/lib/ad-notifications': {},
  });
  const response = await handlers[method](request(method, { ...body, actor_id: 'ignored-client-value' }));
  assert.equal(response.status, action === 'submit' ? 201 : 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'write_attributed_ad_request');
  const { p_actor, p_ad_id, p_action, p_expected, p_values } = calls[0].args;
  assert.deepEqual([p_actor, p_ad_id, p_action], [actor, adId, action]);
  if (action !== 'submit') assert.equal(p_expected.preview_url, path);
  if (body.preview_url) assert.equal(p_values.preview_url, replacement);
 }
});
