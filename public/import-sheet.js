// Reads an underwriting pro forma sheet (the Summary / Income & Expenses / Cash Flow / Exit Strategy /
// Assumptions layout) into a Keeps Tally plan. Values are found by their labels, not fixed cells, so
// small layout shifts still work. Nothing is saved here: the result fills the Assumptions form for review.
// Pre-tax only: the sheet's tax, depreciation and exit-tax figures are ignored.
import { emptyPlan, DEFAULT_ASSUMPTIONS } from "./calc.js";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9#$%/]+/g, " ").trim();
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// A small view of a worksheet: cells by row and column (0-based), values as parsed.
function grid(XLSX, ws) {
  const out = [];
  if (!ws || !ws["!ref"]) return out;
  const r = XLSX.utils.decode_range(ws["!ref"]);
  for (let R = r.s.r; R <= r.e.r; R++) {
    const row = [];
    for (let C = r.s.c; C <= r.e.c; C++) { const c = ws[XLSX.utils.encode_cell({ r: R, c: C })]; row[C] = c ? c.v : undefined; }
    out[R] = row;
  }
  return out;
}
const sheetBy = (wb, name) => wb.SheetNames.find((n) => norm(n) === norm(name)) || wb.SheetNames.find((n) => norm(n).includes(norm(name)));

// First cell whose text matches the label; returns [row, col].
function findLabel(g, label, { exact = true, after } = {}) {
  const L = norm(label);
  for (let R = 0; R < g.length; R++) for (let C = 0; C < (g[R] || []).length; C++) {
    if (after && (R < after[0] || (R === after[0] && C <= after[1]))) continue;
    const t = norm(g[R]?.[C]); if (!t) continue;
    if (exact ? t === L : t.startsWith(L)) return [R, C];
  }
  return null;
}
// The first number to the right of a label, within a few columns.
function valueRight(g, at, span = 4) {
  if (!at) return undefined;
  for (let C = at[1] + 1; C <= at[1] + span; C++) { const v = g[at[0]]?.[C]; if (isNum(v)) return v; if (v === "-" || v === "–") return 0; }
  return undefined;
}

