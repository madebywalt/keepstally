// SAMPLE DATA. Every name and number here is made up, for the demo and for testing.
// Real funds, buildings and figures live only in the private database, never in this repo.

const plan = (o) => o;
const sampleFund = { id: "sample-fund", name: "Sample Fund I", entity: "Sample Fund I LLC (SAMPLE)", started_on: "2025-01-01", notes: "SAMPLE" };
// Gap 8: a second made-up fund with its own classes and steps (one investor class with a preferred return, then a split).
const sampleFund2 = { id: "sample-fund-2", name: "Sample Fund II", entity: "Sample Fund II LLC (SAMPLE)", started_on: "2026-03-01", notes: "SAMPLE" };
const fund_classes = [
  ...[["A", "Class A", "preferred"], ["A+", "Class A+", "preferred"], ["B", "Class B", "common"], ["GP", "GP", "gp"]].map(([code, name, kind], i) => ({ fund_id: "sample-fund", code, name, kind, sort: i + 1 })),
  { fund_id: "sample-fund-2", code: "LP", name: "Investors", kind: "preferred", sort: 1 }, { fund_id: "sample-fund-2", code: "GP", name: "GP", kind: "gp", sort: 2 },
];
const sampleTerms2 = { version: 2, source: "SAMPLE operating agreement (made up)", unit_price: 1000, fy_end: "12-31",
  classes: [{ code: "LP", name: "Investors", kind: "preferred", pref_rate: 0.07, pref_compound: false, pref_schedule: "gp" }, { code: "GP", name: "GP", kind: "gp" }],
  tiers: [{ type: "pref", classes: ["LP"] }, { type: "capital", classes: ["LP"] }, { type: "hold", classes: ["LP"] }, { type: "split", classes: ["LP"], lp_share: 0.6, until_irr: null }] };

