// Keeps Watch sign-in for the owner app. Off unless KEEPS_WATCH is "on".
// The sign-in part on signin.html gets a one-use pass from Keeps Watch; this server redeems it with the app secret,
// then signs in the Keeps Tally user with the same email. Two ways in: (1) a member invited here keeps working as
// before; (2) staff access: a person an owner added in Keeps Watch gets in only if this app's
// company is in the redeem answer AND Keeps Tally is one of the apps that owner gave them. Fail closed on anything
// missing or unknown. The emailed-code sign-in stays beside it for members invited here.
import { sha256 } from "./portal.js";
import { OWNER_COOKIE, userLog } from "./auth.js";

const now = () => new Date().toISOString();
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const CHECK_EVERY = 0; // checked on every request, so a removed person or an ended session loses access at once

// Keeps Watch role -> Keeps Tally role. Tally has only Owner and Viewer; a Tally Owner can raise a Viewer later.
export const KW_ROLE = { owner: "owner", admin: "viewer", staff: "viewer" };
// KW_COMPANIES: "<Keeps Watch company id>=<Tally account id>", comma separated. Set by the operator. Missing means nobody
// gets in through staff access.
export function kwCompanies(env) {
  const map = new Map();
  for (const part of String(env.KW_COMPANIES || "").split(",")) {
    const [c, a] = part.split("=").map((x) => (x || "").trim());
    if (/^c_[A-Za-z0-9_-]{2,60}$/.test(c) && /^[1-9][0-9]{0,8}$/.test(a)) map.set(c, Number(a));
  }
  // Self-serve companies: the sign-up service gives each new account its Keeps Watch company id at
  // provisioning (accounts.kw_company_id). They are read once per request by withKwMap. The operator's setting wins on a clash,
  // and the database never maps anything to account 1.
  for (const [c, a] of env.__kwDb || []) if (!map.has(c) && a !== 1) map.set(c, a);
  return map;
}
export const KW_CO_RE = /^c_[A-Za-z0-9_-]{2,60}$/;
export async function withKwMap(env) {
  if (env.__kwDb) return env;
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT id, kw_company_id FROM accounts WHERE kw_company_id IS NOT NULL AND id <> 1").all()).results || []; } catch { rows = []; }   // no column yet: the operator's setting only
  return Object.assign(Object.create(env), { __kwDb: rows.filter((r) => KW_CO_RE.test(String(r.kw_company_id))).map((r) => [String(r.kw_company_id), Number(r.id)]) });
}
// Suspended company: Keeps Watch's company_states ({ "c_...": { state, note } }) mapped to Tally accounts. Pure.
// Only 'active' and 'suspended' count; anything else (or no field) is skipped, so the last known state stays.
// Account 1 is never suspended, so its entry is dropped here.
export function kwStates(out, env) {
  const map = kwCompanies(env), res = [];
  const cs = out && typeof out.company_states === "object" && out.company_states ? out.company_states : {};
  for (const [cid, v] of Object.entries(cs)) {
    const acct = map.get(String(cid));
    if (!acct || acct === 1 || !v || !["active", "suspended"].includes(v.state)) continue;
    res.push({ account_id: acct, state: v.state, note: typeof v.note === "string" ? v.note.trim().slice(0, 500) || null : null });
  }
  return res;
}
// The company's name as Keeps Watch has it (pass/redeem answers name each company). Saved on the mapped account, so
// Settings > General shows the same name. Names are changed in Keeps Watch, not here.
export async function saveCompanyNames(env, out) {
  const map = kwCompanies(env), ups = [];
  for (const c of (out && Array.isArray(out.companies) ? out.companies : [])) {
    const acct = map.get(String(c?.company_id)), name = typeof c?.company === "string" ? c.company.trim().slice(0, 80) : "";
    if (acct && acct !== 1 && name) ups.push(env.DB.prepare("UPDATE accounts SET name = ? WHERE id = ? AND id <> 1 AND name <> ?").bind(name, acct, name));   // account 1 keeps its own name, as with suspended
  }
  if (ups.length) try { await env.DB.batch(ups); } catch { /* the name waits for the next sign-in */ }
}
export async function saveStates(env, out) {
  const xs = kwStates(out, env); if (!xs.length) return;
  await env.DB.batch(xs.map((x) => env.DB.prepare("UPDATE accounts SET kw_state = ?, kw_state_note = ?, kw_state_at = ? WHERE id = ? AND id <> 1").bind(x.state, x.note, now(), x.account_id))).catch(() => {});
}
// The staff-access rule. Pure: takes the redeem answer and the settings, says yes (with account and role) or why not.
export function kwAdmit(out, env) {
  const map = kwCompanies(env);
  if (!map.size) return { ok: false, why: "no_company_setting" };
  if (!env.KW_APP_ID) return { ok: false, why: "no_app_id" };
  if (!out || !Array.isArray(out.companies)) return { ok: false, why: "no_companies_in_answer" };
  // On a company's own address, take the company that address serves; a person in two companies is never refused there.
  const mine = out.companies.filter((x) => x && map.has(String(x.company_id)));
  const c = (env.HOST_ACCOUNT ? mine.find((x) => map.get(String(x.company_id)) === Number(env.HOST_ACCOUNT)) : null) || mine[0];
  if (!c) return { ok: false, why: "not_in_company" };
  // Keeps Watch lists only the companies where the person has THIS app, so the
  // company being here covers both rules. A 200 alone is not enough: a pass is still made for an app they don't have.
  // If a future answer also names the apps, they must include this app.
  if (Array.isArray(c.apps) && !(c.apps.includes(env.KW_APP_ID) || c.apps.includes("*") || (c.role === "owner" && c.apps.length === 0))) return { ok: false, why: "app_not_given" };
  const role = Object.prototype.hasOwnProperty.call(KW_ROLE, c.role) ? KW_ROLE[c.role] : null;
  if (!role) return { ok: false, why: "unknown_role" };
  return { ok: true, account_id: map.get(String(c.company_id)), role, company_id: String(c.company_id) };
}
// Company addresses. The address this door serves, as Keeps Watch saved it: a company's
// own https://<name>.keepstally.com, or app.<domain> for the companies with no own address (account 1 stays there).
// null while COMPANY_DOMAIN is off: then nothing is sent and nothing is checked, as before.
export function kwAt(env) {
  if (env.HOST_AT) return String(env.HOST_AT);
  const dom = String(env.COMPANY_DOMAIN || "").toLowerCase().replace(/^\.+|\.+$/g, "");
  return dom ? `https://app.${dom}` : null;
}
// The door check. Pure. Keeps Watch's for_company_id must be the company this address serves: on a company's address,
// the company mapped to HOST_ACCOUNT; on app., null. Anything else, or no field at all: no session.
export function kwRightAddress(out, env) {
  if (!kwAt(env)) return true;
  if (!out || !Object.prototype.hasOwnProperty.call(out, "for_company_id")) return false;
  const fc = out.for_company_id;
  if (!env.HOST_ACCOUNT) return fc === null;
  if (typeof fc !== "string") return false;
  const acct = kwCompanies(env).get(fc);
  return acct === env.HOST_ACCOUNT && acct !== 1;
}
const KW_STALE = 60e3; // Keeps Watch unreachable for longer than this: the session ends (fail closed)

