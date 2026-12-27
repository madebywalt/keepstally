// Keeps Tally pro forma engine. Pure functions, no I/O, pre-tax only.
// Every figure on a building page is calculated here from one plan object, so totals always agree.
//
// A plan:
// {
//   start_year: 2025,              // calendar year of plan year 1
//   hold_years: 10,
//   purchase: { price, closing_costs, renovation, renovation_year },
//   loan: { amount, rate, amort_years, io_years },        // amount 0 = no loan
//   units: [{ label, kind: "residential"|"commercial", beds, baths, sqft, rent, market_rent }],  // monthly rents
//   expenses: { taxes, insurance, water, sewer, garbage, gas, electric, other },                // owner-paid, per year, today's dollars
//   a: {                           // assumptions, decimals (0.05 = 5%)
//     rent_growth, tax_growth, insurance_growth, utility_growth,
//     vacancy, management, maintenance, capex_reserve,     // management, maintenance, capex reserve: share of collected rent (EGI)
//     stabilized_year,             // first plan year at market rent (in-place rent, grown, before it)
//     exit_cap, selling_costs, appreciation, sale_method   // sale_method "cap" | "higher"
//   }
// }

export const UTILITIES = ["water", "sewer", "garbage", "gas", "electric"];
export const EXPENSE_KEYS = ["taxes", "insurance", ...UTILITIES, "other"];
export const EXPENSE_LABELS = { taxes: "Property taxes", insurance: "Insurance", water: "Water", sewer: "Sewer", garbage: "Garbage", gas: "Gas", electric: "Electric", other: "Other" };

const n = (v) => (Number.isFinite(+v) ? +v : 0);
const sum = (xs) => xs.reduce((s, x) => s + n(x), 0);

// Default assumptions for every building; each building can change its own.
export const DEFAULT_ASSUMPTIONS = {
  rent_growth: 0.01, tax_growth: 0.01, insurance_growth: 0.01, utility_growth: 0.01,
  vacancy: 0.05, management: 0.10, maintenance: 0.10, capex_reserve: 0.05,
  stabilized_year: 1, exit_cap: 0.08, value_cap: 0.08, selling_costs: 0.08, appreciation: 0.03, sale_method: "cap"
};

export function emptyPlan(year = new Date().getFullYear()) {
  return {
    start_year: year, hold_years: 10,
    purchase: { price: 0, closing_costs: 0, renovation: 0, renovation_year: 1 },
    loan: { amount: 0, rate: 0, amort_years: 30, io_years: 0 },
    units: [],
    expenses: Object.fromEntries(EXPENSE_KEYS.map((k) => [k, 0])),
    a: {}            // only this building's own choices; everything else comes from the fund's defaults
  };
}
// Assumptions a fund sets for all its buildings (a building can still set its own).
export const FUND_DEFAULT_KEYS = ["rent_growth", "tax_growth", "insurance_growth", "utility_growth", "vacancy", "management", "maintenance", "capex_reserve", "exit_cap", "value_cap", "selling_costs", "appreciation"];

// Fill gaps so a half-entered plan still calculates.
// defaults: the fund's assumptions. Order: built-in defaults, then the fund's, then the building's own.
export function normalize(p, defaults) {
  const e = emptyPlan(p?.start_year);
  return {
    ...e, ...p,
    purchase: { ...e.purchase, ...(p?.purchase || {}) },
    loan: { ...e.loan, ...(p?.loan || {}) },
    units: (p?.units || []).map((u) => ({ label: "", kind: "residential", beds: 0, baths: 0, sqft: 0, rent: 0, market_rent: 0, ...u })),
    expenses: { ...e.expenses, ...(p?.expenses || {}) },
    a: { ...DEFAULT_ASSUMPTIONS, ...(defaults || {}), ...Object.fromEntries(Object.entries(p?.a || {}).filter(([, v]) => v !== null && v !== undefined && v !== "")) }
  };
}

