// npm test   (SAMPLE numbers only, made up for testing)
import test from "node:test";
import assert from "node:assert/strict";
import { debtFromLoans, loanMonthly, irr, monthlyPayment, loanSchedule, proForma, actualYears, planVsActual, fundRollup, unitMix } from "../public/calc.js";

const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

const SAMPLE = {
  start_year: 2025, hold_years: 10,
  purchase: { price: 400000, closing_costs: 12000, renovation: 50000, renovation_year: 1 },
  loan: { amount: 300000, rate: 0.07, amort_years: 30, io_years: 0 },
  units: [
    { label: "1", beds: 2, baths: 1, sqft: 900, rent: 1100, market_rent: 1300 },
    { label: "2", beds: 2, baths: 1, sqft: 900, rent: 0, market_rent: 1300 },
    { label: "C1", kind: "commercial", sqft: 1200, rent: 1500, market_rent: 1800 }
  ],
  expenses: { taxes: 6000, insurance: 2400, water: 1800, sewer: 900, garbage: 600, gas: 1200, electric: 900, other: 0 },
  a: { rent_growth: 0.03, tax_growth: 0.02, insurance_growth: 0.04, utility_growth: 0.03, vacancy: 0.05, management: 0.08,
    maintenance: 0.05, capex_reserve: 0.03, stabilized_year: 2, exit_cap: 0.08, selling_costs: 0.07, appreciation: 0.03, sale_method: "cap" }
};

test("irr on simple flows", () => {
  close(irr([-100, 110]), 0.10, 1e-6);
  close(irr([-1000, 100, 100, 1100]), 0.10, 1e-6);
  assert.equal(irr([100, 100]), null);
});

test("mortgage payment and payoff", () => {
  close(monthlyPayment(200000, 0.06, 30), 1199.10, 0.01);
  const s = loanSchedule({ amount: 100000, rate: 0.05, amort_years: 5, io_years: 0 }, 6);
  close(s[4].balance, 0, 0.01);
  assert.equal(s[5].debt_service, 0);
  const io = loanSchedule({ amount: 100000, rate: 0.06, amort_years: 30, io_years: 2 }, 3);
  close(io[0].debt_service, 6000, 0.01); close(io[1].balance, 100000, 0.01); assert.ok(io[2].balance < 100000);
});

test("unit mix totals", () => {
  const m = unitMix(SAMPLE);
  assert.equal(m.totals.units, 3); assert.equal(m.totals.occupied, 2);
  assert.equal(m.totals.rent, 2600); assert.equal(m.totals.market_rent, 4400); assert.equal(m.totals.premium, 1800);
});

test("pro forma rows always add up", () => {
  const pf = proForma(SAMPLE);
  assert.equal(pf.years.length, 10);
  // Year 1 is before stabilization: in-place rent. Year 2: market rent grown one year.
  close(pf.years[0].gross_rent, 2600 * 12);
  close(pf.years[1].gross_rent, 4400 * 12 * 1.03);
  for (const y of pf.years) {
    close(y.egi, y.gross_rent - y.vacancy);
    close(y.opex, y.taxes + y.insurance + y.utilities + y.other + y.management + y.maintenance);
    close(y.noi, y.egi - y.opex);
    close(y.cash_flow, y.noi - y.debt_service - y.capex);
  }
  close(pf.years[0].renovation, 50000); close(pf.years[1].renovation, 0);
  close(pf.metrics.equity, 112000);
  close(pf.flows[0], -112000);
  close(pf.flows[10], pf.years[9].cash_flow + pf.exit.net_proceeds);
  close(pf.exit.sale_price, pf.exit.forward_noi / 0.08);
  close(pf.exit.net_proceeds, pf.exit.sale_price * 0.93 - pf.exit.loan_balance);
  close(pf.totals.noi, pf.years.reduce((s, y) => s + y.noi, 0));
  close(irr(pf.flows), pf.metrics.irr, 1e-9);
});

test("sale method higher picks the larger value", () => {
  const pf = proForma({ ...SAMPLE, a: { ...SAMPLE.a, sale_method: "higher", appreciation: 0.2 } });
  close(pf.exit.sale_price, Math.max(pf.exit.cap_value, pf.exit.appreciated_value));
  assert.equal(pf.exit.sale_price, pf.exit.appreciated_value);
});

