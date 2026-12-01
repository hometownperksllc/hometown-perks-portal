const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

function load(path, mocks) {
  const current = new Module(path, module);
  current.paths = module.paths;
  const original = current.require.bind(current);
  current.require = name => mocks[name] ?? original(name);
  current._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, path);
  return current.exports;
}

function sandboxRoute({ owner, database, configured, readStatus }) {
  return load('app/api/admin/sandbox-test/route.ts', {
    '@/lib/billing/server': { adminFor: async () => owner, database },
    '@/lib/billing/sandbox': {
      sandboxConfiguration: () => configured ? { token: 'fixture-token', locationId: 'fixture-location' } : null,
      sandboxClient: () => {
        assert.equal(configured, true);
        return { fixture: true };
      },
    },
    '@/lib/billing/recurring': {},
    '@/lib/billing/cancellation': {},
    '@/lib/billing/sandbox-status': { readSandboxStatus: readStatus },
    '@/lib/documents/files': { validId: id => typeof id === 'string' && id.length === 36 },
  });
}

const endpoint = 'https://portal.example/api/admin/sandbox-test';

test('sandbox retries are available to the creator only and completed runs are read-only', async () => {
  const data = [
    { id: 'own-incomplete', owner_user_id: 'fixture-owner', stage: 'created' },
    { id: 'other-incomplete', owner_user_id: 'other-owner', stage: 'created' },
    { id: 'own-completed', owner_user_id: 'fixture-owner', stage: 'completed', square_payment_id: 'fixture-payment-id' },
  ];
  const db = { from: () => ({ select() { return this; }, order() { return this; }, limit: async () => ({ data, error: null }) }) };
  const checks = [];
  const { GET } = sandboxRoute({
    owner: { id: 'fixture-owner' }, database: () => db, configured: true,
    readStatus: async (client, ids, location) => {
      checks.push({ client, ids, location });
      return { payment_status: 'COMPLETED', provider_checked_at: '2026-11-30T18:00:00Z' };
    },
  });
  const result = await GET(new Request(endpoint));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  const response = await result.json();
  assert.deepEqual(response.runs.map(run => run.can_retry), [true, false, false]);
  assert.equal(response.runs[0].provider_checked_at, undefined);
  assert.equal(response.runs[2].payment_status, 'COMPLETED');
  assert.ok(!JSON.stringify(response).includes('fixture-owner'));
  assert.ok(!JSON.stringify(response).includes('fixture-payment-id'));
  assert.deepEqual(checks, [{ client: { fixture: true }, ids: { paymentId: 'fixture-payment-id', subscriptionId: undefined }, location: 'fixture-location' }]);
});

test('sandbox POST exits before the database when dedicated credentials are absent', async () => {
  const { POST } = sandboxRoute({
    owner: { id: 'fixture-owner' },
    database: () => { throw new Error('Database must stay untouched'); },
    configured: false,
  });
  const request = new Request(endpoint, {
    method: 'POST', body: JSON.stringify({ runId: '11111111-1111-4111-8111-111111111111' }),
  });
  const result = await POST(request);
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: 'Square sandbox credentials have not been connected yet.' });
});
