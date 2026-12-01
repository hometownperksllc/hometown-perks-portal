const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

function load(path, mocks = {}) {
  const loaded = new Module(path, module);
  loaded.paths = module.paths;
  const fallback = loaded.require.bind(loaded);
  loaded.require = name => mocks[name] ?? fallback(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, path);
  return loaded.exports;
}

const user = { id: 'merchant-account', email: 'merchant@example.test' };
const config = {
  amount_cents: 14900,
  terms_version: 'approved-v1',
  terms_text: 'Synthetic launch terms',
  launch_deadline: '2099-04-01',
  confirmed_locations: ['Synthetic host'],
};
const reservation = { ...config, id: 'reservation-id', square_environment: 'sandbox', status: 'awaiting_payment' };
const checkoutBody = {
  businessName: 'Test Merchant',
  contactName: 'Test Contact',
  phone: '555-0100',
  acceptTerms: true,
  termsVersion: config.terms_version,
};

function post(path, body = {}) {
  return new Request('https://portal.example.test' + path, { method: 'POST', body: JSON.stringify(body) });
}

function mockDatabase(resolve) {
  return {
    from(table) {
      const query = { table, filters: {} };
      return {
        eq(key, value) { query.filters[key] = value; return this; },
        is(key, value) { query.filters[key] = value; return this; },
        order() { return this; },
        limit() { return this; },
        select(columns) { query.columns = columns; return this; },
        upsert(values, options) { query.operation = 'upsert'; query.values = values; query.options = options; return this; },
        update(values) { query.operation = 'update'; query.values = values; return this; },
        single: () => Promise.resolve(resolve(query)),
        maybeSingle: () => Promise.resolve(resolve(query)),
        then: callback => Promise.resolve(resolve(query)).then(callback),
      };
    },
  };
}

function enableEnrollment(t) {
  const before = process.env.PAID_ENROLLMENT_ENABLED;
  process.env.PAID_ENROLLMENT_ENABLED = 'true';
  t.after(() => {
    if (before === undefined) delete process.env.PAID_ENROLLMENT_ENABLED;
    else process.env.PAID_ENROLLMENT_ENABLED = before;
  });
}

function checkoutApi(db, create) {
  return load('app/api/enrollment/checkout/route.ts', { '@/lib/billing/server': {
    userFor: async () => user,
    settings: async () => config,
    launchReady: () => true,
    database: () => db,
    squareCheckoutConfiguration: () => ({
      environment: 'sandbox', locationId: 'fixture-location', redirectUrl: 'https://portal.example.test/enroll?checkout=returned',
    }),
    square: () => ({ checkout: { paymentLinks: { create } } }),
  } });
}

test('checkout preserves an existing merchant account and reuses the persisted link on retry', async t => {
  enableEnrollment(t);
  const url = 'https://square.example.test/test-checkout';
  let stored = null;
  const writes = [];
  const db = mockDatabase(query => {
    if (query.operation) writes.push(query);
    if (query.table === 'merchants' && !query.operation) return { data: { id: 'existing-merchant' } };
    if (query.table === 'paid_enrollments' && query.operation === 'upsert') stored = { ...reservation };
    if (query.table === 'paid_enrollments' && !query.operation) return { data: stored };
    if (query.table === 'paid_enrollments' && query.operation === 'update') {
      assert.deepEqual(query.filters, { id: reservation.id, status: 'awaiting_payment', checkout_url: null });
      stored = { ...stored, ...query.values };
      return { data: { checkout_url: stored.checkout_url } };
    }
    return {};
  });
  let providerCalls = 0;
  const api = checkoutApi(db, async request => {
    providerCalls++;
    assert.equal(request.idempotencyKey, reservation.id);
    assert.deepEqual(request.quickPay.priceMoney, { amount: 14900n, currency: 'USD' });
    assert.equal(request.quickPay.locationId, 'fixture-location');
    return { paymentLink: { url, id: 'link-id', orderId: 'order-id' } };
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await api.POST(post('/api/enrollment/checkout', checkoutBody));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await response.json(), { url });
  }
  assert.equal(providerCalls, 1);
  assert.equal(writes[0].table, 'merchants');
  assert.equal(writes[0].options.ignoreDuplicates, true);
  assert.equal('plan' in writes[0].values, false);
  assert.equal(writes[1].values.merchant_id, 'existing-merchant');
});

