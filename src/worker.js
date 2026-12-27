import { planProblems, FUND_DEFAULT_KEYS } from "../public/calc.js";
import { DEFAULT_TERMS, callNotice, problemsV2, toV2, V1_CLASSES } from "../public/capital.js";
import { TEMPLATES } from "../public/templates.js";
import { zip, csv } from "./zip.js";
import { hostOf, hostKind, accountBySlug, withAccount, staffUrl } from "./hosts.js";
// Version-2 terms from the request, keeping only known fields (no free-form JSON is stored).
function cleanV2(t) {
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const s = (v, n) => String(v ?? "").trim().slice(0, n);
  const codes = (xs) => (Array.isArray(xs) ? xs.slice(0, 12).map((c) => s(c, 8)) : []);
  return {
    version: 2, source: s(t.source, 300), unit_price: num(t.unit_price), fy_end: s(t.fy_end || "12-31", 5),
    classes: (Array.isArray(t.classes) ? t.classes.slice(0, 12) : []).map((c) => ({ code: s(c.code, 8), name: s(c.name, 40) || s(c.code, 8), kind: s(c.kind, 10),
      pref_rate: c.kind === "preferred" ? num(c.pref_rate) : null, pref_compound: c.kind === "preferred" && c.pref_compound === true, pref_schedule: c.kind === "preferred" ? (c.pref_schedule === "quarterly" ? "quarterly" : "gp") : null })),
    tiers: (Array.isArray(t.tiers) ? t.tiers.slice(0, 12) : []).map((x) => ({ type: s(x.type, 10), classes: codes(x.classes),
      ...(x.type === "hurdle" ? { irr: num(x.irr) } : {}), ...(x.type === "split" ? { lp_share: num(x.lp_share), until_irr: num(x.until_irr) } : {}) })),
    liquidation: [{ type: "capital_accounts" }, { type: "percentage_interest" }],
  };
}
import { looksSecret, phoneOk, phoneSecret, formatPhone, SECRET_MSG, PHONE_MSG } from "../public/profile-rules.js";
import { syncKeepsHouseAny, apiStatus, apiConfigured, compareApiToDb } from "./sync.js";
import { syncRepairs, repairsConfigured } from "./repairs.js";
import { handlePortal, investorPayload, k1PortalAllowed } from "./portal.js";
import { sendMail, mailConfigured, fromName, hasBankNumber, companyFooter } from "./mail.js";
import { kwOpen, kwHop, oneSignin } from "./keepswatch.js";
import { handleProvision, accountState, portalHostFor, cancelAtSignup, runCancels, backfillSlugs } from "./provision.js";
import { PRICE, OVER_LIMIT } from "./price.js";
import { runDeletions, deleteClosedAccount } from "./deletion.js";
import { handleAuth, ownerSession, peopleData, handlePeople, adminData, handleAdmin, isAdmin } from "./auth.js";

// Keeps Tally Worker: serves the app and a small JSON API over its own D1 database.
// Sign-in: an owner session (one-time email code, auth.js) or Cloudflare Access (the owner, until he switches).
// Every customer query is limited to the session's account (account_id). It reads and writes only its own tables.
// Actuals arrive through one source layer (manual entry, CSV import; a read-only Keeps House
// sync, nightly). Building totals only: no tenant names or personal details are ever stored.

const STATUSES = ["research", "pending", "planning", "in_development", "stabilizing", "leased_nnn"];
const SOURCES = ["manual", "csv", "keeps_house"];
const LOAN_TEXT = ["lender", "kind", "collateral", "position", "guarantor", "notes"];
const LOAN_COLS = ["building_id", "fund_id", "lender", "kind", "original", "balance", "balance_as_of", "rate", "payment", "freq", "interest_only", "started", "maturity", "collateral", "position", "guarantor", "status", "notes", "sort"];
const MONEY_FIELDS = ["rent_charged", "rent_collected", "other_income", "taxes", "insurance", "utilities", "management", "repairs", "other", "debt_service", "capex"];

class HttpError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// ---------- Cloudflare Access ----------
async function authorize(request, env) {
  const url = new URL(request.url);
  // Local development only (wrangler dev on localhost). Never honoured on any other host.
  if (env.DEV_NO_AUTH === "1" && ["localhost", "127.0.0.1"].includes(url.hostname)) return { email: "dev@localhost", user_id: "dev", account_id: Number(env.DEV_ACCOUNT || 1), role: env.DEV_ROLE || "owner", perms: String(env.DEV_PERMS || "").split(",").filter(Boolean), via: "dev" };
  const owner = await ownerSession(request, env); if (owner) return owner;
  // A real Keeps Tally session (emailed code or Keeps Watch) is the only way in. The old Cloudflare Access token path is
  // gone (Access is off and issues no new tokens): a leftover Cf-Access-Jwt-Assertion header or CF_Authorization cookie
  // opens nothing, so Sign out really closes the app.
  throw new HttpError("Sign in to Keeps Tally.", 401);
}

// ---------- validation ----------
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const optNum = (v, name) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new HttpError(`${name} isn't a number.`);
  return n;
};
// One loan. Rate is a percent; payment is per freq.
function cleanLoan(b) {
  const L = {};
  for (const k of LOAN_TEXT) L[k] = str(b[k], k === "notes" ? 1000 : 160) || null;
  L.original = optNum(b.original, "Original amount"); L.balance = optNum(b.balance, "Balance"); L.payment = optNum(b.payment, "Payment"); L.rate = optNum(b.rate, "Rate");
  for (const [k, name] of [["original", "Original amount"], ["balance", "Balance"], ["payment", "Payment"]]) if (L[k] !== null && L[k] < 0) throw new HttpError(`${name} can't be negative.`);
  if (L.rate !== null && (L.rate < 0 || L.rate > 50)) throw new HttpError("Rate is a percent from 0 to 50, like 7.5.");
  for (const [k, name] of [["balance_as_of", "Balance date"], ["started", "Start date"], ["maturity", "Maturity"]]) { L[k] = b[k] || null; if (L[k] && !isDate(L[k])) throw new HttpError(`${name} should be a date.`); }
  L.freq = ["month", "quarter", "year"].includes(b.freq) ? b.freq : "month";
  L.interest_only = b.interest_only ? 1 : 0;
  L.status = ["active", "paid_off"].includes(b.status) ? b.status : "active";
  L.sort = Math.round(optNum(b.sort, "sort") ?? 0);
  if (L.balance !== null && !L.balance_as_of) throw new HttpError("Give the date the balance is as of.");
  return L;
}

function cleanPlan(p) {
  if (!p || typeof p !== "object") throw new HttpError("Missing plan.");
  const txt = JSON.stringify(p);
  if (txt.length > 200000) throw new HttpError("Plan is too large.");
  const units = Array.isArray(p.units) ? p.units : [];
  if (units.length > 500) throw new HttpError("Too many units.");
  // Keep only the plan's own fields; anything else (for example a tenant name) is dropped.
  const num = (v) => (Number.isFinite(+v) ? +v : 0);
  const pick = (o, ks) => Object.fromEntries(ks.map((k) => [k, num(o?.[k])]));
  return {
    start_year: Math.round(num(p.start_year)) || new Date().getFullYear(), hold_years: Math.min(30, Math.max(1, Math.round(num(p.hold_years)) || 10)),
    purchase: pick(p.purchase, ["price", "closing_costs", "renovation", "renovation_year"]),
    loan: pick(p.loan, ["amount", "rate", "amort_years", "io_years"]),
    units: units.map((u) => ({ label: str(u.label, 40), kind: u.kind === "commercial" ? "commercial" : "residential", ...pick(u, ["beds", "baths", "sqft", "rent", "market_rent"]) })),
    expenses: pick(p.expenses, ["taxes", "insurance", "water", "sewer", "garbage", "gas", "electric", "other"]),
    // Assumptions not sent stay unset, so the defaults apply (never a silent 0).
    a: { ...Object.fromEntries(Object.entries(pick(p.a, ["rent_growth", "tax_growth", "insurance_growth", "utility_growth", "vacancy", "management", "maintenance", "capex_reserve", "stabilized_year", "exit_cap", "value_cap", "selling_costs", "appreciation"])).filter(([k]) => p.a?.[k] !== undefined && p.a?.[k] !== null && p.a?.[k] !== "")),
      sale_method: p.a?.sale_method === "higher" ? "higher" : "cap" }
  };
}