test("actuals: partial years and only recorded fields", () => {
  const rows = [];
  for (let m = 1; m <= 12; m++) rows.push({ month: `2025-${String(m).padStart(2, "0")}`, rent_charged: 3000, rent_collected: 2900, taxes: 500, insurance: 0, utilities: 400, management: 0, repairs: 0, other: 0, debt_service: 2000, capex: 0, units_leased: 2, units_total: 3 });
  rows.push({ month: "2026-01", rent_collected: 4000 });
  const ys = actualYears(rows);
  assert.equal(ys.length, 2);
  assert.equal(ys[0].partial, false); close(ys[0].rent_collected, 34800); close(ys[0].opex, 10800); close(ys[0].noi, 24000);
  close(ys[0].cash_flow, 0); close(ys[0].occupancy, 2 / 3);
  assert.equal(ys[1].partial, true); assert.equal(ys[1].opex, null); assert.equal(ys[1].noi, null);
  const pva = planVsActual(proForma(SAMPLE), rows);
  close(pva[0].var.noi, 24000 - pva[0].plan.noi);
  assert.equal(pva[1].var.egi, null);   // partial year: no variance
  assert.equal(pva[2].actual, null);
});

test("fund roll-up sums buildings", () => {
  const r = fundRollup([{ plan: SAMPLE, actuals: [] }, { plan: SAMPLE, actuals: [{ month: "2025-03", rent_collected: 100 }] }, { plan: null, actuals: [] }], 2025);
  close(r.totals.plan_noi, 2 * proForma(SAMPLE).years[0].noi);
  close(r.totals.act_collected, 100);
  assert.equal(r.totals.units, 6);
  const withResearch = fundRollup([{ plan: SAMPLE, actuals: [] }, { status: "research", plan: SAMPLE, actuals: [] }], 2025);
  assert.equal(withResearch.rows.length, 1);
  close(withResearch.totals.plan_noi, proForma(SAMPLE).years[0].noi);
});

import { buildingKpis, fundDashboard, last12, addMonths, DEFAULT_ASSUMPTIONS } from "../public/calc.js";

test("defaults match the standard sheet defaults", () => {
  const a = DEFAULT_ASSUMPTIONS;
  assert.deepEqual([a.exit_cap, a.value_cap, a.vacancy, a.management, a.maintenance, a.rent_growth, a.appreciation, a.selling_costs, a.capex_reserve],
    [0.08, 0.08, 0.05, 0.10, 0.10, 0.01, 0.03, 0.08, 0.05]);
});

test("months", () => {
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.deepEqual(last12("2026-11").slice(0, 2), ["2025-12", "2026-01"]);
});

test("kpis: trailing 12, cost basis, estimate, watch list", () => {
  const rows = [];
  for (const ym of last12("2026-11")) rows.push({ month: ym, rent_collected: 3000, taxes: 500, insurance: 0, utilities: 500, management: 0, repairs: 0, other: 0, capex: ym === "2025-12" ? 20000 : 0 });
  const k = buildingKpis({ acquired_on: "2025-01-15", plan: SAMPLE, actuals: rows }, "2026-11");
  close(k.t12.actual, 12 * 2000);
  close(k.cost_basis, 400000 + 12000 + 20000);
  close(k.yoc_actual, 24000 / 432000);
  assert.equal(k.est_from, "actual"); close(k.est_value, 24000 / 0.08);
  close(k.capital_needed, 30000);
  // Plan NOI is well above 2,000 a month, so this building is on the watch list.
  assert.ok(k.behind < -0.1); assert.equal(k.watch, true);
  // Missing a month: no actual T12, estimate falls back to plan and says so.
  const k2 = buildingKpis({ acquired_on: "2025-01-15", plan: SAMPLE, actuals: rows.slice(1) }, "2026-11");
  assert.equal(k2.t12.actual, null); assert.equal(k2.yoc_actual, null); assert.equal(k2.est_from, "plan");
  // Research is outside the fund.
  const f = fundDashboard([{ acquired_on: "2025-01-15", plan: SAMPLE, actuals: rows }, { status: "research", plan: SAMPLE, actuals: rows }], "2026-11");
  assert.equal(f.kpis.length, 1); close(f.cost_basis, 432000); assert.equal(f.watch.length, 1);
});

test("not bought yet: no cost basis, capital needed is equity plus renovation", () => {
  const k = buildingKpis({ plan: SAMPLE, actuals: [] }, "2026-11");
  assert.equal(k.cost_basis, null); assert.equal(k.value_created, null);
  close(k.capital_needed, 112000 + 50000);
});

import { actualMonth, planProblems, normalize } from "../public/calc.js";

test("a missing expense category is never counted as zero", () => {
  assert.equal(actualMonth({ month: "2026-01", rent_collected: 1000, taxes: 100 }), null);
  const full = { month: "2026-01", rent_collected: 1000, taxes: 100, insurance: 0, utilities: 0, management: 0, repairs: 0, other: 0 };
  close(actualMonth(full).noi, 900);
  const ys = actualYears([full, { month: "2026-02", rent_collected: 1000, taxes: 100 }]);
  assert.equal(ys[0].noi, null); assert.equal(ys[0].incomplete, true); assert.equal(ys[0].taxes, 200); assert.equal(ys[0].insurance, undefined);
  // Cash flow needs debt service and capex recorded too.
  assert.equal(actualYears([full])[0].cash_flow, null);
});