// ---------- unit mix ----------
export function unitMix(plan) {
  const p = normalize(plan);
  const rows = p.units.map((u) => {
    const sqft = n(u.sqft), rent = n(u.rent), market = n(u.market_rent);
    return { ...u, psf: sqft ? rent / sqft : null, market_psf: sqft ? market / sqft : null, premium: market - rent };
  });
  const t = {
    units: rows.length,
    occupied: rows.filter((u) => n(u.rent) > 0).length,
    beds: sum(rows.map((u) => u.beds)), baths: sum(rows.map((u) => u.baths)), sqft: sum(rows.map((u) => u.sqft)),
    rent: sum(rows.map((u) => u.rent)), market_rent: sum(rows.map(stabilizedRent))
  };
  t.psf = t.sqft ? t.rent / t.sqft : null;
  t.market_psf = t.sqft ? t.market_rent / t.sqft : null;
  t.premium = t.market_rent - t.rent;
  return { rows, totals: t };
}

// ---------- loan ----------
export function monthlyPayment(amount, rate, years) {
  if (!amount || !years) return 0;
  const r = rate / 12, k = years * 12;
  return r ? (amount * r) / (1 - Math.pow(1 + r, -k)) : amount / k;
}
// Debt service and balance for each plan year 1..N (interest-only years first, then amortizing).
export function loanSchedule(loan, years) {
  const amt = n(loan.amount), rate = n(loan.rate), io = Math.max(0, Math.round(n(loan.io_years)));
  const out = []; let bal = amt;
  const pmt = monthlyPayment(amt, rate, n(loan.amort_years));
  for (let y = 1; y <= years; y++) {
    let paid = 0, interest = 0;
    for (let m = 0; m < 12; m++) {
      if (bal <= 0) break;
      const i = (bal * rate) / 12;
      if (y <= io || !pmt) { paid += i; interest += i; continue; }
      const prin = Math.min(bal, pmt - i);
      paid += i + prin; interest += i; bal -= prin;
    }
    out.push({ year: y, debt_service: paid, interest, principal: paid - interest, balance: Math.max(0, bal) });
  }
  return out;
}

// ---------- one year of operations ----------
// grossRent: scheduled rent for the year (before vacancy).
function operate(p, y, grossRent) {
  const a = p.a, g = (rate) => Math.pow(1 + n(rate), y - 1);
  const vacancy = grossRent * n(a.vacancy);
  const egi = grossRent - vacancy;
  const taxes = n(p.expenses.taxes) * g(a.tax_growth);
  const insurance = n(p.expenses.insurance) * g(a.insurance_growth);
  const utilities = sum(UTILITIES.map((k) => p.expenses[k])) * g(a.utility_growth);
  const other = n(p.expenses.other) * g(a.utility_growth);
  const management = egi * n(a.management);
  const maintenance = egi * n(a.maintenance);
  const opex = taxes + insurance + utilities + other + management + maintenance;
  return { gross_rent: grossRent, vacancy, egi, taxes, insurance, utilities, other, management, maintenance, opex, noi: egi - opex };
}

// Stabilized rent for a unit: its market rent, or today's rent when no market rent was entered.
export const stabilizedRent = (u) => (n(u.market_rent) > 0 ? n(u.market_rent) : n(u.rent));
function grossRentFor(p, y, mix) {
  const a = p.a, grow = Math.pow(1 + n(a.rent_growth), y - 1);
  const stab = Math.max(1, Math.round(n(a.stabilized_year) || 1));
  const base = y >= stab ? sum(mix.rows.map(stabilizedRent)) : mix.totals.rent;
  return base * 12 * grow;
}