const buildings = [
  {
    id: "sample-maple", fund_id: "sample-fund", name: "Maple Row", address: "12 Sample St (SAMPLE)", status: "stabilizing", acquired_on: "2025-01-15", sqft: 5400, sort: 1,
    source_label: "SAMPLE pro forma (made up)", source_url: "", plan_as_of: "2025-01-10",
    plan: plan({
      start_year: 2025, hold_years: 10,
      purchase: { price: 420000, closing_costs: 12600, renovation: 60000, renovation_year: 1 },
      loan: { amount: 294000, rate: 0.0725, amort_years: 30, io_years: 0 },
      units: [
        { label: "1", beds: 2, baths: 1, sqft: 850, rent: 950, market_rent: 1250 },
        { label: "2", beds: 2, baths: 1, sqft: 850, rent: 1000, market_rent: 1250 },
        { label: "3", beds: 2, baths: 1, sqft: 900, rent: 0, market_rent: 1300 },
        { label: "4", beds: 1, baths: 1, sqft: 650, rent: 825, market_rent: 1050 },
        { label: "5", beds: 1, baths: 1, sqft: 650, rent: 850, market_rent: 1050 },
        { label: "6", beds: 3, baths: 2, sqft: 1500, rent: 1400, market_rent: 1750 }
      ],
      expenses: { taxes: 7200, insurance: 3600, water: 3000, sewer: 1800, garbage: 900, gas: 1500, electric: 1200, other: 600 },
      a: { rent_growth: 0.03, tax_growth: 0.02, insurance_growth: 0.05, utility_growth: 0.03, vacancy: 0.05, management: 0.08, maintenance: 0.06,
        capex_reserve: 0.03, stabilized_year: 2, exit_cap: 0.08, selling_costs: 0.075, appreciation: 0.03, sale_method: "cap" }
    })
  },
  {
    id: "sample-corner", fund_id: "sample-fund", name: "Corner Block", status: "leased_nnn", acquired_on: "2025-03-01", sqft: 3200, sort: 2,
    source_label: "SAMPLE pro forma (made up)", source_url: "", plan_as_of: "2025-02-20",
    plan: plan({
      start_year: 2025, hold_years: 10,
      purchase: { price: 310000, closing_costs: 9300, renovation: 0, renovation_year: 1 },
      loan: { amount: 217000, rate: 0.0695, amort_years: 25, io_years: 0 },
      units: [{ label: "C1", kind: "commercial", beds: 0, baths: 1, sqft: 3200, rent: 3100, market_rent: 3100 }],
      expenses: { taxes: 0, insurance: 0, water: 0, sewer: 0, garbage: 0, gas: 0, electric: 0, other: 1200 },
      a: { rent_growth: 0.025, tax_growth: 0, insurance_growth: 0, utility_growth: 0.03, vacancy: 0.03, management: 0.03, maintenance: 0.01,
        capex_reserve: 0.01, stabilized_year: 1, exit_cap: 0.075, selling_costs: 0.06, appreciation: 0.025, sale_method: "cap" }
    })
  },
  {
    id: "sample-ridge", fund_id: "sample-fund", name: "Ridge Duplex", status: "stabilizing", acquired_on: "2025-06-01", sqft: 2100, sort: 3,
    source_label: "SAMPLE pro forma (made up)", source_url: "", plan_as_of: "2025-05-15",
    plan: plan({
      start_year: 2025, hold_years: 10,
      purchase: { price: 165000, closing_costs: 4950, renovation: 15000, renovation_year: 1 },
      loan: { amount: 0, rate: 0, amort_years: 30, io_years: 0 },
      units: [
        { label: "Up", beds: 2, baths: 1, sqft: 1050, rent: 900, market_rent: 1150 },
        { label: "Down", beds: 2, baths: 1, sqft: 1050, rent: 950, market_rent: 1150 }
      ],
      expenses: { taxes: 3100, insurance: 1500, water: 1100, sewer: 700, garbage: 400, gas: 0, electric: 0, other: 0 },
      a: { rent_growth: 0.03, tax_growth: 0.02, insurance_growth: 0.04, utility_growth: 0.03, vacancy: 0.05, management: 0.08, maintenance: 0.07,
        capex_reserve: 0.04, stabilized_year: 2, exit_cap: 0.085, selling_costs: 0.075, appreciation: 0.03, sale_method: "cap" }
    })
  },
  {
    id: "sample-mill", fund_id: "sample-fund", name: "Mill House", status: "in_development", acquired_on: "2026-02-01", sqft: 8800, sort: 4,
    source_label: "SAMPLE pro forma (made up)", source_url: "", plan_as_of: "2026-01-20",
    plan: plan({
      start_year: 2026, hold_years: 10,
      purchase: { price: 380000, closing_costs: 11400, renovation: 420000, renovation_year: 1 },
      loan: { amount: 560000, rate: 0.0775, amort_years: 30, io_years: 2 },
      units: Array.from({ length: 8 }, (_, i) => ({ label: String(101 + i), beds: i < 4 ? 1 : 2, baths: 1, sqft: i < 4 ? 850 : 1350, rent: 0, market_rent: i < 4 ? 1350 : 1750 })),
      expenses: { taxes: 9800, insurance: 6200, water: 4200, sewer: 2600, garbage: 1400, gas: 0, electric: 1800, other: 1000 },
      a: { rent_growth: 0.03, tax_growth: 0.02, insurance_growth: 0.05, utility_growth: 0.03, vacancy: 0.05, management: 0.08, maintenance: 0.05,
        capex_reserve: 0.02, stabilized_year: 2, exit_cap: 0.075, selling_costs: 0.075, appreciation: 0.03, sale_method: "cap" }
    })
  },
  {
    id: "sample-harbor", fund_id: "sample-fund", name: "Harbor Street (idea)", status: "research", acquired_on: null, sqft: 4000, sort: 5,
    source_label: "SAMPLE first look (made up)", source_url: "", plan_as_of: "2026-12-01",
    plan: plan({
      start_year: 2027, hold_years: 10,
      purchase: { price: 250000, closing_costs: 7500, renovation: 90000, renovation_year: 1 },
      loan: { amount: 0, rate: 0, amort_years: 30, io_years: 0 },
      units: Array.from({ length: 4 }, (_, i) => ({ label: String(i + 1), beds: 2, baths: 1, sqft: 1000, rent: 0, market_rent: 1200 })),
      expenses: { taxes: 4800, insurance: 2400, water: 1800, sewer: 1100, garbage: 600, gas: 0, electric: 0, other: 0 },
      a: { rent_growth: 0.03, tax_growth: 0.02, insurance_growth: 0.04, utility_growth: 0.03, vacancy: 0.05, management: 0.08, maintenance: 0.06,
        capex_reserve: 0.03, stabilized_year: 2, exit_cap: 0.08, selling_costs: 0.075, appreciation: 0.03, sale_method: "cap" }
    })
  }
];