export const kwOn = (env) => env.KEEPS_WATCH === "on" && !!env.KW_API && !!env.KW_APP_ID && !!env.KW_APP_SECRET;
const kwFetch = (env, path, body) => fetch(env.KW_API.replace(/\/$/, "") + path, { method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${env.KW_APP_ID}:${String(env.KW_APP_SECRET).trim()}` }, body: JSON.stringify(body) });

// What signin.html needs to show the Keeps Watch card (nothing when it is off).
export function kwConfig(env) { return kwOn(env) ? { keeps_watch: { api: env.KW_API.replace(/\/$/, ""), app: env.KW_APP_ID } } : {}; }

export const KW_NO_APP = "Keeps Tally isn't on for you yet. Ask an owner or admin of your company to give you Keeps Tally."
// Redeem a pass and, if the person may open Keeps Tally, make the session. Shared by the sign-in card and one-click open.
// Answers { token } or { status, error }. Never logs the pass.
async function kwStart(env, pass, request) {
  env = await withKwMap(env);
  let r;
  const at = kwAt(env);
  try { r = await kwFetch(env, "/v1/pass/redeem", { pass: String(pass || "").slice(0, 4096), ...(at ? { at } : {}) }); }
  catch (e) { return { status: 502, error: "Keeps Watch didn't answer. Try again." }; }
  const out = await r.json().catch(() => ({}));
  if (r.status === 403 && out.error === "no_app") {
    // Keeps Watch says no company gave this person Keeps Tally. No session; their old staff row goes.
    await userLog(env, { event: "kw_refused", detail: "no_app", req: request });
    return { status: 403, error: KW_NO_APP, no_app: true };
  }
  if (!r.ok || !out.person || !out.session_id) return { status: 401, error: "That sign-in didn't work. Try again." };
  if (!kwRightAddress(out, env)) {   // a pass for another company's address: no session, nothing saved, no rows changed
    await userLog(env, { event: "kw_refused", detail: "wrong_address", req: request });
    return { status: 401, error: "That sign-in didn't work. Try again." };
  }
  await saveStates(env, out);
  await saveCompanyNames(env, out);
  const email = String(out.person.email || "").toLowerCase();
  let user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  // (1) Invited here: unchanged.
  // On app. with addresses on, only companies with no own address (account 1 among them) can be opened here.
  const onApp = !env.HOST_ACCOUNT && !!kwAt(env), noOwnAddr = " AND account_id IN (SELECT id FROM accounts WHERE slug IS NULL)";
  let mb = user && await env.DB.prepare(`SELECT account_id FROM members WHERE user_id = ? AND source IS NULL AND (? IS NULL OR account_id = ?)${onApp ? noOwnAddr : ""} ORDER BY account_id LIMIT 1`).bind(user.id, env.HOST_ACCOUNT ?? null, env.HOST_ACCOUNT ?? null).first();
  if (!mb) {
    // (2) Staff access from Keeps Watch.
    const ad0 = kwAdmit(out, env);
    let ad = ad0.ok && env.HOST_ACCOUNT && ad0.account_id !== env.HOST_ACCOUNT ? { ok: false, why: "other_company_address" } : ad0;
    if (ad.ok && onApp && ad.account_id !== 1 && (await env.DB.prepare("SELECT slug FROM accounts WHERE id = ?").bind(ad.account_id).first().catch(() => null))?.slug) ad = { ok: false, why: "other_company_address" };
    if (!ad.ok) {
      if (user && !ad0.ok) await env.DB.prepare("DELETE FROM members WHERE user_id = ? AND source = 'keepswatch'").bind(user.id).run(); // no longer allowed: their old row goes (not when they only came to another company's address)
      await userLog(env, { user_id: user?.id, event: "kw_refused", detail: `${email} ${ad.why}`, req: request });
      return { status: 403, error: KW_NO_APP, no_app: true };
    }
    if (!user) { user = { id: crypto.randomUUID() }; await env.DB.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)").bind(user.id, email, String(out.person.name || "").slice(0, 120) || null, now()).run(); }
    // First time: the mapped role. After that the Tally role stays (a Tally Owner may have raised it).
    await env.DB.prepare("INSERT INTO members (account_id, user_id, role, added_at, source, kw_company) VALUES (?, ?, ?, ?, 'keepswatch', ?) ON CONFLICT (account_id, user_id) DO UPDATE SET kw_company = excluded.kw_company")
      .bind(ad.account_id, user.id, ad.role, now(), ad.company_id).run();
    mb = { account_id: ad.account_id };
    await userLog(env, { user_id: user.id, account_id: ad.account_id, event: "kw_staff_in", detail: `${email} ${ad.company_id}`, req: request });
  }
  const token = rand(32);
  await env.DB.prepare("INSERT INTO user_sessions (token_hash, user_id, account_id, created_at, expires_at, last_seen, kw_session_id, kw_checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(await sha256(token), user.id, mb.account_id, now(), new Date(Date.now() + 12 * 3600e3).toISOString(), now(), out.session_id, now()).run();
  await userLog(env, { user_id: user.id, account_id: mb.account_id, event: "signed_in", detail: `keeps watch (${out.method})`, req: request });
  return { token };
}

export async function kwSignIn(request, env) {
  if (!kwOn(env)) return json({ error: "Not found." }, 404);
  const b = (await request.json().catch(() => null)) || {};
  const s = await kwStart(env, b.pass, request);
  if (!s.token) return json({ error: s.error }, s.status);
  return json({ ok: true }, 200, { "set-cookie": `${OWNER_COOKIE}=${s.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200` });
}

// ---------- One sign-in across the Keeps apps ----------
// A signed-out browser on a staff page (or our sign-in page) hops to Keeps Watch: GET KW/go?app=..&state=HASH. Signed in
// there, it comes back to POST /keepswatch/open with a pass and the same state and lands on the page it wanted. Not
// signed in there, Keeps Watch sends it to GET /keepswatch/open, which sets kw_none for 10 seconds and shows our
// sign-in page; that page's form carries a fresh state. HASH is the base64url SHA-256 of a random value kept in the
// kw_hop cookie, so only the browser that started the hop can finish it. kw_none stops every loop. Never on the
// investor portal, public pages, files or API calls. The pass, the state and the cookies are never logged.
export const HOP_COOKIE = "kw_hop", NONE_COOKIE = "kw_none";
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const stateOf = async (value) => b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
// The wanted path: a path on our own address only.
export function safePath(p) {
  p = String(p || "");
  if (!p.startsWith("/") || p.startsWith("//") || p.startsWith("/\\") || p.length > 512 || /[\u0000-\u001f\u007f\\]/.test(p)) return "/";
  return p;
}
const readCookie = (req, name) => (req.headers.get("cookie") || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.[1] || null;
export function readHop(req) {
  const v = readCookie(req, HOP_COOKIE); if (!v) return null;
  const [value, path64] = v.split(".");
  if (!/^[A-Za-z0-9_-]{43}$/.test(value || "")) return null;
  let path = "/"; try { path = safePath(new TextDecoder().decode(Uint8Array.from(atob((path64 || "").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))); } catch {}
  return { value, path };
}
export const hopsOff = (req) => readCookie(req, NONE_COOKIE) === "1";
export async function newHop(path) {
  const value = b64u(crypto.getRandomValues(new Uint8Array(32)));
  return { state: await stateOf(value), cookie: `${HOP_COOKIE}=${value}.${b64u(new TextEncoder().encode(safePath(path)))}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=600` };
}
export const CLEAR_HOP = `${HOP_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0`;
export const CLEAR_NONE = `${NONE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
export const noneFor = (seconds) => `${NONE_COOKIE}=1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
export const oneSignin = (env) => kwOn(env) && env.KW_ONE_SIGNIN === "on";
async function kwUp(env) {
  try { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 1000); const r = await fetch(env.KW_API.replace(/\/$/, "") + "/v1/up", { signal: ctl.signal }); clearTimeout(t); return r.ok; }
  catch { return false; }
}
// A signed-out navigation to a staff page or the sign-in page: hop, or null for our own sign-in page.
export async function kwHop(request, env, url, wanted = null) {
  if (!oneSignin(env) || request.method !== "GET") return null;
  if (request.headers.get("sec-fetch-mode") !== "navigate" || request.headers.get("sec-fetch-dest") !== "document") return null;
  if (hopsOff(request)) return null;                        // just came back, or signed out: no loop
  if (!(await kwUp(env))) return null;                      // Keeps Watch doesn't answer: show the form
  const h = await newHop(wanted ?? (url.pathname + url.search));
  const at = env.HOST_AT ? `&at=${encodeURIComponent(env.HOST_AT)}` : "";   // a company's own address only
  const to = `${env.KW_API.replace(/\/$/, "")}/go?app=${encodeURIComponent(env.KW_APP_ID)}&state=${h.state}${at}`;
  return new Response(null, { status: 302, headers: { location: to, "set-cookie": h.cookie, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
// Our sign-in page: a new kw_hop that keeps the wanted path, and its state for the form.
export async function formHop(request) { const old = readHop(request); return newHop(old ? old.path : "/"); }
// Sign out: end this app session at Keeps Watch, which ends Keeps Watch and every Keeps app in this browser.
export async function kwEnd(env, kwSessionId) {
  if (!kwOn(env) || !kwSessionId) return false;
  try { const r = await kwFetch(env, "/v1/sessions/end", { session_id: kwSessionId }); return r.ok; } catch { return false; }
}

// One-click open from the Keeps Watch account page: a form POST with one field, "pass".
// Only from https://account.keepswatch.com. Success: session, 303 to /. Anything else: 303 to the sign-in page.
// The pass is never logged and never put in an address. The cookie is SameSite=Lax so the 303 to / carries it.
export const KW_OPEN_ORIGIN = "https://account.keepswatch.com";
// Test copies only: KW_ACCOUNT_ORIGIN names the Keeps Watch demo (the copy maker never sets it on a live app).
export const kwOpenOrigin = (env) => (/^https:\/\/[a-z0-9.-]+$/i.test(String(env.KW_ACCOUNT_ORIGIN || "")) ? env.KW_ACCOUNT_ORIGIN : KW_OPEN_ORIGIN);
export async function kwOpen(request, env) {
  const url = new URL(request.url), H = (to, cookies = []) => { const h = new Headers({ location: `${url.origin}${to}`, "cache-control": "no-store", "referrer-policy": "no-referrer" }); for (const c of cookies) h.append("set-cookie", c); return new Response(null, { status: 303, headers: h }); };
  // Every failure: kw_none for 10 seconds and our sign-in page, so there is no loop.
  const fail = (to = "/signin.html") => H(to, [noneFor(10)]);
  if (request.method !== "POST") return fail();             // GET: Keeps Watch says this browser isn't signed in there
  if (!kwOn(env) || request.headers.get("origin") !== kwOpenOrigin(env)) return new Response("Not allowed.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get("content-type") || "")) return fail();
  const form = await request.formData().catch(() => null);
  const pass = form && form.get("pass"), state = form && form.get("state");
  if (!pass || typeof pass !== "string") return fail();
  let to = "/";
  if (state !== null && state !== undefined) {               // from a hop: the state must match this browser's kw_hop, or nothing is redeemed
    const h = readHop(request);
    if (typeof state !== "string" || !h || state !== await stateOf(h.value)) return fail();
    to = h.path;
  }
  const s = await kwStart(env, pass, request);
  if (!s.token) return fail(s.no_app ? "/signin.html?kw=no_app" : "/signin.html");
  return H(safePath(to), [`${OWNER_COOKIE}=${s.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`, CLEAR_HOP, CLEAR_NONE]);
}

// A Keeps Watch session is re-checked on every request. Ended there, or Keeps Watch turned off here: the session ends.
export async function kwStillOpen(env, tokenHash, s) {
  if (s.kw_session_id && kwOn(env)) env = await withKwMap(env);
  if (!s.kw_session_id) return true;
  if (!kwOn(env)) { await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(tokenHash).run(); return false; }
  if (s.kw_checked_at && Date.now() - Date.parse(s.kw_checked_at) < CHECK_EVERY) return true;
  try {
    const r = await kwFetch(env, "/v1/sessions/check", { session_ids: [s.kw_session_id] });
    if (!r.ok) return stale(env, tokenHash, s); // Keeps Watch unreachable: allowed for up to a minute after the last good check
    const out = await r.json();
    await saveStates(env, out);
    if ((out.ended || []).includes(s.kw_session_id)) { await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(tokenHash).run(); return false; }
    await env.DB.prepare("UPDATE user_sessions SET kw_checked_at = ? WHERE token_hash = ?").bind(now(), tokenHash).run();
    return true;
  } catch { return stale(env, tokenHash, s); }
}
async function stale(env, tokenHash, s) {
  if (s.kw_checked_at && Date.now() - Date.parse(s.kw_checked_at) < KW_STALE) return true;
  await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(tokenHash).run();
  return false;
}
