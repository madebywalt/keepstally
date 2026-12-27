// Capital accounts and the distribution waterfall. Pure functions; no I/O.
// Tracking and modelling only: no tax figures (K-1s stay with the CPA), no advice, nothing is sent or paid.
// A position is one investor in one fund in one class (A, B or GP). Transactions: contributions in, distributions out.

const n = (v) => (Number.isFinite(+v) ? +v : 0);
const sum = (xs) => xs.reduce((s, x) => s + n(x), 0);
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
// The user's own calendar day (local time), not UTC: at 9 PM Eastern, UTC is already tomorrow.
// On the server (Workers run in UTC) this is the UTC day, as before.
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => localDay();
export const addMonthsDate = (d, k) => { const t = new Date(d + "T12:00:00Z"); t.setUTCMonth(t.getUTCMonth() + k); return t.toISOString().slice(0, 10); };

// Fund terms: set per fund on its Terms tab and stored in settings as fund_terms:<fund id>, with the source document.
// There are no built-in terms: until a fund's terms are saved, the waterfall models nothing and says so.
export const DEFAULT_TERMS = {
  a_pref: null,           // Class A and A+ preferred return, simple, per year, from each contribution date
  b_hurdle: null,         // Class B takes 100% until each unit reaches this IRR (XIRR)
  b_split_1: null,        // then Class B's share, the GP the rest
  b_split_2: null,        // then Class B's share, the GP the rest
  b_break: null,          // Class B IRR where the first split becomes the second
  unit_price: null,       // one unit; Percentage Interest is units held over all units
  a_pref_compound: false, // simple (the default) or compounded yearly
  source: ""              // the document the terms come from
};
export const termsSet = (T) => toV2(T).complete;
export const terms = (settings, fundId) => { try { const raw = JSON.parse(settings?.[`fund_terms:${fundId}`] || "{}"); if (raw && raw.version === 2) return raw; const t = { ...DEFAULT_TERMS, ...raw }; t.a_pref_compound = !!t.a_pref_compound; for (const k of ["a_first_payout_quarters", "a_kicker", "lp_split_1", "lp_split_2"]) delete t[k]; return t; } catch { return { ...DEFAULT_TERMS }; } };

