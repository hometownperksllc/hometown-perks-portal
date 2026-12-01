const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

function load(path, imports = {}) {
  const mod = new Module(path, module);
  mod.paths = module.paths;
  const originalRequire = mod.require.bind(mod);
  mod.require = name => imports[name] ?? originalRequire(name);
  const source = fs.readFileSync(path, 'utf8');
  mod._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, path);
  return mod.exports;
}

const helper = load('lib/connect-plate.ts');
const site = 'https://portal.example.test';
const merchantId = '11111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const plateId = '33333333-3333-4333-8333-333333333333';
const logoName = '44444444-4444-4444-8444-444444444444.png';
const logoPath = `${ownerId}/${logoName}`;
const logoUrl = `https://files.example.test/${logoPath}`;
const plateFields = {
  business_display_name: 'Example Market', website: 'market.example.test', facebook: '', instagram: '',
  google_review_link: 'https://reviews.example.test/market', phone: '(555) 867-5309', featured_message: 'Welcome!',
};
const storedPlate = { ...plateFields, id: plateId, user_id: ownerId, slug: 'example-market', logo_url: logoUrl };
const png = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4//8/AAX+Av5Y8msOAAAAAElFTkSuQmCC', 'base64')], { type: 'image/png' });
const truncatedPng = png.slice(0, 8, 'image/png');

function handlers(path, db, user = { id: ownerId }) {
  return load(path, {
    '@/lib/connect-plate': helper,
    '@/lib/billing/server': { database: () => db, userFor: async () => user },
  });
}

function request(path, body, headers = {}) {
  return new Request(`${site}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
}

function merchantQuery(data) {
  return {
    select() { return this; },
    eq(key, value) { assert.deepEqual([key, value], ['user_id', ownerId]); return this; },
    async maybeSingle() { return { data, error: null }; },
  };
}

const editorPath = '/api/update-connect-plate';
const editor = `app${editorPath}/route.ts`;
const trackerPath = '/api/connect-plate/track';
const tracker = `app${trackerPath}/route.ts`;

test('public destinations accept web links and format existing telephone numbers', () => {
  assert.equal(helper.normalizeWebLink(' market.example.test/menu '), 'https://market.example.test/menu');
  assert.equal(helper.normalizeWebLink('https://market.example.test:8443/menu'), 'https://market.example.test:8443/menu');
  assert.equal(helper.normalizeWebLink('/relative/path'), null);
  assert.equal(helper.normalizeWebLink('ftp://market.example.test/'), null);
  assert.equal(helper.connectPlateHref({ phone: '(555) 867-5309 ext. 129' }, 'phone'), 'tel:5558675309;ext=129');
  assert.equal(helper.connectPlateHref({ phone: '  ' }, 'phone'), null);
  assert.equal(helper.connectPlateSlug('  Héritage Market & Gifts  '), 'heritage-market-gifts');
  assert.equal(helper.storedPublicLogoUrl(logoPath, path => `https://files.example.test/${path}`), logoUrl);
  assert.equal(helper.storedPublicLogoUrl(logoUrl, () => 'unused'), logoUrl);
});

test('link validation applies the same length limit before and after URI encoding', () => {
  const raw = `https://market.example.test/${'é'.repeat(200)}`;
  assert.ok(raw.length < 1000);
  assert.ok(new URL(raw).href.length > 1000);
  const result = helper.parseConnectPlateFields({ ...plateFields, website: raw });
  assert.match(result.error, /1,000 characters/);

  const short = helper.normalizeWebLink('https://market.example.test/café');
  assert.equal(short, 'https://market.example.test/caf%C3%A9');
  assert.equal(helper.normalizeWebLink(short), short);
  assert.equal(helper.connectPlateName('Market\0Name'), null);
  assert.match(helper.parseConnectPlateFields({ ...plateFields, featured_message: 'Welcome\0' }).error, /featured message/);
});