test('checkout revalidates the reservation if a concurrent request created it first', async t => {
  enableEnrollment(t);
  let reads = 0;
  const db = mockDatabase(({ table, operation }) => {
    if (table === 'merchants') return operation ? {} : { data: { id: 'merchant' } };
    if (operation) return {};
    return { data: reads++ === 0 ? null : { ...reservation, status: 'active' } };
  });
  let created = false;
  const api = checkoutApi(db, async () => { created = true; });
  const response = await api.POST(post('/api/enrollment/checkout', checkoutBody));
  assert.equal(response.status, 409);
  assert.equal(created, false);
});

test('checkout returns a client error for malformed business and consent data', async t => {
  enableEnrollment(t);
  const api = checkoutApi(null, () => assert.fail('no provider calls expected'));
  assert.equal((await api.POST(post('/api/enrollment/checkout', null))).status, 400);
  assert.equal((await api.POST(post('/api/enrollment/checkout', { ...checkoutBody, acceptTerms: false }))).status, 400);
});

test('unconfigured payment callbacks keep enrollment closed and avoid recording a reservation', async t => {
  enableEnrollment(t);
  const server = {
    userFor: async () => user,
    database: () => assert.fail('reservation write started'),
    square: () => assert.fail('Square called'),
    settings: async () => config,
    launchReady: () => true,
    squareCheckoutConfiguration: () => { throw new Error('no payment callback'); },
  };
  const availability = load('app/api/enrollment/config/route.ts', { '@/lib/billing/server': server });
  const checkout = load('app/api/enrollment/checkout/route.ts', { '@/lib/billing/server': server });
  const response = await availability.GET();
  assert.deepEqual(await response.json(), { enabled: false });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await checkout.POST(post('/api/enrollment/checkout', checkoutBody))).status, 503);
});

test('an approved offer with checkout configured returns only the public enrollment terms', async t => {
  enableEnrollment(t);
  const { GET } = load('app/api/enrollment/config/route.ts', { '@/lib/billing/server': {
    squareCheckoutConfiguration: () => ({ locationId: 'fixture-location' }),
    settings: async () => ({ ...config, updated_at: 'private-administration-timestamp' }),
    launchReady: () => true,
  } });
  const response = await GET();
  assert.deepEqual(await response.json(), {
    enabled: true,
    amountCents: config.amount_cents,
    termsVersion: config.terms_version,
    termsText: config.terms_text,
    launchDeadline: config.launch_deadline,
    locations: config.confirmed_locations,
  });
});

const recurring = load('lib/billing/recurring.ts');
const eligible = { id: 'reservation', merchant_id: 'merchant', status: 'paid_pending_launch', square_environment: 'sandbox' };
const cardBody = { accept: true, consentVersion: recurring.RECURRING_CONSENT_VERSION, sourceId: 'synthetic-token' };

function cardApi(db, cards) {
  return load('app/api/billing/card/route.ts', {
    '@/lib/billing/recurring': { ...recurring, recurringEnabled: () => true },
    '@/lib/billing/server': {
      userFor: async () => user,
      database: () => db,
      squareEnvironment: () => 'sandbox',
      square: () => ({
        customers: { create: async () => ({ customer: { id: 'customer' } }) },
        cards,
      }),
    },
  });
}