export function planFromWorkbook(XLSX, wb) {
  const plan = emptyPlan(new Date().getFullYear());
  const read = [], check = [];
  const note = (label, value) => read.push({ label, value });
  const G = (name) => { const n = sheetBy(wb, name); return n ? grid(XLSX, wb.Sheets[n]) : null; };

  const sum = G("Summary"), ie = G("Income & Expenses"), cf = G("Cash Flow"), ex = G("Exit Strategy"), as = G("Assumptions");
  if (!sum && !ie && !as) return { plan: null, name: "", read, check: ["This doesn't look like a pro forma sheet: no Summary, Income & Expenses or Assumptions tab."] };
  const name = sum ? String(sum[0]?.find((v) => typeof v === "string" && v.trim()) || "").trim() : "";

  // Summary: purchase, loan, closing.
  const num = (g, label, set, show) => { const v = g ? valueRight(g, findLabel(g, label)) : undefined; if (isNum(v)) { set(v); note(show || label, v); return true; } return false; };
  if (sum) {
    num(sum, "Purchase Price", (v) => (plan.purchase.price = v));
    num(sum, "Loan Amount", (v) => (plan.loan.amount = v));
    num(sum, "Closing Cost", (v) => (plan.purchase.closing_costs = v), "Closing costs");
  }
  if (plan.loan.amount > 0) { plan.loan.rate = 0; plan.loan.amort_years = 0; check.push("Loan rate, amortization and interest-only years aren't in the sheet. Enter them under Loan before saving."); }

  // Unit mix: the table under "Unit #", until the Total row.
  if (ie) {
    const h = findLabel(ie, "Unit #");
    if (h) {
      const cols = {}; const hdr = ie[h[0]] || [];
      hdr.forEach((v, C) => { const t = norm(v); if (t === "unit #") cols.label = C; else if (t === "# beds") cols.beds = C; else if (t === "# baths") cols.baths = C; else if (t === "sqft") cols.sqft = C; else if (t === "rent") cols.rent = C; else if (t === "market rent") cols.market = C; });
      for (let R = h[0] + 1; R < ie.length; R++) {
        const lab = ie[R]?.[cols.label];
        if (norm(lab) === "total") break;
        if (lab === undefined || lab === null || String(lab).trim() === "") continue;
        const n = (C) => (isNum(ie[R]?.[C]) ? ie[R][C] : 0);
        const commercial = /^c\d+$/i.test(String(lab).trim()) || (!isNum(ie[R]?.[cols.beds]) && n(cols.sqft) > 0 && /-/.test(String(ie[R]?.[cols.beds] ?? "")));
        plan.units.push({ label: String(lab).trim(), kind: commercial ? "commercial" : "residential", beds: n(cols.beds), baths: n(cols.baths), sqft: n(cols.sqft), rent: n(cols.rent), market_rent: n(cols.market) });
      }
      note("Units", plan.units.length);
      if (plan.units.some((u) => u.sqft > 0 && u.sqft <= 100)) check.push("Some units have 100 sq ft or less. Check the square feet.");
      if (plan.units.some((u) => u.kind === "commercial")) check.push(`Units marked commercial: ${plan.units.filter((u) => u.kind === "commercial").map((u) => u.label).join(", ")}. Check that's right.`);
    } else check.push("No unit mix found (looked for a \"Unit #\" column).");

    // Owner-paid expenses: the /yr column of the Owners Paid Expenses table.
    const t = findLabel(ie, "Owners Paid Expenses");
    if (t) {
      const yrCol = (ie[t[0]] || []).findIndex((v) => norm(v) === "/yr");
      const moCol = (ie[t[0]] || []).findIndex((v) => norm(v) === "/mo");
      const map = { insurance: "insurance", water: "water", sewer: "sewer", garbage: "garbage", gas: "gas", electric: "electric", other: "other", taxes: "taxes" };
      for (let R = t[0] + 1; R < ie.length; R++) {
        const k = map[norm(ie[R]?.[t[1]])]; if (norm(ie[R]?.[t[1]]) === "total") break; if (!k) continue;
        const y = ie[R]?.[yrCol], m = ie[R]?.[moCol];
        const v = isNum(y) ? y : isNum(m) ? m * 12 : y === "-" || m === "-" ? 0 : undefined;
        if (isNum(v)) { plan.expenses[k] = Math.round(v * 100) / 100; note(`${k[0].toUpperCase()}${k.slice(1)}, per year`, plan.expenses[k]); }
      }
      check.push("Mortgage, property management, maintenance and vacancy rows in the expenses table were skipped: the loan and the percentages below cover them.");
    }
  }

  // Assumptions (decimals: 8% reads as 0.08).
  if (as) {
    const A = plan.a;
    num(as, "Cap Rate", (v) => { A.exit_cap = v; A.value_cap = v; }, "Cap rate (exit and estimate)");
    num(as, "Rental Increase", (v) => (A.rent_growth = v), "Rent growth");
    num(as, "Tax Increase", (v) => (A.tax_growth = v), "Tax growth");
    num(as, "Insurance Increase", (v) => (A.insurance_growth = v), "Insurance growth");
    num(as, "Utility Increase", (v) => (A.utility_growth = v), "Utility growth");
    num(as, "Selling Cost", (v) => (A.selling_costs = v), "Selling costs");
    num(as, "Property Management", (v) => (A.management = v), "Property management");
    num(as, "Maintenance Reserve", (v) => (A.maintenance = v), "Maintenance");
    num(as, "Appreciation Rate", (v) => (A.appreciation = v), "Appreciation");
    num(as, "CapEx Reserve", (v) => (A.capex_reserve = v), "Capex reserve");
    const rate = valueRight(as, findLabel(as, "Vacancy Rate")), reserve = valueRight(as, findLabel(as, "Vacancy Reserve"));
    if (isNum(rate) || isNum(reserve)) {
      A.vacancy = isNum(rate) ? rate : reserve; note("Vacancy", A.vacancy);
      if (isNum(rate) && isNum(reserve) && rate > 0 && reserve > 0) check.push("The sheet has both a vacancy rate and a vacancy reserve. Keeps Tally counts vacancy once, as lost rent.");
    }
  }
  for (const k of Object.keys(DEFAULT_ASSUMPTIONS)) if (plan.a[k] === undefined) plan.a[k] = DEFAULT_ASSUMPTIONS[k];

  // Hold, start year and first-year capex.
  if (ex) num(ex, "Holding Period", (v) => (plan.hold_years = Math.round(v)), "Hold, years");
  if (cf) {
    const yr = findLabel(cf, "Year No");
    const y1 = yr ? (cf[yr[0]] || []).findIndex((v, C) => C > yr[1] && v === 1) : -1;
    const ye = findLabel(cf, "Year Ending");
    if (ye && y1 > 0) {
      const v = cf[ye[0]]?.[y1];
      const year = v instanceof Date ? v.getFullYear() : isNum(v) && v > 20000 ? new Date(Math.round((v - 25569) * 864e5)).getUTCFullYear() : +((String(v).match(/(19|20)\d{2}/) || [])[0]);
      if (year) { plan.start_year = year; note("First plan year", year); }
    }
    const capex = findLabel(cf, "Capital Expenditures", { exact: false });
    if (capex && y1 > 0 && isNum(cf[capex[0]]?.[y1]) && cf[capex[0]][y1] > 0) {
      plan.purchase.renovation = cf[capex[0]][y1]; plan.purchase.renovation_year = 1;
      note("Renovation, year 1 (from the capex row)", plan.purchase.renovation);
      check.push("Renovation was taken from year 1 of the capex row. Check it's the renovation budget, not a reserve.");
    }
  }
  plan.a.stabilized_year = 1;
  check.push("The sheet's year 1 uses market rents, so market rent starts in plan year 1. Change it under Operations if rents ramp up.");
  return { plan, name, read, check };
}

// Browser: load the vendored SheetJS reader on first use (same-origin, so the page's CSP allows it).
let loading = null;
export function loadXLSX() {
  if (globalThis.XLSX) return Promise.resolve(globalThis.XLSX);
  return (loading ??= new Promise((ok, fail) => {
    const s = document.createElement("script"); s.src = "vendor/xlsx.mini.min.js";
    s.onload = () => ok(globalThis.XLSX); s.onerror = () => fail(new Error("Couldn't load the spreadsheet reader."));
    document.head.append(s);
  }));
}
export async function readPlanFile(file) {
  if (file.size > 5e6) throw new Error("That file is over 5 MB. A pro forma sheet should be much smaller.");
  const XLSX = await loadXLSX();
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: true });
  return planFromWorkbook(XLSX, wb);
}