// Problems that would make the plan's figures wrong. Saving is blocked while any remain.
export function planProblems(plan, defaults) {
  const p = normalize(plan, defaults), out = [];
  const N = Math.round(n(p.hold_years));
  if (!(N >= 1 && N <= 30)) out.push("Hold should be 1 to 30 years.");
  if (!(n(p.a.exit_cap) > 0)) out.push("Exit cap rate must be more than 0.");
  if (!(n(p.a.value_cap) > 0)) out.push("Cap rate for the value estimate must be more than 0.");
  if (n(p.loan.amount) > 0 && !(n(p.loan.rate) > 0)) out.push("Enter the loan's interest rate.");
  if (n(p.loan.amount) > 0 && !(n(p.loan.amort_years) > 0)) out.push("A loan needs an amortization of 1 year or more.");
  if (n(p.loan.amount) > 0 && n(p.loan.io_years) > N) out.push("Interest-only years can't be longer than the hold.");
  const ry = Math.round(n(p.purchase.renovation_year));
  if (n(p.purchase.renovation) > 0 && !(ry >= 1 && ry <= N)) out.push(`Renovation year should be 1 to ${N}.`);
  for (const k of ["vacancy", "management", "maintenance", "capex_reserve", "selling_costs"]) if (!(n(p.a[k]) >= 0 && n(p.a[k]) < 1)) out.push(`${k.replace(/_/g, " ")} should be 0% to 99%.`);
  for (const k of ["rent_growth", "tax_growth", "insurance_growth", "utility_growth", "appreciation"]) if (!(n(p.a[k]) > -0.5 && n(p.a[k]) < 1)) out.push(`${k.replace(/_/g, " ")} looks wrong.`);
  if (n(p.loan.rate) < 0 || n(p.loan.rate) >= 0.5) out.push("Interest rate should be 0% to 50%.");
  return out;
}

// ---------- recorded loans (the Loans tab) ----------
// Loan fields: rate is a percent (7.5), payment is per freq (month / quarter / year).
// A loan with no payment but interest-only, a rate and a balance pays balance × rate / 12 each month.
export const LOAN_FREQ = { month: 1, quarter: 3, year: 12 };
export function loanMonthly(l) {
  if (!l) return null;
  if (has(l.payment) && n(l.payment) > 0) return n(l.payment) / (LOAN_FREQ[l.freq] || 1);
  if (l.interest_only && n(l.rate) > 0 && n(l.balance) > 0) return (n(l.balance) * n(l.rate)) / 100 / 12;
  return null;
}
export const loanActive = (l) => !l.status || l.status === "active";
// Debt for plan years 1..N from recorded loans. Payments start the month a loan starts and are assumed to
// carry on until the sale (a maturity before then is flagged, not guessed at). Balances: interest-only stays
// flat; amortizing with a rate pays down from the recorded balance; amortizing with no rate stays flat (flagged).
export function debtFromLoans(loans, startYear, N, acquiredOn) {
  const ls = (loans || []).filter(loanActive);
  const years = Array.from({ length: N }, (_, i) => ({ year: i + 1, debt_service: 0, balance: 0 }));
  const notes = []; let atPurchase = 0; const later = new Array(N).fill(0);
  const cutoff = acquiredOn ? addMonths(String(acquiredOn).slice(0, 7), 3) : null;
  for (const l of ls) {
    const pm = loanMonthly(l), rate = n(l.rate) / 100, start = String(l.started || "").slice(0, 7);
    const amount = has(l.original) ? n(l.original) : n(l.balance);
    if (pm === null) notes.push(`${l.lender ? "A loan" : "A loan"} has no payment, or no rate for interest-only, so its debt service isn't counted.`);
    if (!l.interest_only && !(rate > 0)) notes.push("An amortizing loan has no rate, so its balance is kept flat to the sale.");
    if (l.maturity && +String(l.maturity).slice(0, 4) < startYear + N - 1) notes.push(`A loan matures ${String(l.maturity).slice(0, 7)}, before the sale; the plan keeps its payment until then.`);
    // Purchase financing (started by 3 months after purchase, or before the plan) lowers the equity put in;
    // a later loan (refinance, bridge) is cash back to equity in the year it starts.
    const yIdx = start ? +start.slice(0, 4) - startYear : 0;
    if (!start || yIdx < 0 || (cutoff && start <= cutoff)) atPurchase += amount; else if (yIdx < N) later[yIdx] += amount;
    let bal = has(l.balance) ? n(l.balance) : amount;
    for (let y = 0; y < N; y++) {
      for (let m = 1; m <= 12; m++) {
        const ym = `${startYear + y}-${String(m).padStart(2, "0")}`;
        if (start && ym < start) continue;
        if (pm !== null) {
          years[y].debt_service += pm;
          if (!l.interest_only && rate > 0 && (!l.balance_as_of || ym > String(l.balance_as_of).slice(0, 7))) bal = Math.max(0, bal - (pm - (bal * rate) / 12));
        }
      }
      if (!start || `${startYear + y}-12` >= start) years[y].balance += bal;
    }
  }
  return { years, at_purchase: atPurchase, later, notes: [...new Set(notes)], count: ls.length };
}