// Made-up monthly actuals from each owned building's purchase month through last month.
function sampleActuals(today = new Date()) {
  const rows = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const endY = today.getFullYear(), endM = today.getMonth(); // through last month
  const profile = {
    "sample-maple": { rent: [4300, 6700], ramp: 9, units: 6, taxes: 600, ins: 300, util: 820, mgmt: 0.08, rep: 380, ds: 2006 },
    "sample-corner": { rent: [3100, 3100], ramp: 1, units: 1, taxes: 0, ins: 0, util: 0, mgmt: 0.03, rep: 40, ds: 1533 },
    "sample-ridge": { rent: [1850, 2250], ramp: 6, units: 2, taxes: 258, ins: 125, util: 190, mgmt: 0.08, rep: 160, ds: 0 },
    "sample-mill": { rent: [0, 0], ramp: 99, units: 8, taxes: 816, ins: 516, util: 210, mgmt: 0, rep: 0, ds: 3617 }
  };
  for (const b of buildings) {
    const p = profile[b.id]; if (!p || !b.acquired_on) continue;
    let y = +b.acquired_on.slice(0, 4), m = +b.acquired_on.slice(5, 7), i = 0;
    while (y < endY || (y === endY && m <= endM)) {
      const t = Math.min(1, i / p.ramp);
      const charged = Math.round(p.rent[0] + (p.rent[1] - p.rent[0]) * t);
      const collected = Math.round(charged * (0.9 + rnd() * 0.1));
      const leased = charged ? Math.min(p.units, Math.round(p.units * (0.66 + 0.34 * t))) : 0;
      rows.push({
        building_id: b.id, month: `${y}-${String(m).padStart(2, "0")}`,
        rent_charged: charged, rent_collected: collected,
        taxes: p.taxes, insurance: p.ins, utilities: Math.round(p.util * (0.75 + rnd() * 0.5)),
        management: Math.round(collected * p.mgmt), repairs: Math.round(p.rep * (0.3 + rnd() * 1.6)), other: 0,
        debt_service: p.ds, capex: i === 1 && b.plan.purchase.renovation ? Math.round(b.plan.purchase.renovation * 0.6) : 0,
        units_leased: leased, units_total: p.units, source: i % 5 === 0 ? "csv" : "manual"
      });
      i++; m++; if (m > 12) { m = 1; y++; }
    }
  }
  return rows;
}

// Made-up SAMPLE loans: invented lenders and terms, nothing real.
const loans = [
  { id: "sample-loan-1", building_id: "sample-maple", lender: "Sample Bank (SAMPLE)", kind: "mortgage", original: 300000, balance: 287400, balance_as_of: "2026-11-30", rate: 6.5, payment: 1896.2, freq: "month", interest_only: 0, started: "2025-01-15", maturity: "2055-01-15", collateral: "Maple Row (SAMPLE)", position: "1st", guarantor: "Sample Guarantor", status: "active", notes: "SAMPLE loan", sort: 1 },
  { id: "sample-loan-2", building_id: "sample-mill", lender: "Sample Private Lender (SAMPLE)", kind: "private", original: 250000, balance: 250000, balance_as_of: "2026-11-30", rate: 10, payment: null, freq: "month", interest_only: 1, started: "2026-02-01", maturity: "2027-08-01", collateral: "Mill House (SAMPLE)", position: "1st", guarantor: "", status: "active", notes: "SAMPLE loan", sort: 2 },
  { id: "sample-loan-3", fund_id: "sample-fund", lender: "Sample Bridge Co (SAMPLE)", kind: "bridge", original: 100000, balance: 100000, balance_as_of: "2026-11-30", rate: 9, payment: 2250, freq: "quarter", interest_only: 1, started: "2026-06-01", maturity: "2027-06-01", collateral: "Fund (SAMPLE)", position: "", guarantor: "", status: "active", notes: "SAMPLE loan", sort: 3 }
];
// Made-up SAMPLE investors and capital: invented people and amounts, nothing real.
const investors = [
  { id: "sample-inv-1", name: "Avery Sample (SAMPLE)", email: "avery@example.com", kind: "individual", portal_on: 1 },
  { id: "sample-inv-2", name: "Birch Family Trust (SAMPLE)", email: "birch@example.com", kind: "entity" },
  { id: "sample-inv-3", name: "Casey Sample (SAMPLE)", kind: "individual" },
  { id: "sample-inv-gp", name: "Sample GP LLC (SAMPLE)", kind: "gp" }
];
const positions = [
  { id: "sample-pos-21", fund_id: "sample-fund-2", investor_id: "sample-inv-1", class: "LP", committed: 50000, committed_on: "2026-03-01", status: "active" },
  { id: "sample-pos-22", fund_id: "sample-fund-2", investor_id: "sample-inv-3", class: "GP", committed: 10000, committed_on: "2026-03-01", status: "active" },
  { id: "sample-pos-1", fund_id: "sample-fund", investor_id: "sample-inv-1", class: "A", committed: 100000, committed_on: "2025-02-01", status: "active" },
  { id: "sample-pos-2", fund_id: "sample-fund", investor_id: "sample-inv-2", class: "A+", committed: 300000, committed_on: "2025-05-01", status: "active" },
  { id: "sample-pos-3", fund_id: "sample-fund", investor_id: "sample-inv-3", class: "B", committed: 200000, committed_on: "2025-06-15", status: "active" },
  { id: "sample-pos-gp", fund_id: "sample-fund", investor_id: "sample-inv-gp", class: "GP", status: "active" }
];
const tx = (id, position_id, kind, amount, on_date, bucket = null) => ({ id, position_id, kind, bucket, amount, on_date, source: "SAMPLE record (made up)" });
const capital_txns = [
  tx("s-t1", "sample-pos-gp", "contribution", 730000, "2025-01-15"),
  tx("s-t21", "sample-pos-21", "contribution", 50000, "2026-03-01"),
  tx("s-t22", "sample-pos-22", "contribution", 10000, "2026-03-01"),
  tx("s-t2", "sample-pos-1", "contribution", 100000, "2025-02-01"),
  tx("s-t3", "sample-pos-2", "contribution", 150000, "2025-05-01"),
  tx("s-t4", "sample-pos-2", "contribution", 100000, "2025-11-01"),
  tx("s-t5", "sample-pos-3", "contribution", 150000, "2025-06-15")
];
const people = (typeof location !== "undefined" && /people=alone/.test(location.search))
  ? { me_role: "owner", members: [{ user_id: "sample-u-1", name: "Avery Sample (SAMPLE)", email: "avery@example.com", role: "owner", me: true }], invites: [] }
  : { me_role: "owner", members: [{ user_id: "sample-u-1", name: "Avery Sample (SAMPLE)", email: "avery@example.com", role: "owner", me: true }, { user_id: "sample-u-2", name: "Riley Sample (SAMPLE)", email: "riley@example.com", role: "viewer" }],
      invites: [{ id: "sample-inv-a", name: "Jordan Sample (SAMPLE)", email: "jordan@example.com", role: "viewer", sent_at: "2026-12-20" }, { id: "sample-inv-b", name: "Casey Sample (SAMPLE)", email: "casey@example.com", role: "owner", sent_at: null }] };