// ---------- API ----------
async function allData(env, A) {
  const [f, b, a, s] = await env.DB.batch([
    env.DB.prepare("SELECT id, name, entity, started_on, notes, sort FROM funds WHERE account_id = ? ORDER BY sort, name").bind(A),
    env.DB.prepare("SELECT id, fund_id, name, address, status, acquired_on, purchase_price, contributed_on, contributed_value, sqft, sort, plan_json, source_label, source_url, plan_as_of FROM buildings WHERE account_id = ? ORDER BY sort, name").bind(A),
    env.DB.prepare(`SELECT building_id, month, ${MONEY_FIELDS.join(", ")}, units_leased, units_total, source FROM actuals WHERE account_id = ? ORDER BY building_id, month`).bind(A),
    env.DB.prepare("SELECT key, value FROM settings WHERE account_id = ?").bind(A)
  ]);
  const strip = (r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null));
  // Loans arrive with migration 0005; until then the app shows none.
  const loans = await env.DB.prepare(`SELECT id, ${LOAN_COLS.join(", ")} FROM loans WHERE account_id = ? ORDER BY sort, started`).bind(A).all().then((r) => r.results, () => []);
  const opt = (sql, fallback) => env.DB.prepare(sql).bind(A).all().then((r) => r.results, () => (fallback ? opt(fallback) : []));   // every opt() query takes the account id as its only parameter
  const [investors, positions, capital, syncs] = await Promise.all([
    opt("SELECT id, name, email, kind, notes, portal_on, portal_on_at FROM investors WHERE account_id = ? ORDER BY name"),
    opt("SELECT id, fund_id, investor_id, class, committed, committed_on, status, notes FROM positions WHERE account_id = ? ORDER BY class, created_at"),
    opt("SELECT id, position_id, kind, bucket, amount, on_date, source, source_url, notes FROM capital_txns WHERE account_id = ? ORDER BY on_date, created_at"),
    opt("SELECT ran_at, ok, summary FROM sync_log WHERE account_id = ? AND source = 'keeps_house' ORDER BY id DESC LIMIT 1")
  ]);
  // Profile columns come from migration 0013; read apart so the app still loads before it is applied.
  const profiles = await opt("SELECT id, phone, addr1, addr2, city, region, postal, country, pay_by, pay_note, contacts, profile_at, profile_by FROM investors WHERE account_id = ?");
  const invLog = await opt("SELECT id, investor_id, kind, on_date, text, due_date, done_at, created_at, created_by FROM investor_log WHERE account_id = ? ORDER BY on_date DESC, created_at DESC LIMIT 2000");
  const [calls, callLines] = await Promise.all([
    opt("SELECT id, fund_id, call_date, due_date, purpose, total, created_at FROM capital_calls WHERE account_id = ? ORDER BY call_date DESC, created_at DESC"),
    opt("SELECT call_id, position_id, investor_id, amount, email_id FROM capital_call_lines WHERE account_id = ?")
  ]);
  const [docs, emails] = await Promise.all([
    opt("SELECT id, fund_id, investor_id, title, file_name, mime, size, shared, uploaded_at, doc_type, tax_year, sign_status, sign_sent_at, signed_at, signed_doc_id, signed_from FROM documents WHERE account_id = ? ORDER BY uploaded_at DESC", "SELECT id, fund_id, investor_id, title, file_name, mime, size, shared, uploaded_at FROM documents WHERE account_id = ? ORDER BY uploaded_at DESC"),
    opt("SELECT id, fund_id, investor_id, to_email, subject, body, status, created_at, sent_at, error FROM emails WHERE account_id = ? ORDER BY created_at DESC LIMIT 300")
  ]);
  const fundClasses = await opt("SELECT fund_id, code, name, kind, sort FROM fund_classes WHERE account_id = ? ORDER BY fund_id, sort");   // gap 8 (migration 0018)
  const vsync = (await opt("SELECT ran_at, ok, summary FROM sync_log WHERE account_id = ? AND source = 'repairs' ORDER BY id DESC LIMIT 1"))[0] || null;
  return {
    investors: investors.map((i) => { const p = profiles.find((x) => x.id === i.id); let contacts = []; try { contacts = JSON.parse(p?.contacts || "[]"); } catch {} return { ...strip(i), ...(p ? { ...strip(p), contacts } : {}) }; }), positions: positions.map(strip), capital_txns: capital.map(strip), last_sync: syncs[0] || null,
    kh_connected: A === 1 && (!!env.KH || apiConfigured(env)), kh_url: env.KEEPS_HOUSE_URL || null,
    repairs_connected: A === 1 && repairsConfigured(env), repairs_last: vsync,
    investor_log: invLog.map(strip), fund_classes: fundClasses,
    capital_calls: calls.map((c) => ({ ...strip(c), lines: callLines.filter((l) => l.call_id === c.id).map(strip) })),
    documents: docs.map(strip), emails: emails.map(strip), mail_ready: mailConfigured(env), docs_ready: !!env.DOCS, portal_host: await portalHostFor(env, A),
    loans: loans.map(strip),
    funds: f.results,
    buildings: b.results.map(({ plan_json, ...r }) => ({ ...r, plan: plan_json ? JSON.parse(plan_json) : null })),
    actuals: a.results.map(strip),
    settings: Object.fromEntries(s.results.map((r) => [r.key, r.value]))
  };
}