test('card save returns the last four from the database and cleans up the losing concurrent card', async () => {
  const disabled = [];
  let reads = 0;
  const db = mockDatabase(({ table, operation, filters, values }) => {
    if (table === 'paid_enrollments') {
      assert.equal(filters.user_id, user.id);
      return { data: eligible };
    }
    if (table === 'merchants') return { data: { business_name: 'Synthetic Merchant' } };
    if (operation === 'update') {
      assert.deepEqual(filters, { enrollment_id: eligible.id, square_card_id: null, cancellation_requested_at: null });
      assert.equal(values.consent_version, recurring.RECURRING_CONSENT_VERSION);
      assert.equal(values.square_card_id, 'new-card');
      return { data: null };
    }
    if (!operation) {
      return { data: reads++ === 0 ? null : { square_card_id: 'saved-card', card_last_four: '1111', consent_at: 'recorded' } };
    }
    return {};
  });
  const api = cardApi(db, {
    create: async () => ({ card: { id: 'new-card', customerId: 'customer', last4: '2222' } }),
    disable: async request => disabled.push(request.cardId),
  });
  const response = await api.POST(post('/api/billing/card', cardBody));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, lastFour: '1111' });
  assert.deepEqual(disabled, ['new-card']);
});

test('a cancellation recorded during card creation blocks consent and disables the unsaved card', async () => {
  const disabled = [];
  let reads = 0;
  const api = cardApi(mockDatabase(({ table, operation }) => {
    if (table === 'paid_enrollments') return { data: eligible };
    if (table === 'merchants') return { data: { business_name: 'Synthetic Merchant' } };
    if (operation) return { data: null };
    return { data: reads++ === 0 ? null : { cancellation_requested_at: 'recorded' } };
  }), {
    create: async () => ({ card: { id: 'new-card', customerId: 'customer', last4: '2222' } }),
    disable: async request => disabled.push(request.cardId),
  });
  assert.equal((await api.POST(post('/api/billing/card', cardBody))).status, 409);
  assert.deepEqual(disabled, ['new-card']);
});

test('an unpaid merchant cannot save a card or cancel nonexistent renewals', async () => {
  const db = mockDatabase(({ table }) => {
    assert.equal(table, 'paid_enrollments');
    return { data: { ...eligible, status: 'awaiting_payment' } };
  });
  const card = cardApi(db, {});
  assert.equal((await card.POST(post('/api/billing/card', cardBody))).status, 409);
  const cancel = load('app/api/billing/cancel/route.ts', {
    '@/lib/billing/server': { userFor: async () => user, database: () => db, square: () => assert.fail('provider called') },
    '@/lib/billing/cancellation': {},
  });
  assert.equal((await cancel.POST(post('/api/billing/cancel'))).status, 409);
});

test('cancellation is recorded without Square before activation and remains pending during an activation race', async () => {
  let prepared = false;
  const db = mockDatabase(({ table, operation, values }) => {
    if (table === 'paid_enrollments') return { data: eligible };
    if (operation) {
      assert.ok(values.cancellation_requested_at);
      return {};
    }
    return { data: { live_date: prepared ? '2026-11-30' : null, paid_through: null } };
  });
  const api = load('app/api/billing/cancel/route.ts', {
    '@/lib/billing/server': { userFor: async () => user, database: () => db, square: () => assert.fail('provider called') },
    '@/lib/billing/cancellation': {},
  });
  const before = await api.POST(post('/api/billing/cancel'));
  assert.deepEqual(await before.json(), { success: true, renewalCanceled: true, paidThrough: null, pendingConfirmation: false });
  prepared = true;
  const during = await api.POST(post('/api/billing/cancel'));
  assert.deepEqual(await during.json(), { success: true, renewalCanceled: false, paidThrough: null, pendingConfirmation: true });
});