// ---------- the whole pro forma ----------
// opts.loans: the building's recorded loans. When there are any, they replace the plan's own loan entirely.
// opts.entry_value: the value the building went into the fund at. When set, the fund's numbers start from it
// (it replaces the price, with no closing costs); the plan's own price stays the purchase record.
export function proForma(plan, opts = {}) {
  const p = normalize(plan, opts.defaults);
  if (Number.isFinite(+opts.entry_value) && opts.entry_value !== null && opts.entry_value !== "") p.purchase = { ...p.purchase, price: +opts.entry_value, closing_costs: 0 };
  const N = Math.max(1, Math.min(30, Math.round(n(p.hold_years) || 10)));
  const mix = unitMix(p);
  const pu = p.purchase;
  const rec = (opts.loans || []).filter(loanActive).length ? debtFromLoans(opts.loans, n(p.start_year), N, opts.acquired_on) : null;
  const loan = rec ? rec.years : loanSchedule(p.loan, N);
  const loanAmount = rec ? rec.at_purchase : n(p.loan.amount);
  const equity = n(pu.price) + n(pu.closing_costs) - loanAmount;

  // Today (in-place rents, year-1 costs): the sheet's "Current" column.
  const current = operate(p, 1, mix.totals.rent * 12);

  const years = [];
  for (let y = 1; y <= N + 1; y++) {
    const op = operate(p, y, grossRentFor(p, y, mix));
    if (y === N + 1) { years.forward = op; break; }   // year after sale: sets the exit price
    const ds = loan[y - 1].debt_service;
    const reserve = op.egi * n(p.a.capex_reserve);
    const renovation = y === Math.round(n(pu.renovation_year) || 1) ? n(pu.renovation) : 0;
    const capex = reserve + renovation;
    const proceeds = rec ? rec.later[y - 1] : 0;   // a loan taken after purchase is cash back that year
    years.push({ year: y, calendar: n(p.start_year) + y - 1, ...op, debt_service: ds, capex_reserve: reserve, renovation, capex,
      loan_proceeds: proceeds, cash_flow: op.noi - ds - capex + proceeds, loan_balance: loan[y - 1].balance });
  }
  const forward = years.forward; delete years.forward;

  // Exit at the end of the last plan year.
  const last = years[N - 1];
  const capValue = n(p.a.exit_cap) ? forward.noi / n(p.a.exit_cap) : 0;
  const apprValue = n(pu.price) * Math.pow(1 + n(p.a.appreciation), N);
  const salePrice = p.a.sale_method === "higher" ? Math.max(capValue, apprValue) : capValue;
  const sellingCosts = salePrice * n(p.a.selling_costs);
  const netProceeds = salePrice - sellingCosts - last.loan_balance;
  const exit = { year: N, calendar: last.calendar, forward_noi: forward.noi, cap_value: capValue, appreciated_value: apprValue,
    method: p.a.sale_method === "higher" ? "higher" : "cap", sale_price: salePrice, selling_costs: sellingCosts,
    loan_balance: last.loan_balance, net_proceeds: netProceeds };

  // Cash flows to equity: year 0 is the purchase.
  const flows = [-equity, ...years.map((y, i) => y.cash_flow + (i === N - 1 ? netProceeds : 0))];
  const invested = sum(flows.filter((f) => f < 0).map((f) => -f));
  const returned = sum(flows.filter((f) => f > 0));
  const stab = Math.min(N, Math.max(1, Math.round(n(p.a.stabilized_year) || 1)));
  const allIn = n(pu.price) + n(pu.closing_costs) + n(pu.renovation);
  const y1 = years[0], ys = years[stab - 1];

  const metrics = {
    total_cost: allIn, equity, loan_amount: loanAmount, debt_source: rec ? "loans" : "plan", debt_notes: rec ? rec.notes : [],
    current_cap: n(pu.price) ? current.noi / n(pu.price) : null,
    yield_on_cost: allIn ? ys.noi / allIn : null,
    cash_on_cash: equity > 0 ? ys.cash_flow / equity : null,
    dscr: ys.debt_service ? ys.noi / ys.debt_service : null,
    irr: irr(flows), equity_multiple: invested ? returned / invested : null,
    profit: sum(flows), stabilized_year: stab, value_at_exit_cap: n(p.a.exit_cap) ? ys.noi / n(p.a.exit_cap) : null
  };

  const totals = {};
  for (const k of ["gross_rent", "vacancy", "egi", "taxes", "insurance", "utilities", "other", "management", "maintenance", "opex", "noi", "debt_service", "capex", "cash_flow"])
    totals[k] = sum(years.map((y) => y[k]));

  return { plan: p, mix, current, stabilized: ys, year1: y1, years, totals, exit, flows, metrics };
}

