const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const Module=require('node:module');
const ts=require('typescript');
function load(path,overrides={}){const m=new Module(path,module);m.paths=module.paths;const original=m.require.bind(m);m.require=(name)=>overrides[name]??original(name);m._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);return m.exports;}
const {verifySignature}=load('lib/billing/signature.ts');
const publicConfig = load('lib/supabase-config.ts');
const accountInput = load('lib/account-input.ts');
const recurring = load('lib/billing/recurring.ts');
const server = load('lib/billing/server.ts', { 'server-only': {}, '../supabase-config': publicConfig, './recurring': recurring });
const {launchReady} = server;
const body='{"type":"payment.updated","data":{"id":"example"}}', key='test-key',url='https://portal.example/api/square/webhook';
const signature=crypto.createHmac('sha256',key).update(url+body).digest('base64');
test('webhook rejects changed body, URL, key, missing signature and malformed lengths',()=>{assert.equal(verifySignature(body,signature,key,url),true);assert.equal(verifySignature(body+' ',signature,key,url),false);assert.equal(verifySignature(body,signature,key,url+'/'),false);assert.equal(verifySignature(body,signature,key+'x',url),false);assert.equal(verifySignature(body,null,key,url),false);assert.equal(verifySignature(body,'x',key,url),false);});
test('launch requires both switches and complete future-dated terms with confirmed hosts',()=>{const offer={enabled:true,terms_version:'v1',terms_text:'Approved terms',launch_deadline:'2099-01-01',confirmed_locations:['Contracted host']};const previous=process.env.PAID_ENROLLMENT_ENABLED;try{delete process.env.PAID_ENROLLMENT_ENABLED;assert.equal(launchReady(offer),false);process.env.PAID_ENROLLMENT_ENABLED='true';assert.equal(launchReady(offer),true);assert.equal(launchReady({...offer,enabled:false}),false);assert.equal(launchReady({...offer,confirmed_locations:[]}),false);assert.equal(launchReady({...offer,terms_text:''}),false);assert.equal(launchReady({...offer,launch_deadline:'2000-01-01'}),false);}finally{if(previous===undefined)delete process.env.PAID_ENROLLMENT_ENABLED;else process.env.PAID_ENROLLMENT_ENABLED=previous;}});

test('enrollment remains open through the New York deadline with complete approved terms', t => {
  const previous = process.env.PAID_ENROLLMENT_ENABLED;
  process.env.PAID_ENROLLMENT_ENABLED = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.PAID_ENROLLMENT_ENABLED;
    else process.env.PAID_ENROLLMENT_ENABLED = previous;
  });
  const offer = {
    enabled: true, terms_version: 'v1', terms_text: 'Approved terms',
    launch_deadline: '2027-01-01', confirmed_locations: ['Contracted host'],
  };
  const beforeMidnight = new Date('2027-01-02T04:59:59Z');
  assert.equal(launchReady(offer, beforeMidnight), true);
  assert.equal(launchReady(offer, new Date('2027-01-02T05:00:00Z')), false);
  assert.equal(launchReady({ ...offer, terms_text: '   ' }, beforeMidnight), false);
  assert.equal(launchReady({ ...offer, confirmed_locations: [null] }, beforeMidnight), false);
});

test('checkout requires a usable webhook callback before considering the integration configured', t => {
  const values = {
    SQUARE_ENVIRONMENT: 'sandbox',
    SQUARE_LOCATION_ID: 'fixture-location',
    SQUARE_ACCESS_TOKEN: 'fixture-token',
    SQUARE_WEBHOOK_SIGNATURE_KEY: 'fixture-signature',
    SQUARE_WEBHOOK_NOTIFICATION_URL: 'https://portal.example.test/api/square/webhook',
    PORTAL_ORIGIN: 'https://portal.example.test',
  };
  const previous = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  assert.deepEqual(server.squareCheckoutConfiguration(), {
    environment: 'sandbox', locationId: 'fixture-location',
    redirectUrl: 'https://portal.example.test/enroll?checkout=returned',
  });
  delete process.env.SQUARE_WEBHOOK_NOTIFICATION_URL;
  assert.throws(server.squareCheckoutConfiguration, /not configured/);
  process.env.SQUARE_WEBHOOK_NOTIFICATION_URL = 'http://portal.example.test/api/square/webhook';
  assert.throws(server.squareCheckoutConfiguration, /callback is not configured/);
});

