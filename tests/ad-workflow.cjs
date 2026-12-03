const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");

function load(path, overrides = {}) {
  const target = new Module(path, module);
  target.paths = module.paths;
  const original = target.require.bind(target);
  target.require = (name) => overrides[name] ?? original(name);
  const source = fs.readFileSync(path, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  target._compile(outputText, path);
  return target.exports;
}

const workflow = load("lib/ad-workflow.ts");
const { isStoredAdFile } = load("lib/ad-storage.ts", { "server-only": {}, "./ad-workflow": workflow });
const ids = {
  ad: "11111111-1111-4111-8111-111111111111",
  merchant: "22222222-2222-4222-8222-222222222222",
  other: "33333333-3333-4333-8333-333333333333",
  owner: "44444444-4444-4444-8444-444444444444",
};

function request(method, actor, body) {
  return new Request("https://portal.example/api/ad-requests", {
    method,
    headers: { authorization: `Bearer ${actor || "signed-out"}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function harness() {
  const tables = {
    ad_requests: [],
    merchants: [{ user_id: ids.merchant, business_name: "Synthetic shop" }],
  };
  const stored = new Set();
  let beforeUpdate = null;
  let writes = 0;

  const db = {
    storage: {
      from(bucket) {
        return {
          async info(path) {
            return stored.has(`${bucket}/${path}`)
              ? { data: { size: 250, contentType: "image/png", createdAt: "2000-01-01T00:00:00.000Z" }, error: null }
              : { data: null, error: { status: 404 } };
          },
        };
      },
    },
    from(table) {
      const filters = [];
      let pendingUpdate;
      let pendingInsert;
      return {
        select() { return this; },
        eq(key, value) { filters.push((row) => row[key] === value); return this; },
        is(key, value) { return this.eq(key, value); },
        order() { return this; },
        async range(first, last) { return { data: tables[table].slice(first, last + 1), error: null }; },
        update(values) { pendingUpdate = values; return this; },
        insert(values) { pendingInsert = values; return this; },
        async single() { return this.maybeSingle(); },
        async maybeSingle() {
          if (pendingInsert) {
            writes++;
            const row = {
              status: "Request Submitted", preview_url: null, merchant_approval_status: null,
              merchant_feedback: null, approved_at: null, admin_notes: null, ...pendingInsert,
            };
            tables[table].push(row);
            return { data: { ...row }, error: null };
          }
          if (pendingUpdate && beforeUpdate) {
            const run = beforeUpdate;
            beforeUpdate = null;
            run(tables[table]);
          }
          const row = tables[table].find((row) => filters.every((matches) => matches(row)));
          if (row && pendingUpdate) {
            writes++;
            Object.assign(row, pendingUpdate);
          }
          return { data: row ? { ...row } : null, error: null };
        },
      };
    },
  };

  async function userFor(request) {
    const id = request.headers.get("authorization")?.replace(/^Bearer /, "");
    return [ids.merchant, ids.other, ids.owner].includes(id) ? { id } : null;
  }

  const overrides = {
    "@/lib/ad-workflow": workflow,
    "@/lib/ad-notifications": { notifyProof: async () => true, notifyReview: async () => true },
    "@/lib/ad-storage": { isStoredAdFile },
    "@/lib/billing/server": {
      database: () => db,
      userFor,
      adminFor: async (request) => (await userFor(request))?.id === ids.owner ? { id: ids.owner } : null,
    },
    "@/lib/documents/files": load("lib/documents/files.ts"),
  };

  return {
    owner: load("app/api/admin/ad-requests/route.ts", overrides),
    merchant: load("app/api/merchant/ad-requests/route.ts", overrides),
    add: (bucket, name) => {
      const path = workflow.createAdUploadPath(ids.merchant, name, ids.ad);
      stored.add(`${bucket}/${path}`);
      return path;
    },
    remove: (bucket, path) => stored.delete(`${bucket}/${path}`),
    nextUpdate: (action) => { beforeUpdate = action; },
    writeCount: () => writes,
  };
}

async function rowFrom(response, expectedStatus = 200) {
  assert.equal(response.status, expectedStatus);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return (await response.json()).request;
}

test("merchant submission, owner notes, revision, replacement approval and scheduling share one durable stage", async () => {
  const { merchant, owner, add, writeCount } = harness();
  const files = [add("ad-request-files", "reference.png"), add("ad-request-files", "brief.pdf")];
  const fields = { id: ids.ad, title: "Weekend offer", notes: "Include both attachments", files };
  const submit = () => merchant.POST(request("POST", ids.merchant, fields));
  const initial = await rowFrom(await submit(), 201);
  assert.equal(initial.business_name, "Synthetic shop");
  assert.deepEqual(initial.uploaded_files, files);
  assert.equal((await rowFrom(await submit())).id, ids.ad);
  assert.equal(writeCount(), 1);

  const ownerUpdate = (updates) => owner.POST(request("POST", ids.owner, { id: ids.ad, ...updates }));
  const review = (decision, preview_path, feedback) => merchant.PATCH(request("PATCH", ids.merchant, { id: ids.ad, decision, preview_path, feedback }));
  const first = add("ad-previews", "first.png");
  const proof = await rowFrom(await ownerUpdate({ preview_url: first, admin_notes: "First proof" }));
  assert.equal(proof.status, "Ready for Review");
  assert.equal(proof.admin_notes, "First proof");

  const changes = await rowFrom(await review("Changes Requested", first, "  Use a larger heading.  "));
  assert.equal(changes.status, "Changes Requested");
  assert.equal(changes.merchant_approval_status, "Changes Requested");
  assert.equal(changes.merchant_feedback, "Use a larger heading.");
  const writesAfterFirstReview = writeCount();
  assert.equal((await rowFrom(await review("Changes Requested", first, "Use a larger heading."))).merchant_feedback, changes.merchant_feedback);
  assert.equal((await review("Changes Requested", first, "Use a different headline.")).status, 409);
  assert.equal(writeCount(), writesAfterFirstReview);
  assert.equal((await review("Approved", first)).status, 409);

  const queue = await owner.GET(request("GET", ids.owner));
  assert.equal((await queue.json()).requests[0].status, "Changes Requested");
  const revised = add("ad-previews", "revised.pdf");
  const replacement = await rowFrom(await ownerUpdate({ preview_url: revised, expected_status: "Changes Requested", expected_preview_path: first }));
  assert.equal(replacement.status, "Ready for Review");
  assert.equal(replacement.merchant_approval_status, null);
  assert.equal(replacement.merchant_feedback, changes.merchant_feedback);
  assert.equal((await review("Approved", first)).status, 409);

  const approved = await rowFrom(await review("Approved", revised));
  assert.equal(approved.status, "Approved");
  assert.equal(approved.merchant_approval_status, "Approved");
  assert.ok(Date.parse(approved.approved_at) > 0);
  assert.equal((await rowFrom(await ownerUpdate({ status: "Scheduled", expected_status: "Approved" }))).status, "Scheduled");
  assert.equal((await rowFrom(await ownerUpdate({ status: "Running", expected_status: "Scheduled" }))).status, "Running");
});

test("request ownership, missing proofs, stage restrictions and concurrent proof replacement are enforced", async () => {
  const { merchant, owner, add, nextUpdate } = harness();
  const valid = { id: ids.ad, title: "Offer", notes: "Synthetic instructions", files: [] };
  assert.equal((await merchant.POST(request("POST", null, valid))).status, 401);
  assert.equal((await merchant.POST(request("POST", ids.other, valid))).status, 403);
  await rowFrom(await merchant.POST(request("POST", ids.merchant, valid)), 201);

  const proof = add("ad-previews", "test.png");
  const ownerUpdate = (updates) => owner.POST(request("POST", ids.owner, { id: ids.ad, ...updates }));
  const review = (actor) => merchant.PATCH(request("PATCH", actor, { id: ids.ad, decision: "Approved", preview_path: proof }));
  assert.equal((await owner.GET(request("GET", ids.other))).status, 403);
  assert.equal((await review(ids.merchant)).status, 409);
  assert.equal((await ownerUpdate({ status: "Approved" })).status, 409);
  assert.equal((await ownerUpdate({ status: "Scheduled" })).status, 409);
  assert.equal((await ownerUpdate({ preview_url: workflow.createAdUploadPath(ids.merchant, "missing.pdf", ids.ad) })).status, 400);
  await rowFrom(await ownerUpdate({ preview_url: proof }));
  assert.equal((await review(ids.other)).status, 404);

  const replacement = add("ad-previews", "replacement.png");
  nextUpdate(([ad]) => { ad.preview_url = replacement; });
  assert.equal((await review(ids.merchant)).status, 409);
  const queue = await owner.GET(request("GET", ids.owner));
  assert.equal((await queue.json()).requests[0].merchant_approval_status, null);
});

test("a missing private proof blocks a new review or scheduling, and concurrent identical reviews can be retried", async () => {
  const { merchant, owner, add, remove, nextUpdate } = harness();
  const details = { id: ids.ad, title: "Offer", notes: "Synthetic instructions", files: [] };
  await rowFrom(await merchant.POST(request("POST", ids.merchant, details)), 201);

  const ownerUpdate = (updates) => owner.POST(request("POST", ids.owner, { id: ids.ad, ...updates }));
  const approve = (path) => merchant.PATCH(request("PATCH", ids.merchant, { id: ids.ad, decision: "Approved", preview_path: path }));
  const missing = add("ad-previews", "missing.png");
  await rowFrom(await ownerUpdate({ preview_url: missing }));
  remove("ad-previews", missing);
  assert.equal((await approve(missing)).status, 409);

  const proof = add("ad-previews", "replacement.png");
  await rowFrom(await ownerUpdate({ preview_url: proof }));
  nextUpdate(([ad]) => {
    ad.status = "Approved";
    ad.merchant_approval_status = "Approved";
    ad.approved_at = "2026-11-30T10:00:00.000Z";
  });
  const approved = await rowFrom(await approve(proof));
  assert.equal(approved.approved_at, "2026-11-30T10:00:00.000Z");

  remove("ad-previews", proof);
  assert.equal((await ownerUpdate({ status: "Scheduled", expected_status: "Approved" })).status, 409);
  const queue = await owner.GET(request("GET", ids.owner));
  assert.equal((await queue.json()).requests[0].status, "Approved");
});

test("a proof newer than the recorded merchant approval cannot advance to running", async () => {
  const { merchant, owner, add, nextUpdate } = harness();
  const details = { id: ids.ad, title: "Offer", notes: "Synthetic instructions", files: [] };
  await rowFrom(await merchant.POST(request("POST", ids.merchant, details)), 201);
  const proof = add("ad-previews", "later-proof.png");
  const ownerUpdate = (updates) => owner.POST(request("POST", ids.owner, { id: ids.ad, ...updates }));
  await rowFrom(await ownerUpdate({ preview_url: proof }));

  nextUpdate(([ad]) => {
    ad.status = "Scheduled";
    ad.merchant_approval_status = "Approved";
    ad.approved_at = "1999-12-31T10:00:00.000Z";
  });
  assert.equal((await ownerUpdate({ admin_notes: "Legacy record" })).status, 200);
  assert.equal((await ownerUpdate({ status: "Running", expected_status: "Scheduled" })).status, 409);
});

test("timeline progress handles revision and running stages, and uploads retain supported file limits", () => {
  const revision = workflow.adProgress("Changes Requested");
  assert.deepEqual(revision.find((stage) => stage.state === "current"), { stage: "Changes Requested", state: "current" });
  assert.equal(revision.find((stage) => stage.stage === "Ready for Review").state, "completed");
  assert.equal(revision.find((stage) => stage.stage === "Approved").state, "upcoming");
  assert.equal(workflow.adProgress("Running").at(-1).state, "current");
  assert.equal(workflow.adProgress("Running", true).find((stage) => stage.stage === "Changes Requested").state, "completed");
  assert.equal(workflow.validateAdUpload({ type: "application/pdf", size: 10 * 1024 * 1024 }), null);
  assert.match(workflow.validateAdUpload({ type: "image/png", size: 10 * 1024 * 1024 + 1 }), /10 MB/);
  assert.match(workflow.validateAdUpload({ type: "text/plain", size: 20 }), /PDF/);
});

test('requested dates are optional, real calendar days and ordered', () => {
  assert.equal(workflow.validRequestedDates(undefined, ''), true);
  assert.equal(workflow.validRequestedDates('2028-02-29', '2028-03-03'), true);
  for (const [start, end] of [['2026-02-29',null], ['2026-12-10','2026-12-01'], ['0000-01-01',null], [1234,'2026-12-01']]) {
    assert.equal(workflow.validRequestedDates(start, end), false);
  }
});

test("new advertisements reject blank titles and reversed requested dates", async () => {
  const { merchant } = harness();
  const fields = { id: ids.ad, title: " ", notes: "Synthetic request", files: [] };
  assert.equal((await merchant.POST(request("POST", ids.merchant, fields))).status, 400);
  assert.equal((await merchant.POST(request("POST", ids.merchant, {
    ...fields, title: "Synthetic promotion", requestedStart: "2026-12-03", requestedEnd: "2026-12-01",
  }))).status, 400);
});
