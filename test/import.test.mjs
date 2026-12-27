// The importer against the made-up SAMPLE sheet in samples/. npm test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { planFromWorkbook } from "../public/import-sheet.js";
import { proForma, planProblems } from "../public/calc.js";

// Load the vendored browser build the way the page does: as a plain script that defines XLSX.
const ctx = vm.createContext({ Uint8Array, ArrayBuffer, DataView, TextDecoder, TextEncoder, Date, Math, console });
vm.runInContext(readFileSync(new URL("../public/vendor/xlsx.mini.min.js", import.meta.url), "utf8") + ";globalThis.XLSX = XLSX;", ctx);
const XLSX = ctx.XLSX;
const wb = XLSX.read(new Uint8Array(readFileSync(new URL("../samples/sample-pro-forma.xlsx", import.meta.url))), { type: "array", cellDates: true });

test("reads the sample sheet into a plan", () => {
  const { plan, name, read, check } = planFromWorkbook(XLSX, wb);
  assert.match(name, /SAMPLE/);
  assert.equal(plan.purchase.price, 250000); assert.equal(plan.purchase.closing_costs, 7500); assert.equal(plan.loan.amount, 175000);
  assert.equal(plan.units.length, 4);
  assert.deepEqual(plan.units[0], { label: "C1", kind: "commercial", beds: 0, baths: 0, sqft: 900, rent: 1200, market_rent: 1500 });
  assert.equal(plan.units[2].rent, 0);
  assert.equal(plan.expenses.insurance, 1800); assert.equal(plan.expenses.taxes, 3840); assert.equal(plan.expenses.other, 0);
  assert.equal(plan.a.exit_cap, 0.08); assert.equal(plan.a.rent_growth, 0.02); assert.equal(plan.a.vacancy, 0.05); assert.equal(plan.a.management, 0.1);
  assert.equal(plan.hold_years, 10); assert.equal(plan.start_year, 2026); assert.equal(plan.purchase.renovation, 40000);
  assert.ok(read.length > 10);
  assert.ok(check.some((c) => /Loan rate/.test(c))); assert.ok(check.some((c) => /vacancy rate and a vacancy reserve/.test(c)));
  // A loan with no term is flagged before saving; once a term is entered the plan calculates.
  assert.ok(planProblems(plan).some((p) => /amortization/.test(p))); assert.ok(planProblems(plan).some((p) => /interest rate/.test(p)));
  plan.loan.rate = 0.07; plan.loan.amort_years = 30;
  assert.deepEqual(planProblems(plan), []);
  assert.equal(proForma(plan).years.length, 10);
});

test("a workbook that isn't a pro forma says so", () => {
  const other = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(other, XLSX.utils.aoa_to_sheet([["hello"]]), "Sheet1");
  const r = planFromWorkbook(XLSX, other);
  assert.equal(r.plan, null); assert.match(r.check[0], /doesn't look like/);
});
