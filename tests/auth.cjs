const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const test = require('node:test');
const ts = require('typescript');

function load(path, overrides = {}) {
  const loaded = new Module(path, module);
  loaded.paths = module.paths;
  const originalRequire = loaded.require.bind(loaded);
  loaded.require = (name) => overrides[name] ?? originalRequire(name);
  const source = fs.readFileSync(path, 'utf8');
  loaded._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, path);
  return loaded.exports;
}

const publicConfig = load('lib/supabase-config.ts');
const accountInput = load('lib/account-input.ts');
const url = 'https://supabase.example.test';
const confirmedUser = { id: 'fixture-user', email_confirmed_at: '2026-01-01T00:00:00Z' };
const recoveryFragment = '#type=recovery&access_token=fixture-access&refresh_token=fixture-refresh';
const signupUrl = 'https://portal.example.test/api/signup';

function restoreEnv(name, previous) {
  if (previous === undefined) delete process.env[name];
  else process.env[name] = previous;
}

test('recovery requires a complete recovery link before starting an isolated auth session', async () => {
  let clientCount = 0;
  const client = { auth: { async setSession(tokens) {
    assert.deepEqual(tokens, { access_token: 'fixture-access', refresh_token: 'fixture-refresh' });
    return { error: null, data: { session: { user: confirmedUser }, user: confirmedUser } };
  } } };
  const { openRecoverySession } = load('lib/password-recovery.ts', {
    './supabase-config': { publicSupabaseConfig: () => ({ url, key: 'sb_publishable_fixture' }) },
    '@supabase/supabase-js': { createClient(origin, key, options) {
      clientCount++;
      assert.equal(origin, url);
      assert.equal(key, 'sb_publishable_fixture');
      assert.deepEqual(options.auth, {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'hometown-password-recovery',
      });
      return client;
    } },
  });
  for (const fragment of ['', '#error_code=otp_expired', '#type=recovery&access_token=fixture-access', recoveryFragment.replace('recovery', 'signup')]) {
    assert.deepEqual(await openRecoverySession(fragment), { status: 'invalid' });
  }
  assert.equal(clientCount, 0);
  assert.deepEqual(await openRecoverySession(recoveryFragment), { status: 'ready', client });
  assert.equal(clientCount, 1);
});

test('a recovery auth error never opens the password form', async () => {
  let status = 401;
  const { openRecoverySession } = load('lib/password-recovery.ts', {
    './supabase-config': { publicSupabaseConfig: () => ({ url, key: 'sb_publishable_fixture' }) },
    '@supabase/supabase-js': { createClient: () => ({
      auth: { setSession: async () => ({ error: { status }, data: { session: null, user: null } }) },
    }) },
  });
  assert.deepEqual(await openRecoverySession(recoveryFragment), { status: 'invalid' });
  for (status of [0, 429, 503]) {
    assert.deepEqual(await openRecoverySession(recoveryFragment), { status: 'unavailable' });
  }
});

test('the public build accepts publishable and legacy anon keys and rejects privileged keys', async (t) => {
  const legacyKey = (role) => ['header', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'signature'].join('.');
  assert.equal(publicConfig.isPublicSupabaseKey('sb_publishable_fixture'), true);
  assert.equal(publicConfig.isPublicSupabaseKey(legacyKey('anon')), true);
  assert.equal(publicConfig.isPublicSupabaseKey('sb_secret_fixture'), false);
  assert.equal(publicConfig.isPublicSupabaseKey(legacyKey('service_role')), false);

  const publicName = 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY';
  const legacyName = 'NEXT_PUBLIC_SUPABASE_ANON_KEY';
  const publicPrevious = process.env[publicName];
  const legacyPrevious = process.env[legacyName];
  t.after(() => {
    restoreEnv(publicName, publicPrevious);
    restoreEnv(legacyName, legacyPrevious);
  });
  process.env[publicName] = 'sb_publishable_fixture';
  process.env[legacyName] = legacyKey('service_role');
  const loadNextConfig = () => load('next.config.ts', { './lib/supabase-config': publicConfig });
  assert.throws(loadNextConfig, /NEXT_PUBLIC_SUPABASE_ANON_KEY must contain/);
  process.env[legacyName] = legacyKey('anon');
  const { default: config } = loadNextConfig();
  assert.equal(config.poweredByHeader, false);
  assert.equal((await config.headers())[0].headers.find((header) => header.key === 'X-Content-Type-Options').value, 'nosniff');
});

