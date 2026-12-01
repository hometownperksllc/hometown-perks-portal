const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

function load(path, imports = {}) {
  const current = new Module(path, module);
  current.paths = module.paths;
  const requireOriginal = current.require.bind(current);
  current.require = name => imports[name] ?? requireOriginal(name);
  current._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, path);
  return current.exports;
}

function ownerRoute(server) {
  return load('app/api/admin/overview/route.ts', {
    '@/lib/ad-workflow': load('lib/ad-workflow.ts'),
    '@/lib/billing/server': server,
    '@/lib/billing/recurring': { recurringEnabled: () => false },
  });
}

const request = new Request('https://portal.example/api/admin/overview');

function fakeDatabase({ rows = {}, counts = {}, brokenCount } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const query = {
        select(columns, options) { this.columns = columns; this.options = options; return this; },
        order() { return this; },
        eq() { return this; },
        async range(start, end) {
          calls.push({ table, columns: this.columns, start, end });
          return { data: (rows[table] ?? []).slice(start, end + 1), error: null };
        },
        async single() {
          return { data: { enabled: true, terms_version: '', terms_text: '', launch_deadline: '', confirmed_locations: [] }, error: null };
        },
        then(resolve) {
          calls.push({ table, columns: this.columns, options: this.options });
          resolve(table === brokenCount ? { count: null, error: { code: 'unavailable' } } : { count: counts[table] ?? 0, error: null });
        },
      };
      return query;
    },
  };
}

test('owner overview counts every request across pages and normalizes saved merchant decisions', async () => {
  const ads = Array.from({ length: 200 }, (_, id) => ({
    id, status: 'Request Submitted', merchant_approval_status: null, preview_url: null,
  }));
  ads.push(
    { id: 'changes', status: 'Ready for Review', merchant_approval_status: 'Changes Requested', preview_url: 'private/path' },
    { id: 'scheduled', user_id: 'merchant', promotion_title: 'Summer campaign', status: 'Scheduled', merchant_approval_status: 'Approved', preview_url: 'private/path' },
  );
  const database = fakeDatabase({ rows: { ad_requests: ads }, counts: { connect_plate_scans: 1201, connect_plate_link_clicks: 23, merchant_documents: 5 } });
  const { GET } = ownerRoute({ adminFor: async () => ({ id: 'owner' }), database: () => database, launchReady: config => config.enabled && Boolean(config.terms_text) });
  const result = await GET(request);
  const body = await result.json();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(body.enrollmentOpen, false);
  assert.equal(body.adCounts['Request Submitted'], 200);
  assert.equal(body.adCounts['Changes Requested'], 1);
  assert.equal(body.adCounts['Ready for Review'], 0);
  assert.equal(body.adCounts.Scheduled, 1);
  assert.deepEqual(body.eligibleAds, [{ id: 'scheduled', user_id: 'merchant', promotion_title: 'Summer campaign' }]);
  assert.deepEqual(body.stats, { adRequests: 202, pageViews: 1201, linkClicks: 23, documents: 5 });
  assert.deepEqual(database.calls.filter(call => call.table === 'ad_requests').map(({ start, end }) => [start, end]), [[0, 199], [200, 399]]);
  assert.equal(database.calls.find(call => call.table === 'connect_plate_scans').options.count, 'exact');
});

test('owner overview reports failed analytics queries without substituting an activity count', async () => {
  const database = fakeDatabase({ brokenCount: 'connect_plate_scans' });
  const { GET } = ownerRoute({ adminFor: async () => ({ id: 'owner' }), database: () => database, launchReady: () => false });
  const result = await GET(request);
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: 'Unable to load merchant management.' });
});

test('owner overview shows enrollment closed when the offer is approved but Square checkout setup is incomplete', async () => {
  const database = fakeDatabase();
  let configured = false;
  const { GET } = ownerRoute({
    adminFor: async () => ({ id: 'owner' }),
    database: () => database,
    launchReady: () => true,
    squareCheckoutConfiguration() {
      if (!configured) throw new Error('Checkout setup is incomplete');
    },
  });
  assert.equal((await (await GET(request)).json()).enrollmentOpen, false);
  configured = true;
  assert.equal((await (await GET(request)).json()).enrollmentOpen, true);
});

test('initial payment totals net recorded refunds and separate Sandbox from production', async () => {
  const database = fakeDatabase({ rows: {
    paid_enrollments: [{ id: 'a', square_environment: 'sandbox' }, { id: 'b', square_environment: 'production' }],
    merchant_payments: [
      { enrollment_id: 'a', amount_cents: 14900, refunded_cents: 400 },
      { enrollment_id: 'b', amount_cents: 14900, refunded_cents: 14900 },
    ],
  } });
  const { GET } = ownerRoute({ adminFor: async () => ({ id: 'owner' }), database: () => database, launchReady: () => false });
  const response = await GET(request);
  assert.equal(response.status, 200);
  const { initialPayments } = await response.json();
  assert.deepEqual(initialPayments, { sandbox: { count: 1, netCents: 14500 }, production: { count: 1, netCents: 0 } });
});