const role = typeof location !== "undefined" && /viewer/.test(location.search) ? "viewer" : "owner";
const session = { email: "avery@example.com", name: "Avery Sample (SAMPLE)", role, via: "code", admin: role === "owner" };
const admin = { accounts: [{ id: 2, name: "Harbor Lane Fund (SAMPLE)", created_at: "2026-12-21T12:00:00Z", members: 0, invites: [{ id: "sample-ainv-1", name: "Morgan Sample (SAMPLE)", email: "morgan@example.com", role: "owner", sent_at: null }] }] };
const investor_log = [
  { id: "s-log-1", investor_id: "sample-inv-2", kind: "task", on_date: "2026-12-10", text: "Send the trust's updated mailing address to the CPA (SAMPLE)", due_date: "2026-12-15", done_at: null, created_at: "2026-12-20T15:00:00Z" },
  { id: "s-log-2", investor_id: "sample-inv-2", kind: "call", on_date: "2026-12-18", text: "Asked when Q4 statements go out. Told them mid-January. (SAMPLE)", due_date: null, done_at: null, created_at: "2026-12-18T15:00:00Z" },
  { id: "s-log-3", investor_id: "sample-inv-2", kind: "meeting", on_date: "2026-11-02", text: "Site visit at Maple Row with the trustee. (SAMPLE)", due_date: null, done_at: null, created_at: "2026-11-02T15:00:00Z" }
];
const settings_page = { k1: { allowed: false, on: false, count: 0 }, company: { name_here: true, name: "Sample Capital LLC (SAMPLE)", phone: "412 555 0100", email: "hello@example.com", address: "100 Sample Street, Pittsburgh, PA 15203 (SAMPLE)", logo: "" },
  email: { on: false, name: "Keeps Tally", address: "hello@keepstally.com" }, plan: { state: "none" }, portal: { allowed: true, host: "my.keepstally.com", investors_on: 1 }, me: { name: "Sample Owner", email: "owner@example.com" } };