// GAP 8: each fund has its own classes and its own waterfall (terms version 2). One engine reads them.
// A class: { code, name, kind: "preferred" | "common" | "gp", pref_rate, pref_compound, pref_schedule: "quarterly" | "gp" | null }.
// Ordinary tiers, in order: pref (classes), capital (classes), hold (classes), hurdle (classes, irr), split (classes,
// lp_share, until_irr or none: the GP takes the rest of each split). Liquidation tiers: capital_accounts, percentage_interest.
// Fund settings: unit_price, fy_end ("MM-DD", default "12-31"), source. Old (version 1) terms are read through
// fromV1, which writes the very same steps, so the numbers don't change (test/same-numbers.test.mjs, to the cent).
const okNum = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(+v);
const pct = (x) => Math.round(x * 100);
export const V1_CLASSES = (T = {}) => [
  { code: "A", name: "Class A", kind: "preferred", pref_rate: okNum(T.a_pref) ? +T.a_pref : null, pref_compound: !!T.a_pref_compound, pref_schedule: "quarterly" },
  { code: "A+", name: "Class A+", kind: "preferred", pref_rate: okNum(T.a_pref) ? +T.a_pref : null, pref_compound: !!T.a_pref_compound, pref_schedule: "gp" },
  { code: "B", name: "Class B", kind: "common" },
  { code: "GP", name: "GP", kind: "gp" }
];
export function fromV1(T = DEFAULT_TERMS) {
  const complete = [T.a_pref, T.b_hurdle, T.b_split_1, T.unit_price].every(okNum);
  const s1 = +T.b_split_1, s2 = +T.b_split_2, hurdle = +T.b_hurdle;
  const hasBreak = okNum(T.b_break) && +T.b_break > hurdle;
  const tiers = [
    { type: "pref", classes: ["A", "A+"], label: "Class A and A+ preferred return owed",
      waiting_note: "Some preferred return isn't payable yet ({n} position{s}): each contribution's is paid no earlier than the end of the first full fiscal year after it." },
    { type: "capital", classes: ["A", "A+"], label: "Class A and A+ capital back" },
    { type: "hold", classes: ["A", "A+"], label: "Held: A/A+ pref accruing", note: "Class B and the GP are paid only once nothing is owed to Class A and A+. The rest stays in the fund as cash." },
    { type: "hurdle", classes: ["B"], irr: hurdle, label: `Class B, 100% to a ${pct(hurdle)}% IRR` },
    { type: "split", classes: ["B"], lp_share: s1, until_irr: hasBreak ? +T.b_break : null, label: `${pct(s1)}% Class B, ${pct(1 - s1)}% GP`,
      note: hasBreak ? null : `The second split isn't applied: no Class B IRR is set where the ${pct(s1)}/${pct(1 - s1)} split becomes ${pct(s2)}/${pct(1 - s2)}.`,
      empty_note: "No Class B positions: profit after step 2 has no Class B to share with." }
  ];
  if (hasBreak) tiers.push({ type: "split", classes: ["B"], lp_share: s2, until_irr: null, label: `${pct(s2)}% Class B, ${pct(1 - s2)}% GP` });
  return {
    version: 2, from_v1: true, complete, source: T.source || "", unit_price: okNum(T.unit_price) ? +T.unit_price : null, fy_end: "12-31",
    classes: V1_CLASSES(T), tiers,
    liquidation: [
      { type: "capital_accounts", label: "Positive capital accounts" },
      { type: "percentage_interest", label: "The rest by Percentage Interest", note: "Capital accounts here are contributions less capital returned. A fund agreement's capital accounts also carry allocated profit and loss, which the CPA keeps." }
    ]
  };
}
const TIER_TYPES = new Set(["pref", "capital", "hold", "hurdle", "split"]);
// Checks version-2 terms. Returns a list of problems in plain words (empty means complete).
export function problemsV2(V) {
  const out = [], codes = new Set((V.classes || []).map((c) => c.code));
  if (!(V.classes || []).length) out.push("Add at least one class.");
  for (const c of V.classes || []) {
    if (!/^[A-Za-z0-9+]{1,8}$/.test(String(c.code || ""))) out.push(`Class code "${c.code}" should be 1 to 8 letters, digits or +.`);
    if (!["preferred", "common", "gp"].includes(c.kind)) out.push(`Pick a kind for ${c.code}.`);
    if (c.kind === "preferred" && !(okNum(c.pref_rate) && c.pref_rate > 0 && c.pref_rate < 1)) out.push(`Set the preferred return for ${c.code} (for example 8%).`);
  }
  if (codes.size !== (V.classes || []).length) out.push("Two classes have the same code.");
  if ((V.classes || []).filter((c) => c.kind === "gp").length > 1) out.push("Only one GP class.");
  if (!(okNum(V.unit_price) && V.unit_price > 0)) out.push("Set the unit price.");
  if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(V.fy_end || "12-31")) out.push("The fiscal year end should be MM-DD.");
  const tiers = V.tiers || [];
  if (!tiers.length) out.push("Add at least one step.");
  tiers.forEach((t, i) => {
    const k = `Step ${i + 1}`;
    if (!TIER_TYPES.has(t.type)) { out.push(`${k}: unknown kind of step.`); return; }
    if (!(t.classes || []).length || (t.classes || []).some((c) => !codes.has(c))) out.push(`${k}: pick classes from this fund.`);
    if (t.type === "pref" && (t.classes || []).some((c) => (V.classes || []).find((x) => x.code === c)?.kind !== "preferred")) out.push(`${k}: a preferred return step needs preferred classes.`);
    if (t.type === "hurdle" && !(okNum(t.irr) && t.irr > 0 && t.irr < 1)) out.push(`${k}: set the IRR (for example 15%).`);
    if (t.type === "split") {
      if (!(okNum(t.lp_share) && t.lp_share > 0 && t.lp_share <= 1)) out.push(`${k}: set the investors' share (for example 80%).`);
      if (t.until_irr !== null && t.until_irr !== undefined && !(okNum(t.until_irr) && t.until_irr > 0 && t.until_irr < 1)) out.push(`${k}: the IRR where this split ends should be a percent.`);
    }
  });
  return out;
}
// Any terms (version 1 or 2) as version 2, with complete set.
export function toV2(T) {
  if (!T || T.version !== 2) return fromV1({ ...DEFAULT_TERMS, ...(T || {}) });
  const V = { fy_end: "12-31", liquidation: [{ type: "capital_accounts" }, { type: "percentage_interest" }], ...T };
  V.classes = (V.classes || []).map((c) => ({ ...c, pref_rate: okNum(c.pref_rate) ? +c.pref_rate : null, pref_compound: !!c.pref_compound }));
  V.complete = problemsV2(V).length === 0;
  return V;
}
const classOf = (V, code) => V.classes.find((c) => c.code === code) || null;
const names = (V, codes) => { const xs = codes.map((c) => classOf(V, c)?.name || c); return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] || ""; };
// Preferred return is payable no earlier than the end of the first full fiscal year after each contribution.
const firstPayable = (d, fy = "12-31") => {
  if (!d) return null;
  const y = +d.slice(0, 4), md = d.slice(5);
  const endY = md <= fy ? y : y + 1;                       // the fiscal year that holds d ends on endY-fy
  const prevEnd = new Date(Date.UTC(endY - 1, +fy.slice(0, 2) - 1, +fy.slice(3)));
  const startOfFy = new Date(prevEnd.getTime() + 864e5).toISOString().slice(0, 10);
  return `${d === startOfFy ? endY : endY + 1}-${fy}`;      // a contribution on the first day counts that year as full
};
const quarterEnds = (y) => [`${y}-03-31`, `${y}-06-30`, `${y}-09-30`, `${y}-12-31`];
// Quarterly classes: paid once a contribution is past its first full fiscal year, so the next payment is the next quarter
// end on or after both today and the earliest payable date. Other preferred classes have no date: the GP decides.
function nextPrefDate(parts, schedule, asOf) {
  if (schedule !== "quarterly" || !parts.some((c) => c.bal > 0)) return null;
  const from = [asOf, parts.filter((c) => c.bal > 0).map((c) => c.payable_on).sort()[0]].sort().pop();
  const y = +from.slice(0, 4);
  return [...quarterEnds(y), ...quarterEnds(y + 1)].find((d) => d >= from) || null;
}

