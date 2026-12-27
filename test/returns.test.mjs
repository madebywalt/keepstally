// SAMPLE cash flows only.
import test from "node:test";
import assert from "node:assert/strict";
import { xirr, positionReturns } from "../public/capital.js";
const close = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const c = (on_date, amount) => ({ kind: "contribution", bucket: null, on_date, amount });
const d = (on_date, amount, bucket) => ({ kind: "distribution", bucket, on_date, amount });

test("xirr: 100 in, 110 out a year later is 10%", () => {
  close(xirr([{ on_date: "2025-01-01", amount: -100 }, { on_date: "2026-01-01", amount: 110 }]), 0.1, 1e-3);
  assert.equal(xirr([{ on_date: "2025-01-01", amount: -100 }]), null);
});
test("multiple and cash-on-cash from recorded money; IRR waits until capital is back", () => {
  const r = positionReturns([c("2025-01-01", 100000), d("2025-09-30", 4000, "pref"), d("2025-12-31", 2000, "pref"), d("2025-12-31", 500, "compensation")], "2026-01-15");
  close(r.multiple, 0.06); close(r.coc, 0.06, 1e-3); assert.equal(r.irr, null); assert.equal(r.irr_waits, true);
});
test("cash-on-cash needs 12 months of history; IRR shows once capital is back", () => {
  assert.equal(positionReturns([c("2025-06-01", 1000), d("2025-12-31", 50, "pref")], "2026-01-15").coc, null);
  const r = positionReturns([c("2024-01-01", 1000), d("2025-01-01", 100, "pref"), d("2026-01-01", 1000, "capital"), d("2026-01-01", 100, "profit")], "2026-02-01");
  close(r.multiple, 1.2); assert.ok(r.irr > 0.09 && r.irr < 0.11, String(r.irr)); assert.equal(r.irr_waits, false);
});
test("nothing put in: no figures", () => { const r = positionReturns([], "2026-01-01"); assert.equal(r.multiple, null); assert.equal(r.irr, null); });
test("cash-on-cash divides by the average capital in over 12 months", () => {
  // 100k in for the whole year, a second 100k for the last ~half: average about 150k.
  const r = positionReturns([c("2024-01-01", 100000), c("2025-07-02", 100000), d("2025-12-31", 9000, "pref"), d("2025-12-31", 50000, "capital")], "2026-01-01");
  assert.ok(r.coc > 0.059 && r.coc < 0.061, String(r.coc));
  assert.equal(positionReturns([c("2024-01-01", 1)], "2026-01-01", { closed: true }).closed, true);
});
import { callNotice } from "../public/capital.js";
import { toHtml } from "../src/mail.js";
test("capital request notice: voluntary, no due or penalty words, safety line boxed in HTML", () => {
  const n = callNotice({ fund: "Harbor Lane Fund (SAMPLE)", first: "Avery", amount: 1000, due: "2027-01-31", purpose: "a new roof", basis: "", signer: "Sam Sample" });
  assert.match(n.body, /voluntary request under the fund agreement/);
  assert.match(n.body, /Requested by: January 31, 2027/);
  assert.doesNotMatch(n.body + n.subject, /\b(due|penalt|default|late fee|dilut)/i);
  assert.match(toHtml(n.body), /border:2px solid[^>]*>Before you send money/);
  assert.match(toHtml("<b>"), /&lt;b&gt;/);
});