export const SAMPLE = { sample: true, settings_page, investor_log, people, session, admin, funds: [sampleFund, sampleFund2], fund_classes, buildings, actuals: sampleActuals(), loans, investors, positions, capital_txns, kh_connected: false, last_sync: null, documents: [{ id: "sample-doc-1", fund_id: "sample-fund", investor_id: null, title: "Q3 2026 letter (SAMPLE)", file_name: "q3-letter-sample.pdf", mime: "application/pdf", size: 120000, shared: 1, uploaded_at: "2026-10-05T12:00:00Z" }, { id: "sample-doc-5", fund_id: "sample-fund", investor_id: "sample-inv-1", title: "Q3 2026 statement (SAMPLE)", file_name: "q3-statement-sample.pdf", mime: "application/pdf", size: 88000, shared: 1, uploaded_at: "2026-10-06T12:00:00Z" }, { id: "sample-doc-6", fund_id: "sample-fund", investor_id: "sample-inv-1", title: "Side letter (SAMPLE)", file_name: "side-letter-avery-sample.pdf", mime: "application/pdf", size: 39000, shared: 0, uploaded_at: "2026-12-18T12:00:00Z", sign_status: "draft" }, { id: "sample-doc-7", fund_id: "sample-fund", investor_id: "sample-inv-1", title: "Accredited investor form (SAMPLE)", file_name: "accredited-sample.pdf", mime: "application/pdf", size: 61000, shared: 0, uploaded_at: "2026-11-20T12:00:00Z", sign_status: "signed", signed_at: "2026-11-24", signed_doc_id: "sample-doc-8" }, { id: "sample-doc-8", fund_id: "sample-fund", investor_id: "sample-inv-1", title: "Accredited investor form (SAMPLE) (signed)", file_name: "accredited-signed-sample.pdf", mime: "application/pdf", size: 72000, shared: 0, uploaded_at: "2026-11-24T15:00:00Z", signed_from: "sample-doc-7" }, { id: "sample-doc-2", fund_id: "sample-fund", investor_id: "sample-inv-1", title: "Subscription agreement (SAMPLE)", file_name: "subscription-sample.pdf", mime: "application/pdf", size: 52000, shared: 0, uploaded_at: "2026-12-10T12:00:00Z", sign_status: "sent", sign_sent_at: "2026-12-11" }, { id: "sample-doc-3", fund_id: "sample-fund", investor_id: "sample-inv-2", title: "Side letter (SAMPLE)", file_name: "side-letter-sample.pdf", mime: "application/pdf", size: 41000, shared: 0, uploaded_at: "2026-12-02T12:00:00Z", sign_status: "signed", signed_at: "2026-12-08", signed_doc_id: "sample-doc-4" }, { id: "sample-doc-4", fund_id: "sample-fund", investor_id: "sample-inv-2", title: "Side letter (SAMPLE) (signed)", file_name: "side-letter-signed-sample.pdf", mime: "application/pdf", size: 64000, shared: 0, uploaded_at: "2026-12-08T15:00:00Z", signed_from: "sample-doc-3" }], emails: [{ id: "sample-mail-1", fund_id: "sample-fund", investor_id: "sample-inv-1", to_email: "avery@example.com", subject: "Your Q3 statement is ready (SAMPLE)", body: "Hi Avery,\n\nYour Q3 statement is ready.\n\nMorgan (SAMPLE)", status: "draft", created_at: "2026-12-20T12:00:00Z" }, { id: "sample-mail-2", fund_id: "sample-fund", investor_id: "sample-inv-2", to_email: "birch@example.com", subject: "Your Q3 statement is ready (SAMPLE)", body: "Hi Birch,\n\nYour Q3 statement is ready. Sign in at my.keepstally.com with a code sent to this email.\n\nMorgan (SAMPLE)", status: "sent", created_at: "2026-12-19T12:00:00Z", sent_at: "2026-12-19T12:05:00Z" }], mail_ready: !(typeof location !== "undefined" && /nomail/.test(location.search)), docs_ready: true, portal_host: "my.keepstally.com", settings: { keeps_house: "off", "fund_terms:sample-fund-2": JSON.stringify(sampleTerms2), "fund_terms:sample-fund": JSON.stringify({ a_pref: 0.07, b_hurdle: 0.12, b_split_1: 0.75, b_split_2: 0.65, b_break: null, unit_price: 25000, a_pref_compound: false, source: "SAMPLE fund agreement (made up)" }) } };
// demo.html?fresh: a brand-new account made by Create account (SAMPLE): nothing in it yet.
if (typeof location !== "undefined" && /[?&]fresh\b/.test(location.search)) Object.assign(SAMPLE, { first_run_on: true, investor_log: [], funds: [], buildings: [], actuals: [], loans: [], investors: [], positions: [], capital_txns: [], documents: [], emails: [], capital_calls: [], settings: {}, people: { me_role: "owner", members: [{ user_id: "sample-u-new", name: "Sam Sample (SAMPLE)", email: "owner@harbor-lane.example.test", role: "owner", me: true }], invites: [] } });
export { sampleActuals };