// One position's capital account as of a date.
export function account(pos, txns, T = DEFAULT_TERMS, asOf = today()) {
  const V = toV2(T), cls = classOf(V, pos.class);
  const tx = txns.filter((t) => t.position_id === pos.id && t.on_date <= asOf).sort((a, b) => a.on_date.localeCompare(b.on_date));
  const contrib = tx.filter((t) => t.kind === "contribution");
  const dist = tx.filter((t) => t.kind === "distribution");
  const by = (b) => sum(dist.filter((t) => t.bucket === b).map((t) => t.amount));
  // GP compensation is paid to the GP for its work, not a return on capital, so it is kept out of distributed.
  const contributed = sum(contrib.map((t) => t.amount));
  const capitalBack = by("capital");
  // Preferred return, contribution by contribution: accrues from each contribution's date on its capital not yet returned;
  // simple, or compounded yearly when the class says so; payable no earlier than the end of the first full fiscal year after
  // that contribution; capital returned is applied to the oldest contribution first (convention).
  const isPref = cls?.kind === "preferred";
  let accrued = 0, payable = 0;
  const parts = [];
  if (isPref && cls.pref_rate > 0) {
    const r = cls.pref_rate, comp = cls.pref_compound;
    const grow = (base, d) => (comp ? base * (Math.pow(1 + r, d / 365) - 1) : base * r * d / 365);
    let at = null;
    const step = (to) => { if (at) for (const c of parts) { const d = Math.max(0, days(at, to)); c.acc += grow(c.bal + (comp ? c.acc : 0), d); } at = to; };
    for (const t of tx) {
      step(t.on_date);
      if (t.kind === "contribution") parts.push({ on: t.on_date, bal: n(t.amount), acc: 0, payable_on: firstPayable(t.on_date, V.fy_end) });
      else if (t.bucket === "capital") { let back = n(t.amount); for (const c of parts) { const x = Math.min(c.bal, back); c.bal -= x; back -= x; if (back <= 0) break; } }
    }
    step(asOf);
    accrued = sum(parts.map((c) => c.acc));
    payable = sum(parts.filter((c) => c.payable_on <= asOf).map((c) => c.acc));
  }
  const prefPaid = by("pref");
  const first = contrib[0]?.on_date || null;
  return {
    pos, txns: tx, contributed, distributed: sum(dist.filter((t) => t.bucket !== "compensation").map((t) => t.amount)),
    capital_back: capitalBack, unreturned: Math.max(0, contributed - capitalBack),
    pref_accrued: accrued, pref_paid: prefPaid, pref_owed: Math.max(0, accrued - prefPaid), profit_paid: by("profit"),
    pref_due: Math.max(0, payable - prefPaid),
    pref_schedule: isPref ? (cls.pref_schedule || "gp") : null,
    next_pref_on: isPref ? nextPrefDate(parts, cls.pref_schedule, asOf) : null,
    first_on: first,
    first_payout_on: isPref && parts.length ? parts.map((c) => c.payable_on).sort()[0] : null,
    compensation: sum(dist.filter((t) => t.bucket === "compensation").map((t) => t.amount)),
    units: (V.unit_price > 0 ? Math.max(0, contributed - capitalBack) / V.unit_price : 0),
    committed: n(pos.committed), uncalled: pos.committed ? Math.max(0, n(pos.committed) - contributed) : null
  };
}

