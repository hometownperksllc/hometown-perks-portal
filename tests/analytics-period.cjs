const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");

const filename = "lib/analytics-period.ts";
const current = new Module(filename, module);
current._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, filename);
const { analyticsPeriod, recentAnalyticsDates } = current.exports;

test("UTC ranges include both selected dates and compare with an equal preceding period", () => {
  assert.deepEqual(analyticsPeriod("2026-11-29", "2026-12-01"), {
    start: "2026-11-29T00:00:00.000Z",
    end: "2026-12-02T00:00:00.000Z",
    previous: "2026-11-26T00:00:00.000Z",
  });
  assert.deepEqual(recentAnalyticsDates(7, Date.parse("2026-12-01T22:00:00Z")), {
    from: "2026-11-25", to: "2026-12-01",
  });
});

test("invalid or overlong Connect Plate ranges are rejected", () => {
  assert.equal(analyticsPeriod("2026-02-29", "2026-03-02"), null);
  assert.equal(analyticsPeriod("2026-12-01", "2026-11-29"), null);
  assert.equal(analyticsPeriod("2025-01-01", "2026-12-01"), null);
});