// ---------- IRR (annual) ----------
export function irr(flows) {
  if (!flows.some((f) => f < 0) || !flows.some((f) => f > 0)) return null;
  const npv = (r) => flows.reduce((s, f, t) => s + f / Math.pow(1 + r, t), 0);
  let lo = -0.99, hi = 10, flo = npv(lo), fhi = npv(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2, fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

// ---------- actuals ----------
// Monthly actual rows (one per building per month), from any source (manual, CSV, Keeps House):
// { month: "YYYY-MM", rent_charged, rent_collected, taxes, insurance, utilities, management, repairs, other,
//   debt_service, capex, units_leased, units_total, source }
export const ACTUAL_EXPENSES = ["taxes", "insurance", "utilities", "management", "repairs", "other"];
export const ACTUAL_LABELS = { taxes: "Property taxes", insurance: "Insurance", utilities: "Utilities", management: "Property management", repairs: "Repairs and maintenance", other: "Other" };

const has = (v) => v !== null && v !== undefined && v !== "";

// Roll monthly rows up to calendar years. Only fields that were actually recorded count; a year
// with fewer than 12 months is marked partial and never compared to a full plan year as if complete.
export function actualYears(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const yr = +String(r.month).slice(0, 4); if (!yr) continue;
    if (!by.has(yr)) by.set(yr, { calendar: yr, months: new Set(), fields: {}, count: {}, complete: 0, cf: 0, noi: 0, opex: 0, cash: 0 });
    const Y = by.get(yr); Y.months.add(String(r.month).slice(0, 7));
    for (const k of ["rent_charged", "rent_collected", "other_income", ...ACTUAL_EXPENSES, "debt_service", "capex"]) {
      if (!has(r[k])) continue;
      Y.fields[k] = (Y.fields[k] || 0) + n(r[k]); Y.count[k] = (Y.count[k] || 0) + 1;
    }
    const m = actualMonth(r);
    if (m) { Y.complete++; Y.noi += m.noi; Y.opex += m.opex; if (has(r.debt_service) && has(r.capex)) { Y.cf++; Y.cash += m.noi - n(r.debt_service) - n(r.capex); } }
    if (has(r.units_leased) && has(r.units_total) && n(r.units_total) > 0) {
      Y.occ = Y.occ || { leased: 0, total: 0 };
      Y.occ.leased += n(r.units_leased); Y.occ.total += n(r.units_total);
    }
  }
  return [...by.values()].sort((a, b) => a.calendar - b.calendar).map((Y) => {
    const months = Y.months.size, allComplete = Y.complete === months;
    // A field's yearly total counts only when it was recorded in every month of the year that has an entry.
    const f = Object.fromEntries(Object.entries(Y.fields).filter(([k]) => Y.count[k] === months));
    return { calendar: Y.calendar, months, partial: months < 12, ...f,
      complete_months: Y.complete, incomplete: !allComplete,
      opex: allComplete ? Y.opex : null, noi: allComplete ? Y.noi : null, cash_flow: allComplete && Y.cf === months ? Y.cash : null,
      occupancy: Y.occ ? Y.occ.leased / Y.occ.total : null };
  });
}

// Plan next to actual for the plan years that have actuals. Variance only for complete years.
export function planVsActual(pf, rows) {
  const act = new Map(actualYears(rows).map((y) => [y.calendar, y]));
  return pf.years.map((y) => {
    const A = act.get(y.calendar) || null;
    const v = (planVal, actVal) => (A && !A.partial && actVal !== null && actVal !== undefined ? actVal - planVal : null);
    return { calendar: y.calendar, year: y.year, plan: y, actual: A,
      var: A ? { egi: v(y.egi, has(A.rent_collected) ? n(A.rent_collected) + n(A.other_income) : null), opex: v(y.opex, A.opex), noi: v(y.noi, A.noi), cash_flow: v(y.cash_flow, A.cash_flow) } : null };
  });
}

// ---------- months, trailing 12, fund-manager numbers ----------
export const addMonths = (ym, k) => { let y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + k; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return `${y}-${String(m + 1).padStart(2, "0")}`; };
export const last12 = (endYm) => Array.from({ length: 12 }, (_, i) => addMonths(endYm, i - 11));

// Plan for one calendar month: that plan year's figures / 12. Null outside the plan.
export function planMonth(pf, ym) {
  const y = pf.years.find((x) => x.calendar === +ym.slice(0, 4));
  if (!y) return null;
  const o = {}; for (const k of ["egi", "taxes", "insurance", "utilities", "other", "management", "maintenance", "opex", "noi", "debt_service", "capex", "cash_flow"]) o[k] = y[k] / 12;
  o.repairs = o.maintenance; return o;
}
// Actual NOI for one monthly row, only when rent collected and every expense category were recorded.
export function actualMonth(r) {
  if (!r || !has(r.rent_collected)) return null;
  if (!ACTUAL_EXPENSES.every((k) => has(r[k]))) return null;   // a missing category is never counted as zero
  const opex = sum(ACTUAL_EXPENSES.map((k) => r[k]));
  const egi = n(r.rent_collected) + (has(r.other_income) ? n(r.other_income) : 0);   // other income is optional
  return { egi, opex, noi: egi - opex };
}

// Everything the fund dashboard and the building header need for one building.
// endYm: last full month. Actual figures come only from recorded months; nothing is filled in or annualized.
export function buildingKpis(b, endYm) {
  const pf = b.plan ? proForma(b.plan, { loans: b.loans, acquired_on: b.acquired_on, defaults: b.defaults, entry_value: b.contributed_value }) : null;
  const rows = b.actuals || [];
  const byM = new Map(rows.map((r) => [String(r.month).slice(0, 7), r]));
  const months = last12(endYm).map((ym) => ({ ym, plan: pf ? planMonth(pf, ym) : null, actual: actualMonth(byM.get(ym)) }));
  const both = months.filter((m) => m.plan && m.actual);
  const t12 = {
    plan: months.every((m) => m.plan) ? sum(months.map((m) => m.plan.noi)) : null,
    plan_months: months.filter((m) => m.plan).length,
    actual: months.every((m) => m.actual) ? sum(months.map((m) => m.actual.noi)) : null,      // a full 12 recorded months only
    act_months: months.filter((m) => m.actual).length,
    matched_plan: sum(both.map((m) => m.plan.noi)), matched_actual: sum(both.map((m) => m.actual.noi)), matched: both.length
  };
  const capexSpent = sum(rows.map((r) => r.capex));
  const price = pf ? n(pf.plan.purchase.price) + n(pf.plan.purchase.closing_costs) : 0;
  const bought = !!b.acquired_on;
  const costBasis = pf && bought ? price + capexSpent : null;          // purchase (with closing) + renovation spent; none until bought
  const cap = pf ? n(pf.plan.a.value_cap) || 0.08 : 0.08;
  const target = pf ? pf.metrics.yield_on_cost : null;
  const yocActual = t12.actual !== null && costBasis ? t12.actual / costBasis : null;
  const valueFrom = t12.actual !== null ? "actual" : pf ? "plan" : null;
  const estValue = valueFrom === "actual" ? t12.actual / cap : valueFrom === "plan" ? pf.stabilized.noi / cap : null;
  // Behind plan on NOI: compares only months with both plan and actual, and needs 3 or more of them.
  const behind = t12.matched >= 3 && t12.matched_plan > 0 ? (t12.matched_actual - t12.matched_plan) / t12.matched_plan : null;
  return {
    b, pf, months, t12, cost_basis: costBasis, capex_spent: capexSpent, value_cap: cap,
    yoc_actual: yocActual, yoc_target: target, est_value: estValue, est_from: valueFrom,
    value_created: estValue !== null && costBasis !== null ? estValue - costBasis : null,
    // Bought: planned renovation not yet spent. Not bought: the equity and renovation the plan needs.
    capital_needed: !pf ? null : bought ? Math.max(0, n(pf.plan.purchase.renovation) - capexSpent) : pf.metrics.equity + n(pf.plan.purchase.renovation),
    bought,
    behind, watch: behind !== null && behind < -0.10
  };
}

export function fundDashboard(all, endYm) {
  const counted = all.filter(inFundTotals);
  const ks = counted.map((b) => buildingKpis(b, endYm));
  const full = ks.filter((k) => k.t12.actual !== null);
  const months = last12(endYm).map((ym, i) => {
    // Plan and actual cover the same buildings: those with a complete entry for the month.
    const a = ks.filter((k) => k.months[i].actual && k.months[i].plan);
    return { ym, plan: a.length ? sum(a.map((k) => k.months[i].plan.noi)) : null, actual: a.length ? sum(a.map((k) => k.months[i].actual.noi)) : null,
      actual_buildings: a.length, buildings: ks.filter((k) => k.months[i].plan).length };
  });
  return {
    kpis: ks, months,
    noi_plan: sum(ks.map((k) => k.t12.plan)), building_months: sum(ks.map((k) => k.t12.matched)), plan_building_months: sum(ks.map((k) => k.t12.plan_months)), noi_actual: sum(ks.map((k) => k.t12.matched_actual)), noi_plan_matched: sum(ks.map((k) => k.t12.matched_plan)),
    full_buildings: full.length,
    yoc_actual: sum(full.map((k) => k.cost_basis)) ? sum(full.map((k) => k.t12.actual)) / sum(full.map((k) => k.cost_basis)) : null,
    yoc_target: sum(ks.map((k) => k.pf?.metrics.total_cost)) ? sum(ks.map((k) => k.pf?.stabilized.noi)) / sum(ks.map((k) => k.pf?.metrics.total_cost)) : null,
    cost_basis: sum(ks.map((k) => k.cost_basis)),
    est_value: sum(ks.map((k) => k.est_value)), from_plan: ks.filter((k) => k.est_from === "plan").length,
    value_created: sum(ks.map((k) => k.value_created)),
    units: sum(ks.map((k) => k.pf?.mix.totals.units)),
    watch: ks.filter((k) => k.watch)
  };
}

// ---------- building status ----------
export const STATUSES = [
  { id: "research", label: "Research" },
  { id: "pending", label: "Pending Acquisition" },
  { id: "planning", label: "Planning" },
  { id: "in_development", label: "In Development" },
  { id: "stabilizing", label: "Stabilizing" },
  { id: "leased_nnn", label: "Leased NNN" }
];
export const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || STATUSES.find((s) => s.id === "planning")).label;
// Research and Pending Acquisition buildings are shown in their own groups and left out of every fund total.
export const OUTSIDE = ["pending", "research"];
export const inFundTotals = (b) => !OUTSIDE.includes(b.status);