// Every position in a fund, with shares of capital not yet returned.
// The report's preferred-return row, named from the fund's own classes (gap 8). null when no class has a preferred
// return, so the row is left out. A four-class fund keeps its words: "Class A and A+ preferred return owed at quarter end".
const joinAnd = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
export function prefOwedLabel(classes) {
  const names = (classes || []).filter((c) => c && c.kind === "preferred").map((c) => String(c.name || c.code || "").trim()).filter(Boolean);
  if (!names.length) return null;
  const who = names.every((x) => /^Class\s+\S/.test(x)) ? `Class ${joinAnd(names.map((x) => x.replace(/^Class\s+/, "")))}` : joinAnd(names);
  return `${who} preferred return owed at quarter end`;
}
export function fundAccounts(fundId, data, T, asOf = today()) {
  const V = toV2(T);
  const pos = (data.positions || []).filter((p) => p.fund_id === fundId);
  const inv = new Map((data.investors || []).map((i) => [i.id, i]));
  const rows = pos.map((p) => ({ ...account(p, data.capital_txns || [], T, asOf), investor: inv.get(p.investor_id) || { name: "Unknown" } }));
  const tot = sum(rows.map((r) => r.unreturned));
  const byClass = (c) => sum(rows.filter((r) => r.pos.class === c).map((r) => r.unreturned));
  for (const r of rows) { r.share = tot ? r.unreturned / tot : null; r.class_share = byClass(r.pos.class) ? r.unreturned / byClass(r.pos.class) : null; }
  const k = (f, c) => sum(rows.filter((r) => !c || r.pos.class === c).map(f));
  const prefCodes = V.classes.filter((c) => c.kind === "preferred").map((c) => c.code);
  return {
    rows, as_of: asOf, classes: V.classes,
    totals: {
      committed: k((r) => r.committed), contributed: k((r) => r.contributed), distributed: k((r) => r.distributed),
      unreturned: tot, pref_owed: sum(prefCodes.map((c) => k((r) => r.pref_owed, c))),
      by_class: Object.fromEntries(V.classes.map((c) => c.code).map((c) => [c, { positions: rows.filter((r) => r.pos.class === c).length, contributed: k((r) => r.contributed, c), distributed: k((r) => r.distributed, c), unreturned: byClass(c), pref_owed: prefCodes.includes(c) ? k((r) => r.pref_owed, c) : null }]))
    }
  };
}