test('server authorization requires a confirmed account and the account’s own admin membership', async () => {
  let authenticatedUser = { ...confirmedUser, is_anonymous: true };
  let authError = null;
  let membership = null;
  let membershipError = null;
  const lookups = [];
  const previous = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY };
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_fixture';
  try {
    const { userFor, adminFor } = load('lib/billing/server.ts', {
      'server-only': {},
      '../supabase-config': { ...publicConfig, publicSupabaseConfig: () => ({ url, key: 'sb_publishable_fixture' }) },
      './recurring': load('lib/billing/recurring.ts'),
      '@supabase/supabase-js': { createClient(_url, key) {
        if (key === 'sb_publishable_fixture') {
          return { auth: { async getUser(token) {
            lookups.push(['auth', token]);
            return { data: { user: authenticatedUser }, error: authError };
          } } };
        }
        assert.equal(key, 'sb_secret_fixture');
        return { from(table) {
          assert.equal(table, 'portal_admin_users');
          return {
            select() { return this; },
            eq(field, id) { lookups.push([field, id]); return this; },
            async maybeSingle() { return { data: membership, error: membershipError }; },
          };
        } };
      } },
    });

    const request = (authorization) => new Request(signupUrl, { headers: authorization ? { authorization } : {} });
    assert.equal(await userFor(request()), null);
    assert.equal(await userFor(request('Bearer one, Bearer two')), null);
    assert.deepEqual(lookups, []);
    assert.equal(await adminFor(request('Bearer fixture-token')), null);
    assert.deepEqual(lookups, [['auth', 'fixture-token']]);

    authenticatedUser = confirmedUser;
    assert.equal(await adminFor(request('bearer fixture-token')), null);
    membership = { user_id: confirmedUser.id };
    assert.equal(await adminFor(request('Bearer fixture-token')), confirmedUser);
    assert.deepEqual(lookups.slice(1), [
      ['auth', 'fixture-token'], ['user_id', confirmedUser.id],
      ['auth', 'fixture-token'], ['user_id', confirmedUser.id],
    ]);

    membershipError = new Error('test DB is unavailable');
    await assert.rejects(adminFor(request('Bearer fixture-token')), /Administrator access could not be checked/);
    authError = { status: 401 };
    assert.equal(await userFor(request('Bearer fixture-token')), null);
    for (const status of [0, 429, 503]) {
      authError = { status };
      await assert.rejects(userFor(request('Bearer fixture-token')), /Authentication service is unavailable/);
    }
  } finally {
    restoreEnv('NEXT_PUBLIC_SUPABASE_URL', previous.url);
    restoreEnv('SUPABASE_SECRET_KEY', previous.key);
  }
});

test('gated signup validates input and keeps the duplicate-account response generic', async (t) => {
  const previous = process.env.PAID_ENROLLMENT_ENABLED;
  process.env.PAID_ENROLLMENT_ENABLED = 'true';
  t.after(() => restoreEnv('PAID_ENROLLMENT_ENABLED', previous));

  let signupCalls = 0;
  let signupError = null;
  const { POST } = load('app/api/signup/route.ts', {
    '@/lib/account-input': accountInput,
    '@/lib/billing/server': {
      settings: async () => ({ enabled: true }),
      launchReady: (settings) => settings.enabled,
      billingOrigin: () => 'https://portal.example.test',
    },
    '@/lib/supabase-config': { publicSupabaseConfig: () => ({ url, key: 'sb_publishable_fixture' }) },
    '@supabase/supabase-js': { createClient: () => ({ auth: { async signUp(details) {
      signupCalls++;
      assert.equal(details.email, 'merchant@example.test');
      assert.equal(details.options.emailRedirectTo, 'https://portal.example.test/enroll');
      return { error: signupError };
    } } }) },
  });
  const post = (body, type = 'application/json') => POST(new Request(signupUrl, {
    method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

  assert.equal((await post('{')).status, 400);
  assert.equal((await post(null)).status, 400);
  assert.equal((await post({ email: 'not-an-email', password: 'a-secure-password' })).status, 400);
  assert.equal((await post({ email: 'merchant@example.test', password: 'too-short' })).status, 400);
  assert.equal((await post('{}', 'text/plain')).status, 415);
  assert.equal(signupCalls, 0);

  const form = { email: ' merchant@example.test ', password: 'a-secure-password' };
  const first = await post(form);
  assert.equal(first.status, 200);
  signupError = { code: 'user_already_exists', status: 422 };
  const second = await post(form);
  assert.equal(second.status, 200);
  assert.deepEqual(await first.json(), await second.json());
  assert.equal(signupCalls, 2);

  signupError = { status: 0 };
  assert.equal((await post(form)).status, 503);
});

test("local production-mode builds require the development database and refuse live billing", t => {
  const keys = ['PORTAL_ORIGIN', 'NEXT_PUBLIC_SUPABASE_URL', 'SQUARE_ENVIRONMENT', 'PAID_ENROLLMENT_ENABLED', 'RECURRING_BILLING_ENABLED'];
  const previous = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, index) => restoreEnv(key, previous[index])));
  process.env.PORTAL_ORIGIN = 'http://localhost:3000';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://another-project.supabase.co';
  const loadNextConfig = () => load('next.config.ts', { './lib/supabase-config': publicConfig });
  assert.throws(loadNextConfig, /requires the Hometown Perks development Supabase project/);
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://xmugwsvdzdjywpejoprh.supabase.co';
  process.env.PAID_ENROLLMENT_ENABLED = 'false';
  process.env.RECURRING_BILLING_ENABLED = 'false';
  process.env.SQUARE_ENVIRONMENT = 'production';
  assert.throws(loadNextConfig, /requires Square Sandbox/);
  process.env.SQUARE_ENVIRONMENT = 'sandbox';
  assert.doesNotThrow(loadNextConfig);
});