const setKey = (env, A, key, value) => env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, key, value).run();
// What the Settings rows show (live values, not secrets): company, email state, plan, investor portal.
async function settingsPage(env, A, user) {
  const ac = await env.DB.prepare("SELECT name, portal_allowed FROM accounts WHERE id = ?").bind(A).first().catch(() => null);
  const st = Object.fromEntries((await env.DB.prepare("SELECT key, value FROM settings WHERE account_id = ? AND key IN ('company_profile', 'company_logo', 'k1_portal')").bind(A).all()).results.map((r) => [r.key, r.value]));
  let prof = {}; try { prof = JSON.parse(st.company_profile || "{}"); } catch {}
  const from = String(env.MAIL_FROM || "Keeps Tally <hello@keepstally.com>"), fm = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  const me = await env.DB.prepare("SELECT name FROM users WHERE id = ?").bind(user.user_id).first().catch(() => null);
  const portalOn = (await env.DB.prepare("SELECT COUNT(*) AS n FROM investors WHERE account_id = ? AND portal_on = 1").bind(A).first().catch(() => null))?.n || 0;
  return {
    company: { name_here: A === 1, name: ac?.name || "", phone: prof.phone || "", email: prof.email || "", address: prof.address || "", logo: st.company_logo || "" },
    email: { on: mailConfigured(env), name: fm ? fm[1] : from, address: fm ? fm[2] : from },
    plan: A === 1 ? { state: "none" } : { state: "keeps_watch", url: /^https:\/\//.test(String(env.BILLING_URL || "")) ? env.BILLING_URL : "https://account.keepswatch.com/billing?app=keepstally" },   // BILLING_URL: the test copy points at the test billing page
    portal: { allowed: !!ac?.portal_allowed, host: await portalHostFor(env, A), investors_on: portalOn },
    k1: { allowed: k1PortalAllowed(env), on: st.k1_portal === "on", count: (await env.DB.prepare("SELECT COUNT(*) AS n FROM documents WHERE account_id = ? AND doc_type = 'k1'").bind(A).first().catch(() => null))?.n || 0 },
    me: { name: me?.name || "", email: user.email },
  };
}
// Every account table, this account's rows only, for the Owner's download. Keys, hashes and file keys are left out.
async function exportAll(env, A, format = "json") {
  const SKIP = new Set(["file_key", "token_hash", "code_hash", "kw_session_id"]);
  const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all()).results.map((r) => r.name);
  const out = { app: "keeps-tally", account_id: A, exported_at: new Date().toISOString() };
  for (const t of tables) {
    if (!/^[a-z_][a-z0-9_]*$/.test(t) || ["user_sessions", "user_codes", "portal_sessions", "portal_codes", "deletions"].includes(t)) continue;
    const cols = (await env.DB.prepare(`SELECT name FROM pragma_table_info('${t}')`).all()).results.map((r) => r.name);
    if (!cols.includes("account_id")) continue;
    const keep = cols.filter((c) => !SKIP.has(c));
    out[t] = (await env.DB.prepare(`SELECT ${keep.join(", ")} FROM ${t} WHERE account_id = ?`).bind(A).all()).results;
  }
  if (format === "csv") {
    // One spreadsheet file per table, in a zip, plus a short note on what it holds. Same rows and columns as the JSON.
    const enc = new TextEncoder(), day = out.exported_at.slice(0, 10);
    const files = Object.entries(out).filter(([, v]) => Array.isArray(v)).map(([t, rows]) => ({ name: `${t}.csv`, data: enc.encode(rows.length ? csv(rows) : "") }));
    files.unshift({ name: "README.txt", data: enc.encode(`Keeps Tally data, account ${A}, downloaded ${out.exported_at}.\r\nOne CSV file per table. An empty file means no rows. Uploaded files stay in storage; documents.csv lists them.\r\nPre-tax tracking only. No tax documents.\r\n`) });
    return new Response(zip(files), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="keeps-tally-data-${day}.zip"`, "cache-control": "no-store" } });
  }
  return new Response(JSON.stringify(out, null, 1), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="keeps-tally-data-${new Date().toISOString().slice(0, 10)}.json"`, "cache-control": "no-store" } });
}
async function handleApi(request, env, url, user) {
  const route = `${request.method} ${url.pathname}`;
  const A = user.account_id;   // every query below is limited to this account
  // Viewers write nothing, with one exception an Owner can give to one Viewer: updating a loan balance (and nothing else).
  const balanceOnly = request.method === "PUT" && /^\/api\/loans\/[A-Za-z0-9-]{3,80}\/balance$/.test(url.pathname) && (user.perms || []).includes("loan_balances");
  if (request.method !== "GET" && user.role !== "owner" && !balanceOnly && !url.pathname.startsWith("/api/session")) throw new HttpError("Viewers can look but not change anything.", 403);
  // Look-only means no copies leave either: a Viewer can't download files or exports.
  if (user.role !== "owner" && /^\/api\/(export|documents\/[A-Za-z0-9-]{8,80}\/file$)/.test(url.pathname)) throw new HttpError("Only an Owner can download files.", 403);
  // The staff cookie is SameSite=Lax (one sign-in), so every change must be a POST, PUT or DELETE from our own page:
  // the Origin header must be present and ours. GET routes only read.
  if (request.method !== "GET") {
    if (!["POST", "PUT", "DELETE"].includes(request.method)) throw new HttpError("Not allowed.", 405);
    if (request.headers.get("origin") !== url.origin) throw new HttpError("Not allowed.", 403);
  }
  const body = async () => { const b = await request.json().catch(() => null); if (!b || typeof b !== "object") throw new HttpError("Bad request."); return b; };
  const now = new Date().toISOString();

  if (route === "GET /api/data") return json({ ...(await allData(env, A)), people: await peopleData(env, user), admin: await adminData(env, user),
    session: { email: user.email, name: user.name || null, role: user.role, perms: user.perms || [], via: user.via, admin: isAdmin(env, user) },
    settings_page: await settingsPage(env, A, user), first_run_on: A !== 1 });   // the first-run guide: every company but account 1
  // ---------- Settings ----------
  // Your company: the name lives on the account; phone, public email and mailing address in settings (company_profile).
  if (route === "PUT /api/settings/company") {
    if (user.role !== "owner") throw new HttpError("Only an Owner can change the company.", 403);
    // The company's name comes from Keeps Watch (saved at sign-in); only the contact details are set here.
    const b = await body();
    const email = str(b.email, 200); if (email && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) throw new HttpError("That email doesn't look right.");
    const prof = { phone: str(b.phone, 40), email, address: str(b.address, 300) };
    // Account 1 never takes Keeps Watch's name, so its Owner sets the name here.
    if (A === 1 && b.name !== undefined) { const name = str(b.name, 80); if (!name) throw new HttpError("The company needs a name."); await env.DB.prepare("UPDATE accounts SET name = ? WHERE id = 1").bind(name).run(); }
    await env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, 'company_profile', ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, JSON.stringify(prof)).run();
    return json({ ok: true });
  }
  // The logo: PNG or JPEG up to 512 KB, re-drawn in the browser first (no place or camera data). Kept in DOCS as logo/<account>.
  if (route === "POST /api/settings/logo" || route === "DELETE /api/settings/logo") {
    if (user.role !== "owner") throw new HttpError("Only an Owner can change the logo.", 403);
    if (!env.DOCS) throw new HttpError("File storage isn't set up yet.", 503);
    if (request.method === "DELETE") { await env.DOCS.delete(`logo/${A}`); await setKey(env, A, "company_logo", ""); return json({ ok: true }); }
    const type = (request.headers.get("content-type") || "").split(";")[0].trim();
    if (!["image/png", "image/jpeg"].includes(type)) throw new HttpError("Use a PNG or JPG.");
    const buf = await request.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 512 * 1024) throw new HttpError("The logo should be under 512 KB.");
    const sig = new Uint8Array(buf.slice(0, 4)), png = sig[0] === 0x89 && sig[1] === 0x50, jpg = sig[0] === 0xff && sig[1] === 0xd8;
    if (!(type === "image/png" ? png : jpg)) throw new HttpError("That file isn't a PNG or JPG.");
    await env.DOCS.put(`logo/${A}`, buf, { metadata: { type } });
    await setKey(env, A, "company_logo", new Date().toISOString());
    return json({ ok: true });
  }
  if (route === "GET /api/settings/logo") {
    const o = env.DOCS ? await env.DOCS.getWithMetadata(`logo/${A}`, "arrayBuffer") : null;
    if (!o || !o.value) throw new HttpError("No logo.", 404);
    return new Response(o.value, { headers: { "content-type": o.metadata?.type === "image/png" ? "image/png" : "image/jpeg", "cache-control": "private, max-age=300", "x-content-type-options": "nosniff", "content-security-policy": "sandbox" } });
  }
  // About you: the signed-in person's own name. Viewers are refused above, like every other change.
  if (route === "PUT /api/me") {
    const b = await body(), name = str(b.name, 80);
    const r = await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name || null, user.user_id).run();
    if (!r.meta.changes) throw new HttpError("No such person.", 404);
    return json({ ok: true });
  }
  // Your data: every table of this account as one JSON file. Owner only. File contents stay in storage (no file keys).
  if (route === "GET /api/export") {
    if (user.role !== "owner") throw new HttpError("Only an Owner can download the data.", 403);
    return exportAll(env, A, url.searchParams.get("format") === "csv" ? "csv" : "json");
  }

  let m;
  if (url.pathname.startsWith("/api/admin/")) { const out = await handleAdmin(request, env, url, user, HttpError); if (out) return json(out); throw new HttpError("Not found.", 404); }
  if (url.pathname.startsWith("/api/people")) { const out = await handlePeople(request, env, url, user, HttpError); if (out) return json(out); }
  if (route === "GET /api/session") return json({ email: user.email, role: user.role, perms: user.perms || [], via: user.via, ...(user.suspended ? { suspended: true } : {}) });
  if (route === "POST /api/account/close") {
    // Owner only (Viewers are refused above). Account 1 and other exempt accounts can't be closed from the app.
    if (user.role !== "owner") throw new HttpError("Only an Owner can close the company.", 403);
    const ac = await env.DB.prepare("SELECT name, plan_status FROM accounts WHERE id = ?").bind(A).first();
    if (!ac || ac.plan_status === "exempt") throw new HttpError("This account can't be closed here. Write to hello@keepstally.com.", 400);
    const b = await body();
    if (String(b.confirm || "").trim().toLowerCase() !== String(ac.name || "").trim().toLowerCase()) throw new HttpError("Type the company's name to close it.");
    await env.DB.batch([
      env.DB.prepare("UPDATE accounts SET plan_status = 'closed', closed_at = ?, portal_allowed = 0 WHERE id = ?").bind(new Date().toISOString(), A),
      env.DB.prepare("DELETE FROM portal_sessions WHERE account_id = ?").bind(A),
    ]);
    const billing = await cancelAtSignup(env, A);   // stop billing: the sign-up service cancels Stripe; retried daily if it fails
    return json({ ok: true, billing });
  }
  if (route === "GET /api/billing") {
    const ac = await env.DB.prepare("SELECT plan_status, paid_through, billed_cents FROM accounts WHERE id = ?").bind(A).first();
    return json({ pay_url: env.BILLING_URL || null, lapsed: !!user.lapsed, plan_status: ac?.plan_status || null, paid_through: ac?.paid_through || null, billed_cents: ac?.billed_cents ?? null });
  }
  if (route === "POST /api/funds") {
    const b = await body();
    // The server makes the fund id: ids are unique across all accounts, so a client id that another
    // company uses must never reach the insert. Any id in the request is ignored.
    if (!str(b.name)) throw new HttpError("The fund needs a name.");
    const slug = str(b.name, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "fund";
    let id = null;
    for (let i = 0; i < 5 && !id; i++) {
      const tryId = `${slug.length < 3 ? "fund-" + slug : slug}-${crypto.randomUUID().slice(0, 8)}`;
      if (!(await env.DB.prepare("SELECT 1 AS y FROM funds WHERE id = ?").bind(tryId).first())) id = tryId;
    }
    if (!id) throw new HttpError("Couldn't make a fund id. Try again.", 409);
    if (b.started_on && !isDate(b.started_on)) throw new HttpError("Start date should be a date.");
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM funds WHERE account_id = ?").bind(A).first();
    // Gap 8: a new fund starts with a template's classes (default: the four-class layout funds use today). Terms stay unset
    // until the owner saves them, so nothing is modelled before then.
    const tpl = TEMPLATES[b.template] || TEMPLATES.four_class;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO funds (account_id, id, name, entity, started_on, sort) VALUES (?, ?, ?, ?, ?, ?)").bind(A, id, str(b.name, 80), str(b.entity, 120), b.started_on || null, (n?.n || 0) + 1),
      ...tpl.classes.map((c, i) => env.DB.prepare("INSERT INTO fund_classes (account_id, fund_id, code, name, kind, sort) VALUES (?, ?, ?, ?, ?, ?)").bind(A, id, c.code, c.name, c.kind, i + 1)),
    ]);
    return json({ ok: true, id });
  }
  // A fund's default assumptions, kept in settings as fund_defaults:<fund id>. Fractions (0.05 = 5%).
  if ((m = url.pathname.match(/^\/api\/funds\/([a-z0-9-]{3,60})\/defaults$/)) && request.method === "PUT") {
    const b = await body(); const a = b.a || {}, out = {};
    if (!(await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, m[1]).first())) throw new HttpError("No such fund.", 404);
    for (const k of FUND_DEFAULT_KEYS) {
      if (a[k] === undefined || a[k] === null || a[k] === "") continue;
      const v = optNum(a[k], k.replace(/_/g, " "));
      if (v < 0 || v >= 1) throw new HttpError(`${k.replace(/_/g, " ")} should be 0% to 99%.`);
      if ((k === "exit_cap" || k === "value_cap") && !(v > 0)) throw new HttpError("Cap rates must be more than 0.");
      out[k] = v;
    }
    await env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, `fund_defaults:${m[1]}`, JSON.stringify(out)).run();
    return json({ ok: true });
  }
  if (request.method === "POST" && url.pathname === "/api/buildings") {
    const b = await body();
    let id = str(b.id, 60); if (!/^[a-z0-9-]{3,60}$/.test(id)) throw new HttpError("Bad building id.");
    // Other companies: the server always adds its own random end, so an id clash can never tell them another company's ids.
    if (A !== 1) id = serverId(id.replace(/-[a-z0-9]{4}$/, ""), 60);
    if (!str(b.name)) throw new HttpError("The building needs a name.");
    if (!STATUSES.includes(b.status)) throw new HttpError("Unknown status.");
    const fund = await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, str(b.fund_id, 60)).first(); if (!fund) throw new HttpError("No such fund.", 404);
    await env.DB.prepare("INSERT INTO buildings (account_id, id, fund_id, name, status, sort, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(A, id, fund.id, str(b.name), b.status, Math.round(optNum(b.sort, "sort") ?? 0), now, user.email).run();
    return json({ ok: true, id });
  }
  if ((m = url.pathname.match(/^\/api\/buildings\/([a-z0-9-]{3,60})$/)) && request.method === "PUT") {
    const b = await body();
    if (!str(b.name)) throw new HttpError("The building needs a name.");
    if (!STATUSES.includes(b.status)) throw new HttpError("Unknown status.");
    if (b.acquired_on && !isDate(b.acquired_on)) throw new HttpError("Purchase date should be a date.");
    if (b.contributed_on && !isDate(b.contributed_on)) throw new HttpError("Contribution date should be a date.");
    const pp = optNum(b.purchase_price, "Purchase price"), cv = optNum(b.contributed_value, "Contributed value");
    if ((pp !== null && pp < 0) || (cv !== null && cv < 0)) throw new HttpError("Prices can't be negative.");
    const r = await env.DB.prepare("UPDATE buildings SET name = ?, address = ?, status = ?, acquired_on = ?, purchase_price = ?, contributed_on = ?, contributed_value = ?, sqft = ?, updated_at = ?, updated_by = ? WHERE id = ? AND account_id = ?")
      .bind(str(b.name), str(b.address || "", 160) || null, b.status, b.acquired_on || null, pp, b.contributed_on || null, cv, optNum(b.sqft, "Square feet"), now, user.email, m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such building.", 404);
    return json({ ok: true });
  }
  if ((m = url.pathname.match(/^\/api\/buildings\/([a-z0-9-]{3,60})\/plan$/)) && request.method === "PUT") {
    const b = await body();
    const plan = cleanPlan(b.plan), planJson = JSON.stringify(plan);
    const probs = planProblems(plan); if (probs.length) throw new HttpError(probs.join(" "));
    const srcUrl = str(b.source_url, 500); if (srcUrl && !/^https:\/\//.test(srcUrl)) throw new HttpError("The source link should start with https://");
    const exists = await env.DB.prepare("SELECT id FROM buildings WHERE account_id = ? AND id = ?").bind(A, m[1]).first(); if (!exists) throw new HttpError("No such building.", 404);
    await env.DB.batch([
      env.DB.prepare("UPDATE buildings SET plan_json = ?, source_label = ?, source_url = ?, plan_as_of = ?, updated_at = ?, updated_by = ? WHERE id = ? AND account_id = ?")
        .bind(planJson, str(b.source_label), srcUrl, now.slice(0, 10), now, user.email, m[1], A),
      // Every saved version is kept, so the plan of record has a history.
      env.DB.prepare("INSERT INTO plan_history (account_id, building_id, plan_json, source_label, source_url, saved_at, saved_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(A, m[1], planJson, str(b.source_label), srcUrl, now, user.email)
    ]);
    return json({ ok: true });
  }
  if ((m = url.pathname.match(/^\/api\/buildings\/([a-z0-9-]{3,60})\/actuals$/)) && request.method === "PUT") {
    const b = await body();
    if (!SOURCES.includes(b.source) || b.source === "keeps_house") throw new HttpError("Unknown source.");
    if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 600) throw new HttpError("Send 1 to 600 months.");
    const exists = await env.DB.prepare("SELECT id FROM buildings WHERE account_id = ? AND id = ?").bind(A, m[1]).first(); if (!exists) throw new HttpError("No such building.", 404);
    const stmts = b.rows.map((r) => {
      if (!isMonth(r.month)) throw new HttpError(`${str(r.month, 20) || "A row"}: month should look like 2026-03.`);
      const vals = MONEY_FIELDS.map((k) => optNum(r[k], k.replace(/_/g, " ")));
      const leased = optNum(r.units_leased, "Units leased"), total = optNum(r.units_total, "Units in building");
      if (leased !== null && total !== null && leased > total) throw new HttpError(`${r.month}: more units leased than in the building.`);
      return env.DB.prepare(`INSERT INTO actuals (account_id, building_id, month, ${MONEY_FIELDS.join(", ")}, units_leased, units_total, source, updated_at, updated_by)
        VALUES (?, ?, ?, ${MONEY_FIELDS.map(() => "?").join(", ")}, ?, ?, ?, ?, ?)
        ON CONFLICT (building_id, month) DO UPDATE SET ${MONEY_FIELDS.map((k) => `${k} = excluded.${k}`).join(", ")},
          units_leased = excluded.units_leased, units_total = excluded.units_total, source = excluded.source, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(A, m[1], r.month, ...vals, leased, total, b.source, now, user.email);
    });
    await env.DB.batch(stmts);
    return json({ ok: true, months: stmts.length });
  }
  // ---------- loans: owner-only, like everything here. No delete: a closed loan is marked paid off. ----------
  if (route === "POST /api/loans") {
    const b = await body();
    let id = str(b.id, 80); if (!/^[A-Za-z0-9-]{3,80}$/.test(id)) throw new HttpError("Bad loan id.");
    if (A !== 1) id = serverId("loan", 80);   // as buildings: never the client's id for other companies
    const L = cleanLoan(b);
    const bid = b.building_id ? str(b.building_id, 60) : null, fid = bid ? null : str(b.fund_id, 60);
    if (!bid && !fid) throw new HttpError("A loan belongs to a building or a fund.");
    if (bid ? !(await env.DB.prepare("SELECT id FROM buildings WHERE account_id = ? AND id = ?").bind(A, bid).first()) : !(await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, fid).first())) throw new HttpError(bid ? "No such building." : "No such fund.", 404);
    const cols = ["account_id", "id", ...LOAN_COLS, "updated_at", "updated_by"];
    const stmts = [env.DB.prepare(`INSERT INTO loans (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).bind(A, id, ...LOAN_COLS.map((k) => (k === "building_id" ? bid : k === "fund_id" ? fid : L[k])), now, user.email)];
    if (L.balance !== null) stmts.push(env.DB.prepare("INSERT INTO loan_balances (account_id, loan_id, balance, as_of, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?)").bind(A, id, L.balance, L.balance_as_of, now, user.email));
    await env.DB.batch(stmts);
    return json({ ok: true, id });
  }
  if ((m = url.pathname.match(/^\/api\/loans\/([A-Za-z0-9-]{3,80})$/)) && request.method === "PUT") {
    const b = await body(); const L = cleanLoan(b);
    const old = await env.DB.prepare("SELECT balance, balance_as_of FROM loans WHERE id = ? AND account_id = ?").bind(m[1], A).first(); if (!old) throw new HttpError("No such loan.", 404);
    const ks = LOAN_COLS.filter((k) => k !== "building_id" && k !== "fund_id");
    const stmts = [env.DB.prepare(`UPDATE loans SET ${ks.map((k) => `${k} = ?`).join(", ")}, updated_at = ?, updated_by = ? WHERE id = ? AND account_id = ?`).bind(...ks.map((k) => L[k]), now, user.email, m[1], A)];
    if (L.balance !== null && (L.balance !== old.balance || L.balance_as_of !== old.balance_as_of)) stmts.push(env.DB.prepare("INSERT INTO loan_balances (account_id, loan_id, balance, as_of, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?)").bind(A, m[1], L.balance, L.balance_as_of, now, user.email));
    await env.DB.batch(stmts);
    return json({ ok: true });
  }
  // The monthly balance update: balance and the date it's as of, nothing else.
  if ((m = url.pathname.match(/^\/api\/loans\/([A-Za-z0-9-]{3,80})\/balance$/)) && request.method === "PUT") {
    const b = await body();
    const bal = optNum(b.balance, "Balance"); if (bal === null || bal < 0) throw new HttpError("Enter the balance.");
    if (!isDate(b.as_of)) throw new HttpError("Give the date the balance is as of.");
    const r = await env.DB.prepare("UPDATE loans SET balance = ?, balance_as_of = ?, updated_at = ?, updated_by = ? WHERE id = ? AND account_id = ?").bind(bal, b.as_of, now, user.email, m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such loan.", 404);
    await env.DB.prepare("INSERT INTO loan_balances (account_id, loan_id, balance, as_of, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?)").bind(A, m[1], bal, b.as_of, now, user.email).run();
    return json({ ok: true });
  }
  // ---------- investors and capital ----------
  if (route === "POST /api/investors" || ((m = url.pathname.match(/^\/api\/investors\/([A-Za-z0-9-]{3,80})$/)) && request.method === "PUT")) {
    const b = await body();
    const name = str(b.name, 120); if (!name) throw new HttpError("Enter the investor's name.");
    const email = str(b.email, 160) || null; if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError("That email doesn't look right.");
    const kind = ["individual", "entity", "gp"].includes(b.kind) ? b.kind : "individual";
    if (request.method === "POST") {
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO investors (account_id, id, name, email, kind, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(A, id, name, email, kind, str(b.notes, 1000), now, user.email).run();
      return json({ ok: true, id });
    }
    const r = await env.DB.prepare("UPDATE investors SET name = ?, email = ?, kind = ?, notes = ? WHERE id = ? AND account_id = ?").bind(name, email, kind, str(b.notes, 1000), m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such investor.", 404);
    return json({ ok: true });
  }
  // ---------- investor notes, history and tasks (gap 5) ----------
  if ((m = url.pathname.match(/^\/api\/investors\/([A-Za-z0-9-]{3,80})\/log$/)) && request.method === "POST") {
    const inv = await env.DB.prepare("SELECT id FROM investors WHERE account_id = ? AND id = ?").bind(A, m[1]).first();
    if (!inv) throw new HttpError("No such investor.", 404);
    const b = await body();
    const kind = ["note", "call", "meeting", "email", "task"].includes(b.kind) ? b.kind : null; if (!kind) throw new HttpError("Pick what kind of entry this is.");
    const text = str(b.text, 2000); if (!text) throw new HttpError("Write the note.");
    if (looksSecret(text)) throw new HttpError(SECRET_MSG);
    const on = str(b.on_date, 10); if (!isDate(on)) throw new HttpError("Enter the date.");
    const due = kind === "task" ? (str(b.due_date, 10) || null) : null; if (due && !isDate(due)) throw new HttpError("Enter the due date as a date.");
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO investor_log (account_id, id, investor_id, kind, on_date, text, due_date, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(A, id, inv.id, kind, on, text, due, now, user.email).run();
    return json({ ok: true, id });
  }
  if ((m = url.pathname.match(/^\/api\/log\/([A-Za-z0-9-]{8,80})$/)) && (request.method === "PUT" || request.method === "DELETE")) {
    const e = await env.DB.prepare("SELECT id, kind FROM investor_log WHERE account_id = ? AND id = ?").bind(A, m[1]).first();
    if (!e) throw new HttpError("No such entry.", 404);
    if (request.method === "DELETE") { await env.DB.prepare("DELETE FROM investor_log WHERE account_id = ? AND id = ?").bind(A, e.id).run(); return json({ ok: true }); }
    const b = await body(); if (e.kind !== "task") throw new HttpError("Only tasks can be marked done.");
    await env.DB.prepare("UPDATE investor_log SET done_at = ?, done_by = ? WHERE account_id = ? AND id = ?").bind(b.done ? now : null, b.done ? user.email : null, A, e.id).run();
    return json({ ok: true });
  }
  // ---------- investor profiles (gap 4) ----------
  // Address, phone, other contacts and how the investor wants to be paid. Never tax IDs or bank numbers.
  if ((m = url.pathname.match(/^\/api\/investors\/([A-Za-z0-9-]{3,80})\/profile$/)) && request.method === "PUT") {
    const inv = await env.DB.prepare("SELECT id FROM investors WHERE account_id = ? AND id = ?").bind(A, m[1]).first();
    if (!inv) throw new HttpError("No such investor.", 404);
    const b = await body();
    const clean = (v, n) => { const s = str(v, n) || ""; if (looksSecret(s)) throw new HttpError(SECRET_MSG); return s || null; };
    const phone = (v) => { const s = str(v, 30) || ""; if (!s) return null; if (!phoneOk(s)) throw new HttpError(phoneSecret(s) ? SECRET_MSG : PHONE_MSG); return formatPhone(s); };
    const email = (v) => { const s = str(v, 160) || ""; if (s && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) throw new HttpError("A contact's email doesn't look right."); return s || null; };
    const payBy = ["check", "ach", "wire", "hold"].includes(b.pay_by) ? b.pay_by : null;
    const contacts = (Array.isArray(b.contacts) ? b.contacts : []).slice(0, 6).map((c) => ({ name: clean(c?.name, 120), role: clean(c?.role, 80), email: email(c?.email), phone: phone(c?.phone) })).filter((c) => c.name || c.email || c.phone);
    await env.DB.prepare("UPDATE investors SET phone = ?, addr1 = ?, addr2 = ?, city = ?, region = ?, postal = ?, country = ?, pay_by = ?, pay_note = ?, contacts = ?, profile_at = ?, profile_by = ? WHERE account_id = ? AND id = ?")
      .bind(phone(b.phone), clean(b.addr1, 160), clean(b.addr2, 160), clean(b.city, 80), clean(b.region, 60), clean(b.postal, 20), clean(b.country, 60), payBy, clean(b.pay_note, 300) || "", JSON.stringify(contacts), now, user.email, A, inv.id).run();
    return json({ ok: true });
  }
  if (route === "POST /api/positions" || ((m = url.pathname.match(/^\/api\/positions\/([A-Za-z0-9-]{3,80})$/)) && request.method === "PUT")) {
    const b = await body();
    // Gap 8: the class must be one of the position's fund's classes (fund_classes), not a fixed list.
    const fundOf = request.method === "POST" ? str(b.fund_id, 60) : (await env.DB.prepare("SELECT fund_id FROM positions WHERE id = ? AND account_id = ?").bind(m[1], A).first())?.fund_id;
    if (!fundOf) throw new HttpError(request.method === "POST" ? "No such fund." : "No such position.", 404);
    const classes = (await env.DB.prepare("SELECT code FROM fund_classes WHERE account_id = ? AND fund_id = ? ORDER BY sort").bind(A, fundOf).all()).results.map((r) => r.code);
    if (!classes.length && !(await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, fundOf).first())) throw new HttpError("No such fund.", 404);
    const cls = classes.includes(b.class) ? b.class : null; if (!cls) throw new HttpError(`Pick a class: ${classes.join(", ") || "add classes on the fund's Terms tab first"}.`);
    const committed = optNum(b.committed, "Commitment"); if (committed !== null && committed < 0) throw new HttpError("Commitment can't be negative.");
    const on = b.committed_on || null; if (on && !isDate(on)) throw new HttpError("Commitment date should be a date.");
    const status = b.status === "exited" ? "exited" : "active";
    if (request.method === "POST") {
      const f = await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, str(b.fund_id, 60)).first(); if (!f) throw new HttpError("No such fund.", 404);
      const i = await env.DB.prepare("SELECT id FROM investors WHERE account_id = ? AND id = ?").bind(A, str(b.investor_id, 80)).first(); if (!i) throw new HttpError("No such investor.", 404);
      // 50 investors a fund for paying companies; above that, "write to us" (no auto-charge). Account 1 (exempt) has no limit.
      const lim = await env.DB.prepare("SELECT a.plan_status AS p, (SELECT COUNT(DISTINCT investor_id) FROM positions WHERE account_id = ? AND fund_id = ? AND investor_id <> ?) AS n FROM accounts a WHERE a.id = ?").bind(A, f.id, i.id, A).first();
      if (lim && lim.p !== "exempt" && lim.n >= PRICE.investors_per_fund) throw new HttpError(OVER_LIMIT, 409);
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO positions (account_id, id, fund_id, investor_id, class, committed, committed_on, status, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(A, id, f.id, i.id, cls, committed, on, status, str(b.notes, 1000), now, user.email).run();
      return json({ ok: true, id });
    }
    const r = await env.DB.prepare("UPDATE positions SET class = ?, committed = ?, committed_on = ?, status = ?, notes = ? WHERE id = ? AND account_id = ?").bind(cls, committed, on, status, str(b.notes, 1000), m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such position.", 404);
    return json({ ok: true });
  }
  if (route === "POST /api/capital") {
    const b = await body();
    const p = await env.DB.prepare("SELECT id, class FROM positions WHERE id = ? AND account_id = ?").bind(str(b.position_id, 80), A).first(); if (!p) throw new HttpError("No such position.", 404);
    const kind = ["contribution", "distribution"].includes(b.kind) ? b.kind : null; if (!kind) throw new HttpError("Pick contribution or distribution.");
    const bucket = kind === "distribution" ? (["pref", "capital", "profit", "compensation"].includes(b.bucket) ? b.bucket : null) : null;
    if (kind === "distribution" && !bucket) throw new HttpError("Say what the payment was: preferred return, capital back, profit or GP compensation.");
    if (bucket === "pref" && !["A", "A+"].includes(p.class)) throw new HttpError("Only Class A and A+ have a preferred return.");
    if (bucket === "compensation" && p.class !== "GP") throw new HttpError("GP compensation goes on the GP's position.");
    const amount = optNum(b.amount, "Amount"); if (!(amount > 0)) throw new HttpError("Enter an amount above $0.");
    if (!isDate(b.on_date)) throw new HttpError("Give the date.");
    const source = str(b.source, 200); if (!source) throw new HttpError("Say which document or record this comes from.");
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO capital_txns (account_id, id, position_id, kind, bucket, amount, on_date, source, source_url, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(A, id, p.id, kind, bucket, amount, b.on_date, source, str(b.source_url, 500), str(b.notes, 1000), now, user.email).run();
    return json({ ok: true, id });
  }
  if ((m = url.pathname.match(/^\/api\/capital\/([A-Za-z0-9-]{3,80})$/)) && request.method === "DELETE") {
    const r = await env.DB.prepare("DELETE FROM capital_txns WHERE id = ? AND account_id = ?").bind(m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such entry.", 404);
    return json({ ok: true });
  }
  if ((m = url.pathname.match(/^\/api\/funds\/([a-z0-9-]{3,60})\/terms$/)) && request.method === "PUT") {
    if (!(await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, m[1]).first())) throw new HttpError("No such fund.", 404);
    const b = await body(); const t = b.terms || {}; const out = {};
    if (t.version === 2) {
      // Gap 8: the fund's own classes and steps. Checked here with the same rules the screen uses (problemsV2).
      const V = cleanV2(t), problems = problemsV2(V);
      if (problems.length) throw new HttpError(problems[0]);
      const used = (await env.DB.prepare("SELECT DISTINCT class FROM positions WHERE account_id = ? AND fund_id = ?").bind(A, m[1]).all()).results.map((r) => r.class);
      const gone = used.filter((c) => !V.classes.some((x) => x.code === c));
      if (gone.length) throw new HttpError(`Class ${gone[0]} still has positions. Move them before you remove it.`);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM fund_classes WHERE account_id = ? AND fund_id = ?").bind(A, m[1]),
        ...V.classes.map((c, i) => env.DB.prepare("INSERT INTO fund_classes (account_id, fund_id, code, name, kind, sort) VALUES (?, ?, ?, ?, ?, ?)").bind(A, m[1], c.code, c.name, c.kind, i + 1)),
        env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, `fund_terms:${m[1]}`, JSON.stringify(V)),
      ]);
      return json({ ok: true });
    }
    for (const k of ["a_pref", "b_hurdle", "b_split_1", "b_split_2", "b_break"]) { const v = optNum(t[k], k); if (v === null) { if (k === "b_break") out.b_break = null; continue; } if (v < 0 || v > 1) throw new HttpError("Percentages are between 0% and 100%."); out[k] = v; }
    out.a_pref_compound = t.a_pref_compound === true || t.a_pref_compound === "true";
    const up = optNum(t.unit_price, "Unit price"); if (up !== null) { if (!(up > 0)) throw new HttpError("Unit price should be above $0."); out.unit_price = up; }
    out.source = str(t.source, 300) || DEFAULT_TERMS.source;
    await env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, `fund_terms:${m[1]}`, JSON.stringify(out)).run();
    return json({ ok: true });
  }
  const linked = () => { if (A !== 1) throw new HttpError("This account has no Keeps House or repairs connection yet.", 404); };   // Worker-level links serve account 1 only
  if (route === "POST /api/sync/keeps-house") { linked(); return json(await syncKeepsHouseAny(env, user.email)); }
  // ---------- investor portal, documents, emails (phase 3) ----------
  if ((m = url.pathname.match(/^\/api\/investors\/([A-Za-z0-9-]{3,80})\/portal$/)) && request.method === "PUT") {
    const b = await body(); const on = b.on === true;
    const inv = await env.DB.prepare("SELECT id, email FROM investors WHERE id = ? AND account_id = ?").bind(m[1], A).first(); if (!inv) throw new HttpError("No such investor.", 404);
    if (on && !inv.email) throw new HttpError("Add the investor's email first. The sign-in code goes there.");
    await env.DB.prepare("UPDATE investors SET portal_on = ?, portal_on_at = ? WHERE id = ? AND account_id = ?").bind(on ? 1 : 0, now, m[1], A).run();
    if (!on) await env.DB.prepare("DELETE FROM portal_sessions WHERE investor_id = ? AND account_id = ?").bind(m[1], A).run();
    await env.DB.prepare("INSERT INTO portal_log (account_id, investor_id, event, detail, at) VALUES (?, ?, ?, ?, ?)").bind(A, m[1], on ? "access_on" : "access_off", user.email, now).run();
    return json({ ok: true });
  }
  if ((m = url.pathname.match(/^\/api\/investors\/([A-Za-z0-9-]{3,80})\/portal-log$/)) && request.method === "GET") {
    if (!(await env.DB.prepare("SELECT id FROM investors WHERE account_id = ? AND id = ?").bind(A, m[1]).first())) throw new HttpError("No such investor.", 404);
    return json({ log: (await env.DB.prepare("SELECT event, detail, at, ip, ua FROM portal_log WHERE investor_id = ? AND account_id = ? ORDER BY id DESC LIMIT 50").bind(m[1], A).all()).results });
  }
  if ((m = url.pathname.match(/^\/api\/portal-preview\/([A-Za-z0-9-]{3,80})$/)) && request.method === "GET") {
    if (user.role !== "owner") throw new HttpError("Only an Owner can see what an investor sees.", 403); 
    const out = await investorPayload(env, m[1], A); if (!out) throw new HttpError("No such investor.", 404);
    return json({ ...out, preview: true });
  }
  // ---------- K-1 import ----------
  // The Owner uploads the K-1s the CPA prepared, one request for each file, after confirming which investor each file is
  // for. Private storage (DOCS doc/<account>/<id>), never shown to an investor (see k1Gate in portal.js), no email or
  // notice of any kind, and nothing of the file (content, name, investor) in a log. The original file name is not kept.
  if (route === "POST /api/k1") {
    if (user.role !== "owner") throw new HttpError("Only an Owner can add K-1s.", 403);
    if (!env.DOCS) throw new HttpError("Document storage isn't set up yet (KV binding DOCS).", 503);
    const fd = await request.formData().catch(() => null); if (!fd) throw new HttpError("Bad upload.");
    if (fd.get("confirmed") !== "1") throw new HttpError("Confirm which investor this K-1 is for.");
    const file = fd.get("file"); if (!file || typeof file === "string") throw new HttpError("Choose a PDF.");
    if (file.size > 20 * 1024 * 1024) throw new HttpError("Files up to 20 MB.");
    const buf = await file.arrayBuffer(), head = new Uint8Array(buf.slice(0, 5));
    if (String.fromCharCode(...head) !== "%PDF-") throw new HttpError("K-1s must be PDF files.");
    const year = Number(fd.get("tax_year")), thisYear = Number(now.slice(0, 4));
    if (!Number.isInteger(year) || year < 2000 || year > thisYear) throw new HttpError("Pick the tax year.");
    const fund = await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, str(fd.get("fund_id"), 60)).first(); if (!fund) throw new HttpError("No such fund.", 404);
    const inv = await env.DB.prepare("SELECT i.id FROM investors i WHERE i.account_id = ? AND i.id = ? AND EXISTS (SELECT 1 FROM positions p WHERE p.account_id = i.account_id AND p.investor_id = i.id AND p.fund_id = ?)").bind(A, str(fd.get("investor_id"), 80), fund.id).first();
    if (!inv) throw new HttpError("That investor has no position in this fund.", 404);
    const id = crypto.randomUUID(), key = `doc/${A}/${id}`;
    await env.DOCS.put(key, buf);
    await env.DB.prepare("INSERT INTO documents (account_id, id, fund_id, investor_id, title, file_key, file_name, mime, size, shared, uploaded_at, uploaded_by, doc_type, tax_year) VALUES (?, ?, ?, ?, ?, ?, ?, 'application/pdf', ?, 0, ?, ?, 'k1', ?)")
      .bind(A, id, fund.id, inv.id, `K-1, tax year ${year}`, key, `k1-${year}.pdf`, file.size, now, user.email, year).run();
    return json({ ok: true, id });
  }
  // Owner only, and only when the operator has set K1_PORTAL_ALLOWED=yes.
  if (route === "PUT /api/settings/k1-portal") {
    if (user.role !== "owner") throw new HttpError("Only an Owner can change this.", 403);
    const b = await body();
    if (b.on && !k1PortalAllowed(env)) throw new HttpError("K-1s stay private for now. This opens after your CPA or lawyer confirms the electronic consent rules.", 409);
    await setKey(env, A, "k1_portal", b.on ? "on" : "off");
    return json({ ok: true });
  }
  if (route === "POST /api/documents") {
    if (!env.DOCS) throw new HttpError("Document storage isn't set up yet (KV binding DOCS).", 503);
    const fd = await request.formData().catch(() => null); if (!fd) throw new HttpError("Bad upload.");
    const file = fd.get("file"); if (!file || typeof file === "string") throw new HttpError("Choose a file.");
    if (file.size > 20 * 1024 * 1024) throw new HttpError("Files up to 20 MB.");
    const okType = ["application/pdf", "image/png", "image/jpeg", "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
    if (!okType.includes(file.type)) throw new HttpError("PDF, Word, Excel, CSV, PNG or JPEG only.");
    const fund = await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, str(fd.get("fund_id"), 60)).first(); if (!fund) throw new HttpError("No such fund.", 404);
    const invId = str(fd.get("investor_id"), 80) || null;
    if (invId && !(await env.DB.prepare("SELECT id FROM investors WHERE account_id = ? AND id = ?").bind(A, invId).first())) throw new HttpError("No such investor.", 404);
    const id = crypto.randomUUID(), key = `doc/${A}/${id}`;   // account-prefixed key
    await env.DOCS.put(key, await file.arrayBuffer());
    await env.DB.prepare("INSERT INTO documents (account_id, id, fund_id, investor_id, title, file_key, file_name, mime, size, shared, uploaded_at, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)")
      .bind(A, id, fund.id, invId, str(fd.get("title"), 160) || file.name, key, str(file.name, 160), file.type, file.size, now, user.email).run();
    return json({ ok: true, id });
  }
  if ((m = url.pathname.match(/^\/api\/documents\/([A-Za-z0-9-]{8,80})$/)) && request.method === "PUT") {
    const b = await body();
    if (b.shared) { const k = await env.DB.prepare("SELECT doc_type FROM documents WHERE id = ? AND account_id = ?").bind(m[1], A).first();
      if (k?.doc_type === "k1" && !(k1PortalAllowed(env) && (await env.DB.prepare("SELECT value FROM settings WHERE account_id = ? AND key = 'k1_portal'").bind(A).first())?.value === "on")) throw new HttpError("K-1s can't be shown to investors yet. They stay private until your CPA or lawyer confirms the electronic consent rules.", 409); }
    const r = await env.DB.prepare("UPDATE documents SET shared = ?, title = COALESCE(?, title) WHERE id = ? AND account_id = ?").bind(b.shared ? 1 : 0, str(b.title, 160) || null, m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such document.", 404);
    return json({ ok: true });
  }
  const PER_INV = "Signatures are tracked per investor. Add this investor's copy on their page, then track it there.";
  // ---------- signature status (gap 3, free option: no e-sign provider) ----------
  // Draft and Sent are set by hand: the owner sends documents himself. Signed is set only by uploading the signed copy.
  if ((m = url.pathname.match(/^\/api\/documents\/([A-Za-z0-9-]{8,80})\/sign$/)) && request.method === "PUT") {
    const b = await body(); const st = b.status === "draft" || b.status === "sent" ? b.status : null;
    const d = await env.DB.prepare("SELECT id, investor_id, sign_status, signed_from, doc_type FROM documents WHERE id = ? AND account_id = ?").bind(m[1], A).first();
    if (!d) throw new HttpError("No such document.", 404);
    if (d.signed_from) throw new HttpError("This is a signed copy. Its status comes from the original.");
    if (d.doc_type === "k1") throw new HttpError("K-1s aren't signed here.");   // a K-1 never gets a signed copy, so nothing slips past the K-1 hold
    if (!d.investor_id) throw new HttpError(PER_INV);
    if (d.sign_status === "signed") throw new HttpError("It's signed. Delete the signed copy first to change this.");
    await env.DB.prepare("UPDATE documents SET sign_status = ?, sign_sent_at = ? WHERE id = ? AND account_id = ?").bind(st, st === "sent" ? str(b.sent_on, 10) || now.slice(0, 10) : null, m[1], A).run();
    return json({ ok: true });
  }
  if ((m = url.pathname.match(/^\/api\/documents\/([A-Za-z0-9-]{8,80})\/signed$/)) && request.method === "POST") {
    if (!env.DOCS) throw new HttpError("Document storage isn't set up yet (KV binding DOCS).", 503);
    const orig = await env.DB.prepare("SELECT * FROM documents WHERE id = ? AND account_id = ?").bind(m[1], A).first();
    if (!orig) throw new HttpError("No such document.", 404);
    if (orig.signed_from) throw new HttpError("This is already a signed copy.");
    if (orig.doc_type === "k1") throw new HttpError("K-1s aren't signed here.");
    if (!orig.investor_id) throw new HttpError(PER_INV);
    if (orig.sign_status === "signed") throw new HttpError("It already has a signed copy. Delete that one first.");
    const fd = await request.formData().catch(() => null); if (!fd) throw new HttpError("Bad upload.");
    const file = fd.get("file"); if (!file || typeof file === "string") throw new HttpError("Choose the signed file.");
    if (file.size > 20 * 1024 * 1024) throw new HttpError("Files up to 20 MB.");
    if (!["application/pdf", "image/png", "image/jpeg"].includes(file.type)) throw new HttpError("Signed copies: PDF, PNG or JPEG only.");
    const on = /^\d{4}-\d{2}-\d{2}$/.test(str(fd.get("signed_on"), 10)) ? str(fd.get("signed_on"), 10) : now.slice(0, 10);
    if (on > now.slice(0, 10)) throw new HttpError("The signed date can't be in the future.");
    const invId = orig.investor_id;   // the signed copy is filed to the same investor
    const id = crypto.randomUUID(), key = `doc/${A}/${id}`;
    await env.DOCS.put(key, await file.arrayBuffer());
    await env.DB.batch([
      env.DB.prepare("INSERT INTO documents (account_id, id, fund_id, investor_id, title, file_key, file_name, mime, size, shared, uploaded_at, uploaded_by, signed_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)")
        .bind(A, id, orig.fund_id, invId, `${orig.title} (signed)`.slice(0, 160), key, str(file.name, 160), file.type, file.size, now, user.email, orig.id),
      env.DB.prepare("UPDATE documents SET sign_status = 'signed', signed_at = ?, signed_doc_id = ? WHERE id = ? AND account_id = ?").bind(on, id, orig.id, A),
    ]);
    return json({ ok: true, id });
  }
  if ((m = url.pathname.match(/^\/api\/documents\/([A-Za-z0-9-]{8,80})$/)) && request.method === "DELETE") {
    const d = await env.DB.prepare("SELECT file_key, signed_from FROM documents WHERE id = ? AND account_id = ?").bind(m[1], A).first();
    if (!d) throw new HttpError("No such document.", 404);
    if (env.DOCS) await env.DOCS.delete(d.file_key);
    await env.DB.prepare("DELETE FROM documents WHERE id = ? AND account_id = ?").bind(m[1], A).run();
    if (d.signed_from) await env.DB.prepare("UPDATE documents SET sign_status = 'sent', signed_at = NULL, signed_doc_id = NULL WHERE id = ? AND account_id = ?").bind(d.signed_from, A).run();
    await env.DB.prepare("UPDATE documents SET signed_from = NULL WHERE signed_from = ? AND account_id = ?").bind(m[1], A).run().catch(() => {});
    return json({ ok: true });
  }
  if ((m = url.pathname.match(/^\/api\/documents\/([A-Za-z0-9-]{8,80})\/file$/)) && request.method === "GET") {
    const d = await env.DB.prepare("SELECT * FROM documents WHERE id = ? AND account_id = ?").bind(m[1], A).first();
    if (!d || !env.DOCS) throw new HttpError("Not found.", 404);
    const f = await env.DOCS.get(d.file_key, "arrayBuffer"); if (!f) throw new HttpError("Not found.", 404);
    return new Response(f, { headers: { "content-type": d.mime, "content-disposition": `attachment; filename="${d.file_name.replace(/[^A-Za-z0-9 ._-]/g, "")}"`, "cache-control": "no-store" } });
  }
  // ---------- capital calls (gap 2) ----------
  // The owner enters each amount and the due date; the app drafts one notice per investor. Each goes only when he presses
  // its Send. The app never collects money and keeps no payment details.
  if ((m = url.pathname.match(/^\/api\/funds\/([a-z0-9-]{3,60})\/calls$/)) && request.method === "POST") {
    const fund = await env.DB.prepare("SELECT id, name FROM funds WHERE account_id = ? AND id = ?").bind(A, m[1]).first();
    if (!fund) throw new HttpError("No such fund.", 404);
    const b = await body();
    const callDate = str(b.call_date, 10), due = str(b.due_date, 10);
    if (!isDate(callDate) || !isDate(due)) throw new HttpError("Enter the call date and the due date.");
    if (due < callDate) throw new HttpError("The due date can't be before the call date.");
    const purpose = str(b.purpose, 200) || "";
    if (/\d[\d\s-]{7,}\d/.test(purpose)) throw new HttpError("Leave out account or routing numbers. The notice asks investors to reply for payment instructions.");
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 200).map((l) => ({ position_id: str(l.position_id, 80), amount: Math.round(Number(l.amount) * 100) / 100 }));
    if (lines.some((l) => !Number.isFinite(l.amount) || l.amount < 0 || l.amount > 1e9)) throw new HttpError("Amounts should be dollar figures.");
    const use = lines.filter((l) => l.amount > 0);
    if (!use.length) throw new HttpError("Enter an amount for at least one investor.");
    const id = crypto.randomUUID(), stmts = [], skipped = [];
    let drafts = 0;
    const signer = str(b.signer, 80), basis = str(b.basis, 60) || "";
    if (/\d{6,}/.test(basis)) throw new HttpError("Name the section, for example a section number of the fund agreement.");
    stmts.push(env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, `call_basis:${fund.id}`, basis));
    if (!signer) throw new HttpError("Enter the name investors should call to confirm bank details.");
    stmts.push(env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, `call_signer:${fund.id}`, signer));
    stmts.push(env.DB.prepare("INSERT INTO capital_calls (account_id, id, fund_id, call_date, due_date, purpose, total, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(A, id, fund.id, callDate, due, purpose, Math.round(use.reduce((s, l) => s + l.amount, 0) * 100) / 100, now, user.email));
    for (const l of use) {
      const p = await env.DB.prepare("SELECT p.id, p.investor_id, p.committed, i.name, i.email, (SELECT COALESCE(SUM(t.amount), 0) FROM capital_txns t WHERE t.account_id = p.account_id AND t.position_id = p.id AND t.kind = 'contribution') AS contributed FROM positions p JOIN investors i ON i.id = p.investor_id AND i.account_id = p.account_id WHERE p.account_id = ? AND p.id = ? AND p.fund_id = ?").bind(A, l.position_id, fund.id).first();
      if (!p) throw new HttpError("That investor isn't in this fund.", 404);
      let eid = null;
      if (p.email) {
        eid = crypto.randomUUID(); drafts++;
        const n = callNotice({ fund: fund.name, first: p.name.split(" ")[0], amount: l.amount, due, purpose, basis, signer });
        stmts.push(env.DB.prepare("INSERT INTO emails (account_id, id, fund_id, investor_id, to_email, subject, body, status, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)")
          .bind(A, eid, fund.id, p.investor_id, p.email, n.subject, n.body, now, user.email));
      } else skipped.push(p.name);
      stmts.push(env.DB.prepare("INSERT INTO capital_call_lines (account_id, call_id, position_id, investor_id, amount, email_id) VALUES (?, ?, ?, ?, ?, ?)").bind(A, id, p.id, p.investor_id, l.amount, eid));
    }
    await env.DB.batch(stmts);
    return json({ ok: true, id, drafts, skipped });
  }
  if ((m = url.pathname.match(/^\/api\/calls\/([A-Za-z0-9-]{8,80})$/)) && request.method === "DELETE") {
    const c = await env.DB.prepare("SELECT id FROM capital_calls WHERE account_id = ? AND id = ?").bind(A, m[1]).first();
    if (!c) throw new HttpError("No such capital call.", 404);
    const sent = await env.DB.prepare("SELECT COUNT(*) AS n FROM emails WHERE account_id = ? AND status <> 'draft' AND id IN (SELECT email_id FROM capital_call_lines WHERE account_id = ? AND call_id = ?)").bind(A, A, c.id).first();
    if (sent?.n) throw new HttpError("A notice for this call has gone out, so the call stays on record.");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM emails WHERE account_id = ? AND status = 'draft' AND id IN (SELECT email_id FROM capital_call_lines WHERE account_id = ? AND call_id = ?)").bind(A, A, c.id),
      env.DB.prepare("DELETE FROM capital_call_lines WHERE account_id = ? AND call_id = ?").bind(A, c.id),
      env.DB.prepare("DELETE FROM capital_calls WHERE account_id = ? AND id = ?").bind(A, c.id)
    ]);
    return json({ ok: true });
  }
  // First-run guide: which steps the Owner skipped, and whether the guide is hidden. Never account 1.
  if (route === "PUT /api/settings/first-run") {
    if (A === 1) throw new HttpError("Not found.", 404);
    if (user.role !== "owner") throw new HttpError("Only an Owner can change this.", 403);
    const b = await body();
    const v = { skip: [...new Set((Array.isArray(b.skip) ? b.skip : []).map(Number).filter((n) => [1, 2, 3].includes(n)))], hidden: !!b.hidden };
    await setKey(env, A, "first_run", JSON.stringify(v));
    return json({ ok: true, ...v });
  }
  if (route === "PUT /api/settings/call-notices") {
    const b = await body(); const v = b.approved ? { approved: true, by: user.email, at: now } : { approved: false, by: user.email, at: now };
    await env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (?, 'call_notices_approved', ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(A, JSON.stringify(v)).run();
    return json({ ok: true, ...v });
  }
  if (route === "POST /api/emails") {
    const b = await body();
    const subject = str(b.subject, 200), text = String(b.body ?? "").slice(0, 20000).trim();
    if (!subject || !text) throw new HttpError("Write a subject and a message.");
    const ids = Array.isArray(b.investor_ids) ? b.investor_ids.slice(0, 200).map((x) => str(x, 80)) : [];
    if (!ids.length) throw new HttpError("Pick at least one investor.");
    if (A !== 1 && hasBankNumber(subject + " " + text)) throw new HttpError("Leave out account or routing numbers. Ask investors to call you for payment details.");
    const fund = await env.DB.prepare("SELECT id FROM funds WHERE account_id = ? AND id = ?").bind(A, str(b.fund_id, 60)).first(); if (!fund) throw new HttpError("No such fund.", 404);
    const made = [], skipped = [];
    for (const id of ids) {
      const inv = await env.DB.prepare("SELECT id, name, email FROM investors WHERE id = ? AND account_id = ?").bind(id, A).first();
      if (!inv || !inv.email) { skipped.push(inv?.name || id); continue; }
      const eid = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO emails (account_id, id, fund_id, investor_id, to_email, subject, body, status, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)")
        .bind(A, eid, fund.id, inv.id, inv.email, subject, text.replace(/\{name\}/g, inv.name.split(" ")[0]), now, user.email).run();
      made.push(eid);
    }
    return json({ ok: true, drafts: made.length, skipped });
  }
  if ((m = url.pathname.match(/^\/api\/emails\/([A-Za-z0-9-]{8,80})$/)) && request.method === "DELETE") {
    const r = await env.DB.prepare("DELETE FROM emails WHERE id = ? AND account_id = ? AND status <> 'sent'").bind(m[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such draft.", 404);
    return json({ ok: true });
  }
  // The owner presses Send on this one email. Nothing is ever sent without this call.
  if ((m = url.pathname.match(/^\/api\/emails\/([A-Za-z0-9-]{8,80})\/send$/)) && request.method === "POST") {
    const e = await env.DB.prepare("SELECT * FROM emails WHERE id = ? AND account_id = ?").bind(m[1], A).first();
    if (!e) throw new HttpError("No such email.", 404);
    if (e.status === "sent") throw new HttpError("Already sent.");
    // Capital request notices stay blocked until the owner records the attorney's approval of the template.
    const isNotice = await env.DB.prepare("SELECT 1 AS y FROM capital_call_lines WHERE account_id = ? AND email_id = ?").bind(A, e.id).first().catch(() => null);
    if (isNotice) { const ok = await env.DB.prepare("SELECT value FROM settings WHERE account_id = ? AND key = 'call_notices_approved'").bind(A).first(); let v = {}; try { v = JSON.parse(ok?.value || "{}"); } catch {}
      if (!v.approved) throw new HttpError("Attorney review of the notice template is pending. Mark it approved in Settings once the attorney approves."); }
    // Other companies: at most 200 emails a day, no bank numbers, their name on it and replies to the sender.
    let extra = {}, text = e.body;
    if (A !== 1) {
      if (hasBankNumber(e.subject + " " + e.body)) throw new HttpError("Leave out account or routing numbers. Ask investors to call you for payment details.");
      const day = new Date(Date.now() - 864e5).toISOString();
      const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM emails WHERE account_id = ? AND status = 'sent' AND sent_at > ?").bind(A, day).first()).n;
      if (n >= 200) throw new HttpError("This company has sent 200 emails in the last day. Try again tomorrow.", 429);
      const co = (await env.DB.prepare("SELECT name FROM accounts WHERE id = ?").bind(A).first())?.name;
      extra = { from: `${fromName(co) || "Keeps Tally"} via Keeps Tally <hello@keepstally.com>`, reply_to: user.email };
      text = e.body + companyFooter(co);
    }
    try {
      const pid = await sendMail(env, { to: e.to_email, subject: e.subject, text, ...extra });
      await env.DB.prepare("UPDATE emails SET status = 'sent', sent_at = ?, sent_by = ?, provider_id = ?, error = NULL WHERE id = ? AND account_id = ?").bind(now, user.email, pid, e.id, A).run();
      return json({ ok: true });
    } catch (x) {
      await env.DB.prepare("UPDATE emails SET status = 'failed', error = ? WHERE id = ? AND account_id = ?").bind(String(x.message).slice(0, 300), e.id, A).run();
      throw new HttpError(x.message, 502);
    }
  }
  if (route === "POST /api/sync/repairs") { linked(); return json(await syncRepairs(env, user.email)); }
  if (route === "GET /api/keeps-house/compare") { linked(); return json(await compareApiToDb(env)); }
  if (route === "GET /api/keeps-house/status") { linked(); return json({ ...(await apiStatus(env)), database_fallback: !apiConfigured(env) && !!env.KH, url: env.KEEPS_HOUSE_URL || null }); }

  if ((m = url.pathname.match(/^\/api\/buildings\/([a-z0-9-]{3,60})\/actuals\/(\d{4}-\d{2})$/)) && request.method === "DELETE") {
    const r = await env.DB.prepare("DELETE FROM actuals WHERE building_id = ? AND month = ? AND account_id = ?").bind(m[1], m[2], A).run();
    if (!r.meta.changes) throw new HttpError("No such month.", 404);
    return json({ ok: true });
  }
  throw new HttpError("Not found.", 404);
}

const SIGNIN_ASSETS = /^\/(signin\.html|signin|signin\.js|kw\/kw-signin\.js|kw\/kw\.css|theme\.js|wordmark\.js|funds\.css|kh\/[a-z0-9.-]+\.(css|js)|icon[a-z0-9-]*\.(svg|png)|fonts\/[^/]+|robots\.txt|manifest\.webmanifest)$/;

// A server-made id: a short base plus 8 random characters.
function serverId(base, max) { const r = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join(""); return `${String(base || "x").slice(0, max - 9).replace(/-+$/, "") || "x"}-${r}`; }
// Pass-through to share and sign without this host's cookies or Authorization (the investor session never leaves Keeps Tally).
const noCookies = (request) => { const h = new Headers(request.headers); h.delete("cookie"); h.delete("authorization"); return new Request(request, { headers: h }); };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Company addresses (off until COMPANY_DOMAIN is set). A company's investor address is its own portal, limited to
    // that company; a company's staff address is the app, limited to that company. An unknown name gets a plain 404.
    const hk = hostKind(hostOf(request, url, env), env);
    if (hk.kind === "none") return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    if (hk.kind === "portal" && hk.account === 1) env = withAccount(env, "PORTAL_ACCOUNT", 1);   // my.: the operator's own investors only; share and sign pages below as before
    else if (hk.kind === "portal") {
      const acct = await accountBySlug(env, hk.slug);
      if (!acct) return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
      try { return await handlePortal(request, withAccount(env, "PORTAL_ACCOUNT", acct), url); }
      catch (e) { console.error(e); return json({ error: "Something went wrong. Try again." }, 500); }
    }
    if (hk.kind === "staff") {
      const acct = await accountBySlug(env, hk.slug);
      if (!acct) return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
      env = withAccount(withAccount(env, "HOST_ACCOUNT", acct), "HOST_AT", staffUrl(env, hk.slug));   // HOST_AT: this address, for Keeps Watch (&at= and redeem)
    }
    // The old investor host: 301 to the same path on my. (kept for at least a year).
    if (env.PORTAL_HOST && String(env.PORTAL_OLD_HOSTS || "").split(",").map((x) => x.trim()).filter(Boolean).includes(url.hostname)) {
      return new Response(null, { status: 301, headers: { location: `https://${env.PORTAL_HOST}${url.pathname}${url.search}`, "cache-control": "max-age=3600" } });
    }
    // my.: the reader and signer pages of share and sign, passed whole to their own Workers. Nothing else of theirs.
    if (env.PORTAL_HOST && url.hostname === env.PORTAL_HOST) {
      if (/^\/d\/[A-Za-z0-9_-]{43}(\/(file|email))?$/.test(url.pathname) && env.LINKS) return env.LINKS.fetch(noCookies(request));
      if (/^\/s\/[A-Za-z0-9_-]{43}(\/(file|sign|decline|record))?$/.test(url.pathname) && env.SIGN) return env.SIGN.fetch(noCookies(request));
    }
    // The investor portal has its own host, outside Cloudflare Access, with its own sign-in. Nothing else is served there.
    if (env.PORTAL_HOST && url.hostname === env.PORTAL_HOST) {
      // my. is the operator's own investors only, whether or not company addresses are on.
      try { return await handlePortal(request, withAccount(env, "PORTAL_ACCOUNT", 1), url); }
      catch (e) { console.error(e); return json({ error: "Something went wrong. Try again." }, 500); }
    }
    // Local tests only: run the daily delete for one account now (never on a real host).
    if (env.DEV_NO_AUTH === "1" && ["localhost", "127.0.0.1"].includes(url.hostname) && request.method === "POST" && /^\/dev\/delete-closed\/\d+$/.test(url.pathname)) {
      try { return Response.json(await deleteClosedAccount(env, url.pathname.split("/").pop())); } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
    }
    // Create account: the shared Keeps sign-up service, server to server (off unless SIGNUP_SECRET is set).
    if (url.pathname.startsWith("/provision/api/")) {
      try { return await handleProvision(request, env, url); }
      catch (e) { console.error("provision failed"); return json({ error: "Something went wrong. Try again." }, 500); }
    }
    // One-click open from the Keeps Watch account page. Outside Cloudflare Access.
    if (url.pathname === "/keepswatch/open") {
      try { return await kwOpen(request, env); }
      catch (e) { console.error("keepswatch open failed"); return new Response(null, { status: 303, headers: { location: `${url.origin}/signin.html` } }); }
    }
    // Owner sign-in: its API and the few files the sign-in page needs are reachable without a session.
    if (url.pathname.startsWith("/auth/api/")) {
      try { return await handleAuth(request, env, url); }
      catch (e) { console.error(e); return json({ error: "Something went wrong. Try again." }, 500); }
    }
    if (request.method === "GET" && /^\/signin(\.html)?$/.test(url.pathname)) {
      // One sign-in: a signed-out visit to the sign-in page (not an invite or demo link) hops to Keeps Watch first.
      if (oneSignin(env) && !url.searchParams.has("invite") && !url.searchParams.has("demo") && !url.searchParams.has("kw") && !(await ownerSession(request, env).catch(() => null))) {
        const hop = await kwHop(request, env, url, "/").catch(() => null); if (hop) return hop;
      }
      // The Keeps Watch form posts to Keeps Watch, and Keeps Watch checks our Origin, so form-action names it and the
      // referrer policy is strict-origin (with no-referrer a browser would send Origin: null).
      const r = await env.ASSETS.fetch(request), h = new Headers(r.headers);
      const csp = h.get("content-security-policy");
      if (csp && oneSignin(env) && !csp.includes(env.KW_API.replace(/\/$/, ""))) h.set("content-security-policy", csp.replace("form-action 'self'", `form-action 'self' ${env.KW_API.replace(/\/$/, "")}`));
      if (oneSignin(env)) h.set("referrer-policy", "strict-origin");
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (request.method === "GET" && SIGNIN_ASSETS.test(url.pathname)) return env.ASSETS.fetch(request);
    // A typed address like /settings or /settings/team opens that page of the app.
    if (request.method === "GET" && /^\/settings(\/[a-z-]{1,30})?\/?$/.test(url.pathname)) return Response.redirect(new URL(`/#${url.pathname.replace(/\/$/, "")}`, url).toString(), 302);
    const isApi = url.pathname.startsWith("/api/");
    let user;
    try {
      user = await authorize(request, env);
      // A company's own address: only its own people, whatever session they bring. Nothing about the company is said.
      if (env.HOST_ACCOUNT && user.account_id !== env.HOST_ACCOUNT) throw new HttpError("Not found.", 404);
      // A company with its own address works only there: app. no longer shows it. A page on app. goes on to
      // the company's address (where this host-only cookie doesn't go, so they sign in there); anything else is 404.
      // Account 1 never has an own address and stays on app.
      if (!env.HOST_ACCOUNT && user.account_id !== 1 && env.COMPANY_DOMAIN) {
        const sl = (await env.DB.prepare("SELECT slug FROM accounts WHERE id = ?").bind(user.account_id).first().catch(() => null))?.slug;
        if (sl && !isApi && request.method === "GET" && hostOf(request, url, env) === `app.${env.COMPANY_DOMAIN}`) return Response.redirect(`${staffUrl(env, sl)}${url.pathname}${url.search}`, 302);
        if (sl) throw new HttpError("Not found.", 404);
      }
      // Suspended company (Keeps Watch owner console): every staff request is refused except the Owner's data download.
      // Investors (my.) are not affected. Account 1 is never suspended. Checked before the paid-period rule: suspended wins.
      if (user.account_id !== 1) {
        const st = await env.DB.prepare("SELECT kw_state, kw_state_note FROM accounts WHERE id = ?").bind(user.account_id).first().catch(() => null);
        if (st?.kw_state === "suspended") {
          const owner = user.role === "owner";
          const okSusp = owner && request.method === "GET" && ["/api/export", "/api/session"].includes(url.pathname);
          if (!okSusp && url.pathname.startsWith("/api/")) return json({ error: owner ? "This account is paused." : "Ask the owner of your company.", suspended: true, owner, ...(owner ? { note: st.kw_state_note || null, contact: "hello@keepswatch.com" } : {}) }, 403);
          // Pages and their files load as usual (the app needs app.js and its styles to draw the paused page); data comes only through /api/, refused above.
          user.suspended = true;
        }
      }
      if (!user.suspended) {
      // Paid period (Create account). Lapsed: the Owner gets only the payment page and the data download; others get nothing.
      const acct = await env.DB.prepare("SELECT plan_status, paid_through, closed_at FROM accounts WHERE id = ?").bind(user.account_id).first().catch(() => null);
      if (accountState(acct, new Intl.DateTimeFormat("en-CA", { timeZone: env.FUND_TZ || "America/New_York" }).format(new Date())) === "lapsed") {
        const okLapsed = user.role === "owner" && request.method === "GET" && ["/api/billing", "/api/export", "/api/session"].includes(url.pathname);
        if (!okLapsed && url.pathname.startsWith("/api/")) return json(acct.plan_status === "closed" ? { error: "This company is closed.", lapsed: true, closed: true, closed_at: acct.closed_at } : { error: "This account's paid period has ended.", lapsed: true, pay_url: env.BILLING_URL || null }, 402);

        user.lapsed = true;   // pages and their files load as usual; the app draws the payment page
      }
      }
    }
    catch (e) {
      if (isApi) return json({ error: e.message }, e.status || 401);
      // Signed out on a staff page: hop to Keeps Watch (one sign-in across the Keeps apps), else our own sign-in page.
      if ((e.status || 401) === 401 && request.method === "GET") { const hop = await kwHop(request, env, url).catch(() => null); return hop || Response.redirect(`${url.origin}/signin.html`, 302); }
      return new Response(e.message, { status: e.status || 401, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (isApi) {
      try { return await handleApi(request, env, url, user); }
      catch (e) { if (e instanceof HttpError) return json({ error: e.message }, e.status); if (/UNIQUE constraint|PRIMARY KEY/i.test(String(e?.message || e))) return json({ error: "That one already exists. Pick another name or id." }, 409); console.error(e); return json({ error: "Something went wrong. Try again." }, 500); }
    }
    return env.ASSETS.fetch(request);
  },
  // Nightly: pull the last full months from Keeps House.
  async scheduled(event, env, ctx) {
    const fail = (src) => async (e) => { console.error(e); await env.DB.prepare("INSERT INTO sync_log (account_id, source, ran_at, ok, summary) VALUES (1, ?, ?, 0, ?)").bind(src, new Date().toISOString(), String(e.message || e).slice(0, 300)).run().catch(() => {}); };
    ctx.waitUntil(syncKeepsHouseAny(env, "nightly sync").catch(fail("keeps_house")));
    if (repairsConfigured(env)) ctx.waitUntil(syncRepairs(env, "nightly sync").catch(fail("repairs")));
    ctx.waitUntil(runCancels(env).catch((e) => console.error("cancels", e.message)).then(() => runDeletions(env)).catch((e) => console.error("deletions", e.message)));
    if (env.COMPANY_DOMAIN) ctx.waitUntil(backfillSlugs(env).catch((e) => console.error("slugs", e.message)));   // closed companies, 14 days after close
  }
};