// Future value at rate r on date d of a position's net cash flows (contributions negative).
function fvNet(acct, r, d) {
  return sum(acct.txns.map((t) => (t.kind === "contribution" ? -1 : 1) * n(t.amount) * Math.pow(1 + r, days(t.on_date, d) / 365)));
}

// Model one distribution, following the fund's own steps (terms version 2). "ordinary" uses the tiers; "liquidation" the
// liquidation tiers. A model only: not a distribution notice, not a tax allocation and not advice.
export function waterfall(accts, amount, kind, T = DEFAULT_TERMS, onDate = today()) {
  const V = toV2(T);
  let left = Math.max(0, n(amount));
  const out = new Map(accts.map((a) => [a.pos.id, { acct: a, pref: 0, capital: 0, profit: 0 }]));
  const steps = [], notes = [];
  const give = (list, field, need, label) => {
    const tot = sum(list.map(need)); if (tot <= 0 || left <= 0) { steps.push({ label, amount: 0 }); return 0; }
    const pay = Math.min(left, tot);
    for (const a of list) out.get(a.pos.id)[field] += pay * need(a) / tot;
    left -= pay; steps.push({ label, amount: pay }); return pay;
  };
  const inCls = (codes) => accts.filter((a) => codes.includes(a.pos.class));
  const gpCodes = V.classes.filter((c) => c.kind === "gp").map((c) => c.code), G = inCls(gpCodes);
  const done = (extra = {}) => ({ lines: [...out.values()].map((l) => ({ ...l, total: l.pref + l.capital + l.profit })), steps, notes, promote: 0, held: 0, undistributed: left, amount: n(amount), kind, on: onDate, gp_in_lines: G.length > 0, ...extra });
  let promote = 0;
  if (!V.complete) {
    notes.push("This fund's terms aren't set yet, so nothing is modelled. Add them on the fund's Terms tab.");
    return { ...done(), lines: [...out.values()].map((l) => ({ ...l, total: 0 })), no_terms: true };
  }
  if (kind === "liquidation") {
    for (const t of V.liquidation) {
      if (t.type === "capital_accounts") give(accts, "capital", (a) => a.unreturned, t.label || "Positive capital accounts");
      else if (t.type === "percentage_interest") {
        const units = sum(accts.map((a) => a.units));
        if (left > 0 && units > 0) { for (const a of accts) out.get(a.pos.id).profit += left * a.units / units; steps.push({ label: t.label || "The rest by Percentage Interest", amount: left }); left = 0; }
        notes.push(t.note || "Capital accounts here are contributions less capital returned. The fund agreement's capital accounts also carry allocated profit and loss, which the CPA keeps.");
      }
    }
    return done();
  }
  const need = (r) => (a) => Math.max(0, -fvNet(a, r, onDate));
  let splitting = null;   // null: no split yet; false: skipped (nothing left); true: running
  for (const t of V.tiers) {
    const L = inCls(t.classes), who = names(V, t.classes);
    if (t.type === "pref") {
      give(L, "pref", (a) => a.pref_due, t.label || `${who}: preferred return owed`);
      const waiting = L.filter((a) => a.pref_owed - a.pref_due > 0.005);
      if (waiting.length) notes.push(t.waiting_note ? t.waiting_note.replace("{n}", waiting.length).replace("{s}", waiting.length === 1 ? "" : "s") : `Some preferred return isn't payable yet (${waiting.length} position${waiting.length === 1 ? "" : "s"}): each contribution's is paid no earlier than the end of the first full fiscal year after it.`);
    } else if (t.type === "capital") give(L, "capital", (a) => a.unreturned, t.label || `${who}: capital back`);
    else if (t.type === "hold") {
      const stillOwed = L.some((a) => { const got = out.get(a.pos.id); return a.pref_owed - got.pref > 0.005 || a.unreturned - got.capital > 0.005; });
      if (stillOwed && left > 0) {
        steps.push({ label: t.label || `Held until ${who} are owed nothing`, amount: left, held: true });
        notes.push(t.note || `Nothing goes further until ${who} are owed no preferred return or capital. The rest stays in the fund as cash.`);
        return done({ held: left });
      }
    } else if (t.type === "hurdle") give(L, "profit", need(t.irr), t.label || `${who}, 100% to a ${pct(t.irr)}% IRR`);
    else if (t.type === "split") {
      if (splitting === null) splitting = left > 0;
      if (!splitting) continue;
      const first = !steps.some((s) => s.split);
      if (t.note) notes.push(t.note);
      if (!L.length && first) notes.push(t.empty_note || `No ${who} positions: their share of this step has no one to go to.`);
      const cTot = sum(L.map((a) => Math.max(a.contributed, 0))), w = (a) => (cTot ? a.contributed / cTot : 1 / Math.max(1, L.length));
      let amt = left;
      if (t.until_irr !== null && t.until_irr !== undefined) {
        const paidL = sum(L.map((a) => out.get(a.pos.id).profit));
        const needBreak = Math.max(0, sum(L.map(need(t.until_irr))) - paidL);
        amt = Math.min(left, t.lp_share > 0 ? needBreak / t.lp_share : left);
      }
      for (const a of L) out.get(a.pos.id).profit += amt * t.lp_share * w(a);
      promote += amt * (1 - t.lp_share);
      if (amt > 0 || first) steps.push({ label: t.label || `${pct(t.lp_share)}% ${who}, ${pct(1 - t.lp_share)}% GP`, amount: amt, split: true });
      left -= amt;
      if (t.until_irr === null || t.until_irr === undefined) left = 0;
    }
  }
  if (splitting) left = Math.max(0, left);
  if (G.length && promote > 0) for (const g of G) out.get(g.pos.id).profit += promote / G.length;
  return done({ promote });
}