test("plan T12 needs a plan for all 12 months", () => {
  const k = buildingKpis({ plan: { ...SAMPLE, start_year: 2026 }, actuals: [] }, "2026-11");
  assert.equal(k.t12.plan, null); assert.equal(k.t12.plan_months, 11);
});

test("empty market rent falls back to today's rent", () => {
  const pf = proForma({ ...SAMPLE, units: [{ label: "1", rent: 1000, market_rent: 0 }], a: { ...SAMPLE.a, stabilized_year: 1, rent_growth: 0 } });
  close(pf.years[0].gross_rent, 12000);
});

test("loan with no amortization is interest-only, never a growing balance", () => {
  const s = loanSchedule({ amount: 100000, rate: 0.06, amort_years: 0, io_years: 0 }, 3);
  close(s[2].balance, 100000); close(s[0].debt_service, 6000);
});

test("plan problems block bad saves", () => {
  assert.deepEqual(planProblems(SAMPLE.a ? { ...SAMPLE, a: { ...SAMPLE.a, value_cap: 0.08 } } : SAMPLE), []);
  const bad = planProblems({ ...SAMPLE, a: { ...SAMPLE.a, exit_cap: 0 }, loan: { amount: 1000, rate: 0.05, amort_years: 0 }, purchase: { ...SAMPLE.purchase, renovation_year: 15 } });
  assert.ok(bad.some((x) => /Exit cap/.test(x))); assert.ok(bad.some((x) => /amortization/.test(x))); assert.ok(bad.some((x) => /Renovation year/.test(x)));
});

test("recorded loans: interest-only payment from rate, purchase vs later loans, amortizing balance", () => {
  close(loanMonthly({ interest_only: 1, rate: 12, balance: 100000 }), 1000);
  close(loanMonthly({ payment: 3000, freq: "quarter" }), 1000);
  assert.equal(loanMonthly({ interest_only: 0, rate: 5, balance: 100 }), null);
  const d = debtFromLoans([
    { original: 100000, balance: 100000, rate: 12, interest_only: 1, started: "2025-01-10", status: "active" },     // at purchase
    { original: 50000, balance: 50000, rate: 12, interest_only: 1, started: "2026-07-01", status: "active" },       // later: cash back in 2026
    { original: 9e9, balance: 9e9, rate: 1, interest_only: 1, started: "2025-01-01", status: "paid_off" }           // ignored
  ], 2025, 3, "2025-01-01");
  close(d.at_purchase, 100000); close(d.later[1], 50000);
  close(d.years[0].debt_service, 12000); close(d.years[1].debt_service, 12000 + 6 * 500); close(d.years[2].balance, 150000);
  const am = debtFromLoans([{ original: 100000, balance: 100000, balance_as_of: "2024-12-31", rate: 6, payment: 599.55, interest_only: 0, started: "2025-01-01" }], 2025, 1, "2025-01-01");
  assert.ok(am.years[0].balance < 100000 && am.years[0].balance > 98000);
});

test("pro forma uses recorded loans in place of the plan loan", () => {
  const pf = proForma({ ...SAMPLE, loan: { amount: 999999, rate: 0.05, amort_years: 30, io_years: 0 } }, { loans: [{ original: 100000, balance: 100000, rate: 12, interest_only: 1, started: `${SAMPLE.start_year}-01-01` }], acquired_on: `${SAMPLE.start_year}-01-01` });
  assert.equal(pf.metrics.debt_source, "loans"); close(pf.metrics.loan_amount, 100000); close(pf.years[0].debt_service, 12000);
});

test("fund series: cost from the purchase month, plan revenue, actual revenue only when recorded", async () => {
  const { fundSeries, monthsBetween } = await import("../public/calc.js");
  const b = { status: "stabilizing", acquired_on: "2025-03-10", purchase_price: 100000, plan: SAMPLE, actuals: [{ month: "2025-04", rent_collected: 1000, capex: 5000 }] };
  const s = fundSeries([b], monthsBetween("2025-01", "2025-06"), "2025-05");
  assert.equal(s[0].cost, null); close(s[2].cost, 100000); close(s[3].cost, 105000);
  close(s[3].rev_actual, 1000); assert.equal(s[4].rev_actual, null); assert.equal(s[5].rev_actual, null);
  assert.ok(s[3].rev_plan > 0); assert.equal(s[5].past, false);
});