// ---------- fund roll-up ----------
export function fundRollup(all, year) {
  const buildings = all.filter(inFundTotals);
  const rows = buildings.map((b) => {
    const pf = b.plan ? proForma(b.plan, { loans: b.loans, acquired_on: b.acquired_on, defaults: b.defaults, entry_value: b.contributed_value }) : null;
    const pY = pf ? pf.years.find((y) => y.calendar === year) || null : null;
    const aY = actualYears(b.actuals).find((y) => y.calendar === year) || null;
    return { b, pf, plan: pY, actual: aY };
  });
  const t = (pick) => sum(rows.map(pick).filter((v) => v !== null && v !== undefined));
  return {
    rows,
    totals: {
      units: t((r) => (r.pf ? r.pf.mix.totals.units : 0)),
      plan_egi: t((r) => r.plan?.egi), plan_noi: t((r) => r.plan?.noi), plan_cash: t((r) => r.plan?.cash_flow),
      act_collected: t((r) => r.actual?.rent_collected), act_noi: t((r) => r.actual?.noi),
      equity: t((r) => r.pf?.metrics.equity), cost: t((r) => r.pf?.metrics.total_cost)
    }
  };
}

// ---------- fund growth, month by month ----------
// For each month: assets (cost basis), estimated value, revenue and NOI, actual and planned, plus yield on cost.
// Actual figures come only from recorded months (up to nowYm); planned figures come from each pro forma.
// Cost basis = contributed value (else purchase price, else plan price) + capex entered, from the purchase month.
// After today, planned renovation not yet spent is added in its plan year. Estimated value = that year's planned NOI
// at the building's value cap once the plan says it's stabilized; before that, cost basis. Estimates are never actuals.
export function fundSeries(all, months, nowYm) {
  const bs = (all || []).filter(inFundTotals).map((b) => {
    const pf = b.plan ? proForma(b.plan, { loans: b.loans, acquired_on: b.acquired_on, defaults: b.defaults, entry_value: b.contributed_value }) : null;
    const rows = (b.actuals || []).slice().sort((x, y) => (x.month < y.month ? -1 : 1));
    const basis = has(b.contributed_value) ? n(b.contributed_value) : has(b.purchase_price) ? n(b.purchase_price) : pf ? n(pf.plan.purchase.price) : 0;
    return { b, pf, rows, byM: new Map(rows.map((r) => [String(r.month).slice(0, 7), r])), basis, from: b.acquired_on ? String(b.acquired_on).slice(0, 7) : null };
  });
  return months.map((ym) => {
    const past = ym <= nowYm, yr = +ym.slice(0, 4);
    let cost = 0, value = 0, owned = 0, revA = null, revP = null, noiA = null, noiP = null, recA = 0;
    for (const x of bs) {
      if (!x.from || x.from > ym) continue;      // not owned yet (or never bought)
      owned++;
      const capexTo = (end) => x.rows.filter((r) => String(r.month).slice(0, 7) <= end && has(r.capex)).reduce((t, r) => t + n(r.capex), 0);
      let capex = capexTo(past ? ym : nowYm);
      if (!past && x.pf) {
        const ry = n(x.pf.plan.start_year) + Math.round(n(x.pf.plan.purchase.renovation_year) || 1) - 1;
        if (yr >= ry) capex = Math.max(capex, n(x.pf.plan.purchase.renovation));
      }
      const c = x.basis + capex; cost += c;
      const py = x.pf ? x.pf.years.find((y) => y.calendar === yr) : null;
      const stab = x.pf ? n(x.pf.plan.start_year) + x.pf.metrics.stabilized_year - 1 : Infinity;
      value += py && yr >= stab && n(x.pf.plan.a.value_cap) > 0 && py.noi > 0 ? py.noi / n(x.pf.plan.a.value_cap) : c;
      const pm = x.pf ? planMonth(x.pf, ym) : null;
      if (pm) { revP = (revP || 0) + pm.egi; noiP = (noiP || 0) + pm.noi; }
      if (past) {
        const r = x.byM.get(ym);
        if (r && has(r.rent_collected)) { revA = (revA || 0) + n(r.rent_collected) + (has(r.other_income) ? n(r.other_income) : 0); recA++; }
        const am = actualMonth(r);
        if (am) noiA = (noiA || 0) + am.noi;
      }
    }
    return { ym, past, owned, cost: owned ? cost : null, value: owned ? value : null, rev_actual: revA, rev_plan: revP, rev_recorded: recA,
      noi_actual: noiA, noi_plan: noiP, yoc_plan: noiP !== null && cost > 0 ? (noiP * 12) / cost : null };
  });
}
export const monthsBetween = (a, b) => { const out = []; for (let m = a; m <= b; m = addMonths(m, 1)) out.push(m); return out; };