// Quarter helpers for reports.
export const quarterOf = (d) => `${d.slice(0, 4)}-Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`;
export function quarterRange(q) { const y = +q.slice(0, 4), k = +q.slice(-1); const s = `${y}-${String(3 * k - 2).padStart(2, "0")}-01`; const e = new Date(Date.UTC(y, 3 * k, 0)).toISOString().slice(0, 10); return { start: s, end: e }; }
export const lastFullQuarter = (d = today()) => { const q = quarterOf(d), y = +q.slice(0, 4), k = +q.slice(-1); return k === 1 ? `${y - 1}-Q4` : `${y}-Q${k - 1}`; };

// Per-position returns from recorded money only (contributions in, distributions out). No property value, no estimate.
// GP compensation is pay for work, not a return, so it is left out. Each figure is null when it can't be stated honestly:
// - multiple: cash paid out per $1 put in (paid-out to date / contributed);
// - coc: income paid in the last 12 months (not capital back) over capital still in; null before 12 months of history;
// - irr: annual XIRR of the dated cash, shown only once all capital is back (before that it would ignore the buildings' value).
export function xirr(flows) {
  const fs = flows.filter((f) => f.amount && f.on_date).sort((a, b) => a.on_date.localeCompare(b.on_date));
  if (!fs.some((f) => f.amount < 0) || !fs.some((f) => f.amount > 0)) return null;
  const t0 = Date.parse(fs[0].on_date);
  const npv = (r) => fs.reduce((s, f) => s + f.amount / Math.pow(1 + r, (Date.parse(f.on_date) - t0) / (365 * 864e5)), 0);
  let lo = -0.9999, hi = 100, flo = npv(lo), fhi = npv(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2, fm = npv(mid); if (Math.abs(fm) < 1e-7) return mid; if (fm * flo > 0) { lo = mid; flo = fm; } else hi = mid; }
  return (lo + hi) / 2;
}
export function positionReturns(txns, asOf = today(), { closed = false } = {}) {
  const tx = txns.filter((t) => t.on_date <= asOf && t.bucket !== "compensation").sort((a, b) => a.on_date.localeCompare(b.on_date));
  const into = sum(tx.filter((t) => t.kind === "contribution").map((t) => t.amount));
  const out = tx.filter((t) => t.kind === "distribution");
  const paid = sum(out.map((t) => t.amount)), back = sum(out.filter((t) => t.bucket === "capital").map((t) => t.amount));
  const first = tx.filter((t) => t.kind === "contribution").map((t) => t.on_date)[0] || null;
  const yearAgo = addMonthsDate(asOf, -12);
  // Capital still in (contributions less capital back), averaged over the last 12 months by day.
  const delta = (t) => (t.kind === "contribution" ? n(t.amount) : t.bucket === "capital" ? -n(t.amount) : 0);
  let bal = sum(tx.filter((t) => t.on_date <= yearAgo).map(delta)), at = yearAgo, area = 0;
  for (const t of tx.filter((t) => t.on_date > yearAgo)) { area += bal * days(at, t.on_date); bal += delta(t); at = t.on_date; }
  area += bal * days(at, asOf);
  const span = days(yearAgo, asOf), avgIn = span > 0 ? area / span : 0;
  // Income is preferred return and profit, never capital back (pref paid early keeps its flag on the record and still counts).
  const income12 = sum(out.filter((t) => t.bucket !== "capital" && t.on_date > yearAgo).map((t) => t.amount));
  const capitalBack = into > 0 && back >= into - 0.005;
  return {
    contributed: into, paid_out: paid, capital_back: back, since: first, closed: !!closed,
    multiple: into > 0 ? paid / into : null,
    coc: first && first <= yearAgo && avgIn > 0.005 ? income12 / avgIn : null,
    // Same cash and the same 365-day compounding as the waterfall's per-unit IRR test (fvNet), so the two agree.
    irr: capitalBack ? xirr(tx.map((t) => ({ on_date: t.on_date, amount: t.kind === "contribution" ? -t.amount : t.amount }))) : null,
    irr_waits: !capitalBack && into > 0
  };
}

// Capital request notice text. The fund agreement makes these voluntary requests, so no due-date,
// penalty or default words. Plain text; the mailer boxes the "Before you send money" paragraph in the HTML copy.
export function callNotice({ fund, first, amount, due, purpose, basis, signer }) {
  const usd = (v) => (+v).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const longDate = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const body = [`Hi ${first},`, `${fund} is requesting capital${purpose ? ` for ${purpose}` : ""}.`, `Your requested amount: ${usd(amount)}\nRequested by: ${longDate(due)}`,
    `This is a voluntary request under ${basis || "the fund agreement"}. You are not required to contribute.`,
    "Reply to this email and we'll send payment instructions.",
    `Before you send money, confirm the bank details with ${signer} by phone, using a number you already have. We will never change bank details by email.`,
    `${signer}, ${fund}`].join("\n\n");
  return { subject: `${fund}: capital request, ${usd(amount)} by ${longDate(due)}`, body };
}
