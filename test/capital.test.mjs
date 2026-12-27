// SAMPLE numbers only, made up for testing. Terms follow a sample four-class agreement.
import test from "node:test";
import assert from "node:assert/strict";
import { account, fundAccounts, waterfall, DEFAULT_TERMS, terms, quarterRange, lastFullQuarter } from "../public/capital.js";
// SAMPLE terms (made up); the code itself has no built-in terms.
const T = { ...DEFAULT_TERMS, a_pref: 0.07, b_hurdle: 0.12, b_split_1: 0.75, b_split_2: 0.65, b_break: null, unit_price: 25000, source: "SAMPLE" };

const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
const close = (a, b, eps = 0.5) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const pos = [{ id: "a1", fund_id: "f", investor_id: "i1", class: "A", committed: 100000 }, { id: "a2", fund_id: "f", investor_id: "i4", class: "A+" }, { id: "b1", fund_id: "f", investor_id: "i2", class: "B" }, { id: "g", fund_id: "f", investor_id: "i3", class: "GP" }];
const tx = [
  { position_id: "a1", kind: "contribution", amount: 100000, on_date: "2025-01-01" },
  { position_id: "a2", kind: "contribution", amount: 50000, on_date: "2025-07-01" },
  { position_id: "b1", kind: "contribution", amount: 200000, on_date: "2025-01-01" },
  { position_id: "g", kind: "contribution", amount: 50000, on_date: "2025-01-01" },
  { position_id: "g", kind: "distribution", bucket: "compensation", amount: 5000, on_date: "2025-12-01" }
];
const F = (d) => fundAccounts("f", { positions: pos, capital_txns: tx, investors: [] }, T, d);