test('billing keeps an account status visible when Square is disabled or absent', async () => {
  const api = load('app/api/billing/config/route.ts', {
    '@/lib/billing/server': {
      userFor: async () => user,
      database: () => mockDatabase(({ table, filters }) => {
        if (table === 'paid_enrollments') {
          assert.equal(filters.user_id, user.id);
          return { data: eligible };
        }
        assert.equal(filters.enrollment_id, eligible.id);
        return { data: null };
      }),
    },
    '@/lib/billing/recurring': { ...recurring, recurringEnabled: () => false },
  });
  const response = await api.GET(new Request('https://portal.example.test/api/billing/config'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = await response.json();
  assert.equal(body.enabled, false);
  assert.deepEqual(body.enrollment, { status: 'paid_pending_launch' });
  assert.equal('locationId' in body, false);
});

test('owner activation checks the current stored proof for the exact enrolled merchant ad', async t => {
  const enrollmentId = '11111111-1111-4111-8111-111111111111';
  const adRequestId = '22222222-2222-4222-8222-222222222222';
  const preview = 'merchant-account/current-proof.pdf';
  const workflow = load('lib/ad-workflow.ts');
  const storage = load('lib/ad-storage.ts', { 'server-only': {}, './ad-workflow': workflow });
  const queries = [];
  let proof;
  let proofChecks = 0;
  const db = mockDatabase(query => {
    queries.push(query);
    if (query.table === 'paid_enrollments') return { data: { user_id: user.id } };
    return { data: {
      status: 'Scheduled', merchant_approval_status: 'Approved', preview_url: preview, approved_at: '2026-12-01T12:00:00Z',
    } };
  });
  db.storage = {
    from(bucket) {
      assert.equal(bucket, 'ad-previews');
      return { info: async path => {
        proofChecks++;
        assert.equal(path, preview);
        return proof;
      } };
    },
  };
  let providerLookups = 0;
  const rpcCalls = [];
  db.rpc = async (name, args) => {
    rpcCalls.push([name, args]);
    return { data: { square_subscription_id: 'fixture-subscription', renewal_start_date: '2026-12-31' } };
  };
  const planId = process.env.SQUARE_MONTHLY_PLAN_VARIATION_ID;
  process.env.SQUARE_MONTHLY_PLAN_VARIATION_ID = 'fixture-plan';
  t.after(() => {
    if (planId === undefined) delete process.env.SQUARE_MONTHLY_PLAN_VARIATION_ID;
    else process.env.SQUARE_MONTHLY_PLAN_VARIATION_ID = planId;
  });
  const api = load('app/api/admin/activate/route.ts', {
    '@/lib/ad-storage': storage,
    '@/lib/billing/server': {
      adminFor: async () => ({ id: 'owner' }), database: () => db,
      squareEnvironment: () => 'sandbox',
      square: () => ({ catalog: { object: { get: async () => {
        providerLookups++;
        return { object: {
          type: 'SUBSCRIPTION_PLAN_VARIATION',
          subscriptionPlanVariationData: { phases: [{
            cadence: 'MONTHLY', pricing: { type: 'STATIC', priceMoney: { amount: 14900n, currency: 'USD' } },
          }] },
        } };
      } } } }),
    },
    '@/lib/billing/cancellation': {},
    '@/lib/billing/recurring': { ...recurring, recurringEnabled: () => true },
  });
  const body = { enrollmentId, adRequestId, confirmAdLive: true };
  proof = { data: null, error: { status: 404 } };
  assert.equal((await api.POST(post('/api/admin/activate', body))).status, 409);
  proof = { data: { size: 100, contentType: 'application/pdf', lastModified: '2026-12-01T12:01:00Z' } };
  assert.equal((await api.POST(post('/api/admin/activate', body))).status, 409);
  assert.equal(providerLookups, 0);
  assert.equal(rpcCalls.length, 0);

  proof.data.lastModified = '2026-12-01T11:59:59Z';
  const verified = await api.POST(post('/api/admin/activate', body));
  assert.equal(verified.status, 200);
  assert.deepEqual(await verified.json(), { success: true, firstRenewalDate: '2026-12-31' });
  assert.equal(providerLookups, 1);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0][1].p_ad_request_id, adRequestId);
  assert.equal(proofChecks, 3);
  assert.deepEqual(queries.map(({ table, filters }) => [table, filters]), [
    ['paid_enrollments', { id: enrollmentId, square_environment: 'sandbox' }],
    ['ad_requests', { id: adRequestId, user_id: user.id }],
    ['paid_enrollments', { id: enrollmentId, square_environment: 'sandbox' }],
    ['ad_requests', { id: adRequestId, user_id: user.id }],
    ['paid_enrollments', { id: enrollmentId, square_environment: 'sandbox' }],
    ['ad_requests', { id: adRequestId, user_id: user.id }],
  ]);
});
