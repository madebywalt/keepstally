// Date fields default to the user's local day, not UTC.
process.env.TZ = "America/New_York";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { localDay, today } from "../public/capital.js";

test("9 PM Eastern on Dec 26 is still Dec 26 (UTC is already Dec 27)", () => {
  const nine = new Date("2026-12-27T02:00:00Z");
  assert.equal(nine.toISOString().slice(0, 10), "2026-12-27");
  assert.equal(localDay(nine), "2026-12-26");
  assert.equal(localDay(new Date("2026-12-27T04:59:59Z")), "2026-12-26", "11:59:59 PM Eastern");
  assert.equal(localDay(new Date("2026-12-27T05:00:00Z")), "2026-12-27", "midnight Eastern");
});
test("today() is the local day", () => {
  const RealDate = Date;
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : ["2026-12-27T02:00:00Z"])); } static now() { return new RealDate("2026-12-27T02:00:00Z").getTime(); } };
  try { assert.equal(today(), "2026-12-26"); } finally { globalThis.Date = RealDate; }
});
test("no date field default in the app or the demo store uses the UTC day", () => {
  for (const f of ["../public/app.js", "../public/api.js", "../public/portal.js"]) {
    const t = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    const hits = t.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/.test(l));
    assert.deepEqual(hits.map((h) => h[0]), [], `${f}: UTC day at lines ${hits.map((h) => h[0]).join(", ")}`);
  }
  const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /const today = localDay\(\)/);
});