test("A and A+ accrue the preferred return, simple; payable from the end of the first full fiscal year", () => {
  const a = account(pos[0], tx, T, "2026-01-01");
  close(a.pref_accrued, 100000 * T.a_pref); assert.equal(a.first_payout_on, "2025-12-31");
  const b = account(pos[1], tx, T, "2026-01-01");
  assert.equal(b.first_payout_on, "2026-12-31"); close(b.pref_accrued, 50000 * T.a_pref * 184 / 365);
});
test("GP compensation is not a distribution", () => {
  const g = account(pos[3], tx, T, "2026-01-01");
  assert.equal(g.distributed, 0); assert.equal(g.compensation, 5000);
});
test("units come from capital in at the unit price", () => {
  close(F("2026-01-01").rows.find((r) => r.pos.id === "b1").units, 200000 / T.unit_price, 1e-9);
});
test("distribution order: pref only when payable, A capital back pro rata, then Class B is held while A+ pref is still accruing", () => {
  const w = waterfall(F("2026-01-01").rows, 500000, "ordinary", T, "2026-01-01");
  const L = (id) => w.lines.find((l) => l.acct.pos.id === id);
  close(L("a1").pref, 100000 * T.a_pref); assert.equal(L("a2").pref, 0);             // a2 not payable until 2026-12-31
  close(L("a1").capital, 100000); close(L("a2").capital, 50000);
  assert.equal(L("b1").total, 0); assert.equal(w.promote, 0);           // a2's pref is still accruing: hold
  close(w.held, 500000 - 100000 * T.a_pref - 150000);
  assert.ok(w.steps.some((x) => x.label === "Held: A/A+ pref accruing"));
});
test("distribution order: with nothing owed to A and A+, B to its hurdle, then the first split; no second split without a break", () => {
  const P = pos.filter((p) => p.id !== "a2"), X = tx.filter((t) => t.position_id !== "a2");
  const G = fundAccounts("f", { positions: P, capital_txns: X, investors: [] }, T, "2026-01-01");
  const w = waterfall(G.rows, 500000, "ordinary", T, "2026-01-01");
  const L = (id) => w.lines.find((l) => l.acct.pos.id === id);
  const need = 200000 * (1 + T.b_hurdle), after = 500000 - 100000 * T.a_pref - 100000 - need;
  close(L("b1").total, need + after * T.b_split_1, 2); close(w.promote, after * (1 - T.b_split_1), 2);
  assert.ok(w.notes.some((x) => /second split isn.t applied/.test(x)));
  close(w.lines.reduce((s, l) => s + l.total, 0), 500000, 2);
});
test("capital back across A holders is pro rata by capital not yet returned", () => {
  const w = waterfall(F("2026-01-01").rows, 100000 * T.a_pref + 30000, "ordinary", T, "2026-01-01");
  const L = (id) => w.lines.find((l) => l.acct.pos.id === id);
  close(L("a1").capital, 20000); close(L("a2").capital, 10000);
});
test("distribution step 5 applies once a break is set", () => {
  const P = pos.filter((p) => p.id !== "a2"), X = tx.filter((t) => t.position_id !== "a2");
  const G = fundAccounts("f", { positions: P, capital_txns: X, investors: [] }, T, "2026-01-01");
  const w = waterfall(G.rows, 500000, "ordinary", { ...T, b_break: 0.20 }, "2026-01-01");
  assert.equal(w.steps.length, 5);
  close(w.lines.reduce((s, l) => s + l.total, 0), 500000, 2);
});
test("liquidation: capital accounts, then by Percentage Interest", () => {
  const w = waterfall(F("2026-01-01").rows, 500000, "liquidation", T, "2026-01-01");
  const L = (id) => w.lines.find((l) => l.acct.pos.id === id);
  close(L("b1").capital, 200000); close(L("g").capital, 50000);
  const U = (x) => x / T.unit_price, all = U(100000) + U(50000) + U(200000) + U(50000);
  close(L("b1").profit, 100000 * U(200000) / all); close(L("a2").profit, 100000 * U(50000) / all);
});
test("old terms (kicker, quarters) are ignored", () => {
  const t = terms({ "fund_terms:f": JSON.stringify({ a_kicker: 0.1, a_first_payout_quarters: 5 }) }, "f");
  assert.equal(t.a_kicker, undefined); assert.equal(t.b_break, null);
});
test("each contribution is payable on its own date; Class A next payment is a quarter end", () => {
  const p = { id: "x", class: "A" };
  const t = [{ position_id: "x", kind: "contribution", amount: 100000, on_date: "2024-03-01" }, { position_id: "x", kind: "contribution", amount: 100000, on_date: "2025-06-01" }];
  const a = account(p, t, T, "2026-01-15");
  assert.equal(a.first_payout_on, "2025-12-31");
  close(a.pref_due, 100000 * T.a_pref * days("2024-03-01", "2026-01-15") / 365, 1);   // the 2025 contribution isn't payable until 2026-12-31
  assert.equal(a.next_pref_on, "2026-03-31");
  const b = account({ id: "x", class: "A+" }, t, T, "2026-01-15");
  assert.equal(b.next_pref_on, null); assert.equal(b.pref_schedule, "gp");
});
test("compounding is a setting (pending attorney)", () => {
  const p = { id: "x", class: "A" }, t = [{ position_id: "x", kind: "contribution", amount: 100000, on_date: "2024-01-01" }];
  const simple = account(p, t, T, "2026-01-01"), comp = account(p, t, { ...T, a_pref_compound: true }, "2026-01-01");
  close(simple.pref_accrued, 100000 * T.a_pref * 731 / 365, 1);
  close(comp.pref_accrued, 100000 * (Math.pow(1 + T.a_pref, 731 / 365) - 1), 1);
});
test("quarters", () => {
  assert.deepEqual(quarterRange("2026-Q1"), { start: "2026-01-01", end: "2026-03-31" });
  assert.equal(lastFullQuarter("2026-12-21"), "2026-Q3");
});
test("no built-in terms: an unset fund models nothing and says so", () => {
  const w = waterfall(F("2026-01-01").rows, 1000, "ordinary", terms({}, "none"), "2026-01-01");
  assert.equal(w.no_terms, true); assert.equal(w.steps.length, 0); assert.equal(w.undistributed, 1000);
  assert.equal(terms({ "fund_terms:f": JSON.stringify(T) }, "f").b_hurdle, T.b_hurdle);
});