test('webhook failure logs only stage and status, and keeps payment lookup failures retryable',async()=>{
 const previousKey=process.env.SQUARE_WEBHOOK_SIGNATURE_KEY,previousUrl=process.env.SQUARE_WEBHOOK_NOTIFICATION_URL;
 const originalError=console.error,logs=[];
 process.env.SQUARE_WEBHOOK_SIGNATURE_KEY=key;process.env.SQUARE_WEBHOOK_NOTIFICATION_URL=url;
 console.error=(...args)=>logs.push(args);
 let lookups=0;
 try {
  const {POST}=load('app/api/square/webhook/route.ts',{'@/lib/billing/signature':{verifySignature},'@/lib/billing/synchronize':{},'@/lib/billing/refund-state':{},'@/lib/billing/server':{square(){return {payments:{async get(){lookups++;throw Object.assign(new Error('PRIVATE SDK BODY AND TOKEN'),{statusCode:404,body:{secret:'DO NOT LOG'}});}}};}}});
  const payload=JSON.stringify({type:'payment.created',data:{object:{payment:{id:'fake-payment'}}}});
  const signed=crypto.createHmac('sha256',key).update(url+payload).digest('base64');
  const response=await POST(new Request(url,{method:'POST',body:payload,headers:{'x-square-hmacsha256-signature':signed}}));
  assert.equal(response.status,500);assert.equal(lookups,1);
  assert.deepEqual(logs,[['[square_webhook] synchronization_failed',{stage:'square_payment_lookup',statusCode:404,code:null}]]);
  const rejected=await POST(new Request(url,{method:'POST',body:payload}));
  assert.equal(rejected.status,403);assert.equal(lookups,1);
 }finally{
  console.error=originalError;
  for(const [name,value] of [['SQUARE_WEBHOOK_SIGNATURE_KEY',previousKey],['SQUARE_WEBHOOK_NOTIFICATION_URL',previousUrl]]){if(value===undefined)delete process.env[name];else process.env[name]=value;}
 }
});
test('disabled signup and checkout reject requests before touching credentials or external services',async()=>{const previous=process.env.PAID_ENROLLMENT_ENABLED;delete process.env.PAID_ENROLLMENT_ENABLED;try{for(const path of ['app/api/signup/route.ts','app/api/enrollment/checkout/route.ts']){const {POST}=load(path,{'@/lib/billing/server':server,'@/lib/supabase-config':publicConfig,'@/lib/account-input':accountInput});const response=await POST(new Request('https://portal.example/api',{method:'POST',body:'{}'}));assert.equal(response.status,403);}}finally{if(previous!==undefined)process.env.PAID_ENROLLMENT_ENABLED=previous;}});

test('modern Supabase keys reach the expected SDK headers and the user token stays separate', async (t) => {
  const values = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://supabase.example.test',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'legacy-public-fixture',
    SUPABASE_SECRET_KEY: 'sb_secret_fixture',
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-server-fixture',
  };
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const headers = new Headers(options.headers);
    const path = new URL(url).pathname;
    seen.push({ path, key: headers.get('apikey'), authorization: headers.get('authorization') });
    return Response.json(path === '/auth/v1/user' ? {
      id: 'fixture-user',
      email_confirmed_at: '2026-01-01T00:00:00Z',
    } : []);
  });

  const { createClient } = require('@supabase/supabase-js');
  const { url, key } = publicConfig.publicSupabaseConfig();
  await createClient(url, key, { auth: { persistSession: false } }).from('ad_requests').select('id');
  await server.database().from('merchants').select('id');
  const user = await server.userFor(new Request('https://portal.example.test', {
    headers: { Authorization: 'Bearer fixture-user-token' },
  }));

  assert.equal(user?.id, 'fixture-user');
  assert.deepEqual(seen, [
    { path: '/rest/v1/ad_requests', key: values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      authorization: 'Bearer sb_publishable_fixture' },
    { path: '/rest/v1/merchants', key: values.SUPABASE_SECRET_KEY,
      authorization: 'Bearer sb_secret_fixture' },
    { path: '/auth/v1/user', key: values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      authorization: 'Bearer fixture-user-token' },
  ]);

  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = values.SUPABASE_SECRET_KEY;
  assert.throws(() => publicConfig.publicSupabaseConfig(), /public configuration/);
  process.env.SUPABASE_SECRET_KEY = values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.throws(() => server.database(), /not configured/);
});