test('logo validation checks declared type, size, signature and the merchant folder', async () => {
  assert.equal(await helper.validatedLogoExtension(png), 'png');
  assert.equal(await helper.validatedLogoExtension(truncatedPng), null);
  const webp = new Blob([Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vz0AAA=', 'base64')], { type: 'image/webp' });
  assert.equal(await helper.validatedLogoExtension(webp), 'webp');
  assert.equal(await helper.validatedLogoExtension(webp.slice(0, 24, 'image/webp')), null);
  assert.equal(await helper.validatedLogoExtension(new Blob(['wrong format'], { type: 'image/png' })), null);
  assert.equal(await helper.validatedLogoExtension(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' })), null);
  assert.equal(helper.merchantLogoPath(logoPath, ownerId), logoPath);
  assert.equal(helper.merchantLogoPath(logoPath, merchantId), null);
});

test('a verified account without a provisioned merchant cannot create a public Connect Plate', async () => {
  const db = { from(table) { assert.equal(table, 'merchants'); return merchantQuery(null); } };
  const { POST } = handlers(editor, db);
  const response = await POST(request(editorPath, plateFields));
  assert.equal(response.status, 403);
});

test('the editor reads the verified user’s setup without requiring a legacy plate owner to re-enroll', async () => {
  const filters = [];
  const query = {
    select(columns) { assert.ok(!columns.includes('user_id')); return this; },
    eq(key, value) { filters.push([key, value]); return this; },
    order() { return this; },
    limit(value) { assert.equal(value, 1); return this; },
    async maybeSingle() { return { data: { id: plateId, slug: storedPlate.slug }, error: null }; },
  };
  const db = { from(table) { assert.equal(table, 'connect_plate_setups'); return query; } };
  const { GET } = handlers(editor, db);
  const response = await GET(new Request(`${site}${editorPath}`));
  assert.equal(response.status, 200);
  assert.deepEqual(filters, [['user_id', ownerId]]);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { plate: { id: plateId, slug: storedPlate.slug }, canPublish: true });
});

test('first publish assigns the merchant ID and resolves public address collisions', async () => {
  const inserts = [];
  const table = {
    select() { return this; },
    eq(key, value) { assert.deepEqual([key, value], ['user_id', ownerId]); return this; },
    order() { return this; },
    limit() { return this; },
    async maybeSingle() { return { data: null, error: null }; },
    insert(values) { inserts.push(values); return this; },
    async single() {
      if (inserts.length === 1) return { error: { code: '23505' } };
      return { data: { ...inserts.at(-1), id: plateId }, error: null };
    },
  };
  const db = { from(name) { return name === 'merchants' ? merchantQuery({ id: merchantId }) : table; } };
  const { POST } = handlers(editor, db);
  const response = await POST(request(editorPath, plateFields));
  assert.equal(response.status, 201);
  assert.equal(inserts[0].slug, 'example-market');
  const { plate } = await response.json();
  assert.match(plate.slug, /^example-market-[a-f0-9]{8}$/);
  assert.equal(plate.merchant_id, merchantId);
  assert.equal(plate.user_id, ownerId);
  assert.equal(plate.website, 'https://market.example.test/');
});

test('editing a business preserves its public address and existing logo unless a verified replacement is provided', async () => {
  const updates = [];
  let uploadedLogo = png;
  const query = {
    filters: [],
    update(values) { updates.push(values); this.filters = []; return this; },
    eq(key, value) { this.filters.push([key, value]); return this; },
    select() { return this; },
    async maybeSingle() {
      assert.deepEqual(this.filters, [['id', plateId], ['user_id', ownerId]]);
      return { data: { ...storedPlate, ...updates.at(-1) }, error: null };
    },
  };
  const db = {
    from(name) { assert.equal(name, 'connect_plate_setups'); return query; },
    storage: { from(bucket) {
      assert.equal(bucket, 'business-logos');
      return {
        async download(path) { assert.equal(path, logoPath); return { data: uploadedLogo, error: null }; },
        getPublicUrl(path) { assert.equal(path, logoPath); return { data: { publicUrl: logoUrl } }; },
      };
    } },
  };
  const { POST } = handlers(editor, db);
  const payload = { ...plateFields, id: plateId, business_display_name: 'Updated Market' };
  const response = await POST(request(editorPath, payload));
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(updates[0]).filter(key => ['slug', 'logo_url', 'user_id'].includes(key)), []);
  const { plate } = await response.json();
  assert.equal(plate.slug, 'example-market');
  assert.equal(plate.logo_url, logoUrl);
  assert.equal(plate.business_display_name, 'Updated Market');
  const replacement = await POST(request(editorPath, { ...payload, logoPath }));
  assert.equal(replacement.status, 200);
  assert.equal(updates[1].logo_url, logoUrl);
  uploadedLogo = truncatedPng;
  const invalidReplacement = await POST(request(editorPath, { ...payload, logoPath }));
  assert.equal(invalidReplacement.status, 400);
  assert.equal(updates.length, 2);
});

test('guest page views and configured link clicks record counts against the looked-up plate owner', async () => {
  const inserts = [];
  const stored = {
    ...storedPlate,
    facebook: '',
  };
  const table = {
    select() { return this; },
    eq(key, value) { assert.deepEqual([key, value], ['slug', stored.slug]); return this; },
    async maybeSingle() { return { data: stored, error: null }; },
  };
  const db = { from(name) {
    if (name === 'connect_plate_setups') return table;
    return { async insert(data) { inserts.push([name, data]); return { error: null }; } };
  } };
  const { POST } = handlers(tracker, db, null);
  for (const eventType of ['page_view', 'website', 'google_review']) {
    const response = await POST(request(trackerPath, { slug: stored.slug, eventType }, { 'Sec-Fetch-Site': 'same-origin' }));
    assert.equal(response.status, 200);
  }
  assert.equal((await POST(request(trackerPath, { slug: stored.slug, eventType: 'facebook' }))).status, 404);
  assert.equal((await POST(request(trackerPath, { slug: stored.slug, eventType: 'website' }, { Origin: 'https://other.example.test' }))).status, 403);
  const ownership = { plate_id: stored.id, user_id: stored.user_id, slug: stored.slug };
  assert.deepEqual(inserts, [
    ['connect_plate_scans', { ...ownership, source: 'page_view' }],
    ['connect_plate_link_clicks', { ...ownership, link_type: 'website' }],
    ['connect_plate_link_clicks', { ...ownership, link_type: 'google_review' }],
  ]);
});
