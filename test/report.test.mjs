// The quarterly report's preferred-return row comes from each fund's own classes (gap 8). Made-up funds only.
import test from "node:test";
import assert from "node:assert/strict";
import { prefOwedLabel, fundAccounts, V1_CLASSES, toV2, fromV1 } from "../public/capital.js";

test("four-class fund (A, A+, B, GP): the same words as before", () => {
  assert.equal(prefOwedLabel(V1_CLASSES({ a_pref: 0.07 })), "Class A and A+ preferred return owed at quarter end");
});
test("a fund whose classes aren't A/A+: named from its own classes, never 'Class A and A+'", () => {
  const cls = [{ code: "INV", name: "Investors", kind: "preferred", pref_rate: 0.07, pref_schedule: "quarterly" }, { code: "GP", name: "GP", kind: "gp" }];
  assert.equal(prefOwedLabel(cls), "Investors preferred return owed at quarter end");
  assert.equal(prefOwedLabel([{ name: "Senior", kind: "preferred" }, { name: "Junior", kind: "preferred" }, { name: "Mezz", kind: "preferred" }]), "Senior, Junior and Mezz preferred return owed at quarter end");
});
test("no class has a preferred return: no row", () => {
  assert.equal(prefOwedLabel([{ code: "INV", name: "Investors", kind: "common" }, { code: "GP", name: "GP", kind: "gp" }]), null);
  assert.equal(prefOwedLabel([]), null);
});
test("made-up Investors/GP fund: by-class owed adds up to the fund's owed, and GP has none", () => {
  const T = { version: 2, classes: [{ code: "INV", name: "Investors (SAMPLE)", kind: "preferred", pref_rate: 0.07, pref_compound: false, pref_schedule: "quarterly" }, { code: "GP", name: "GP (SAMPLE)", kind: "gp" }],
    tiers: [{ type: "pref", classes: ["INV"] }, { type: "capital", classes: ["INV"] }, { type: "split", shares: { INV: 0.75, GP: 0.25 } }], liquidation: ["capital_accounts"] };
  const D = { investors: [{ id: "i1", name: "Sam (SAMPLE)" }, { id: "i2", name: "Lee (SAMPLE)" }],
    positions: [{ id: "p1", fund_id: "f", investor_id: "i1", class: "INV", committed: 100000 }, { id: "p2", fund_id: "f", investor_id: "i2", class: "GP", committed: 1000 }],
    capital_txns: [{ id: "t1", position_id: "p1", kind: "contribution", amount: 100000, on_date: "2024-01-15" }, { id: "t2", position_id: "p2", kind: "contribution", amount: 1000, on_date: "2024-01-15" }] };
  const F = fundAccounts("f", D, T, "2026-09-30");
  assert.equal(prefOwedLabel(F.classes), "Investors (SAMPLE) preferred return owed at quarter end");
  assert.equal(F.totals.by_class.GP.pref_owed, null);
  assert.ok(F.totals.pref_owed > 0); assert.equal(F.totals.by_class.INV.pref_owed, F.totals.pref_owed);
});
test("four-class fund: by-class owed adds up to the fund total to the cent", () => {
  const T = { a_pref: 0.07, b_hurdle: 0.12, b_split_1: 0.75, b_split_2: 0.65, unit_price: 25000 };
  const D = { investors: [{ id: "a", name: "A (SAMPLE)" }, { id: "b", name: "B (SAMPLE)" }],
    positions: [{ id: "pa", fund_id: "f", investor_id: "a", class: "A" }, { id: "pb", fund_id: "f", investor_id: "b", class: "A+" }],
    capital_txns: [{ id: "x", position_id: "pa", kind: "contribution", amount: 50000, on_date: "2025-02-01" }, { id: "y", position_id: "pb", kind: "contribution", amount: 25000, on_date: "2025-03-01" }] };
  const F = fundAccounts("f", D, T, "2026-12-31"), bc = F.totals.by_class;
  assert.equal(Math.round((bc.A.pref_owed + bc["A+"].pref_owed) * 100), Math.round(F.totals.pref_owed * 100));
  assert.equal(bc.B.pref_owed, null); assert.equal(bc.GP.pref_owed, null);
});
