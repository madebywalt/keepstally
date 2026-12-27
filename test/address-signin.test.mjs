// Company addresses and Keeps Watch sign-in. Two made-up companies: Alpha (account 2,
// alpha.keepstally.com, Keeps Watch c_alpha) and Beta (account 3, beta.keepstally.com, c_beta). Keeps Watch is faked.
import test from "node:test";
import assert from "node:assert/strict";
import { kwHop, kwOpen, kwAt, kwRightAddress, stateOf, readHop } from "../src/keepswatch.js";
import { slugOk, slugFrom, withAccount, staffUrl } from "../src/hosts.js";
import worker from "../src/worker.js";

const BASE = { KEEPS_WATCH: "on", KW_ONE_SIGNIN: "on", KW_API: "https://account.keepswatch.com", KW_APP_ID: "keepstally", KW_APP_SECRET: "x",
  KW_COMPANIES: "c_owner=1,c_alpha=2,c_beta=3", COMPANY_DOMAIN: "keepstally.com" };
const SLUG = { 2: "alpha", 3: "beta" };
function fakeDb() {
  const t = { users: [], members: [], sessions: [] };
  return { t, prepare(sql) { const st = { a: [], bind(...a) { st.a = a; return st; },
    async first() {
      if (/SELECT id FROM accounts WHERE slug = \?/.test(sql)) { const e = Object.entries(SLUG).find(([, s]) => s === st.a[0]); return e ? { id: Number(e[0]) } : null; }
      if (/SELECT slug FROM accounts WHERE id = \?/.test(sql)) return { slug: SLUG[st.a[0]] || null };
      if (/FROM users WHERE email/.test(sql)) return t.users.find((u) => u.email === st.a[0]) || null;
      if (/FROM members WHERE user_id = \? AND source IS NULL/.test(sql)) return null;
      if (/FROM user_sessions s/.test(sql)) { const s = t.sessions.find((x) => x.token_hash === st.a[0]); return s ? { ...s, email: "pat@example.test", name: null, role: "viewer", perms: "", expires_at: "2999-01-01", kw_session_id: null } : null; }
      return null; },
    async all() { return { results: [] }; },
    async run() {
      if (/INSERT INTO users/.test(sql)) t.users.push({ id: st.a[0], email: st.a[1] });
      else if (/INSERT INTO members/.test(sql)) t.members.push({ account_id: st.a[0], user_id: st.a[1] });
      else if (/INSERT INTO user_sessions/.test(sql)) t.sessions.push({ token_hash: st.a[0], user_id: st.a[1], account_id: st.a[2] });
      return { meta: { changes: 1 } }; } }; return st; }, async batch() { return []; } };
}
let calls = [];
function kw(forCompany, companies) {
  calls = [];
  globalThis.fetch = async (u, o = {}) => { u = String(u); calls.push({ u, body: o.body ? JSON.parse(o.body) : null });
    if (u.endsWith("/v1/up")) return new Response("{}", { status: 200 });
    if (u.endsWith("/v1/pass/redeem")) return new Response(JSON.stringify({ session_id: "s_1", method: "code", person: { email: "pat@example.test" },
      ...(forCompany === undefined ? {} : { for_company_id: forCompany }), companies }), { status: 200 });
    return new Response("{}", { status: 404 }); };
}
const at = (acct) => (acct ? withAccount(withAccount(BASE, "HOST_ACCOUNT", acct), "HOST_AT", staffUrl(BASE, SLUG[acct])) : BASE);
const envOf = (acct) => Object.assign(Object.create(at(acct)), { DB: fakeDb() });
const openPost = (host) => new Request(`https://${host}/keepswatch/open`, { method: "POST", body: new URLSearchParams({ pass: "p1" }).toString(), headers: { origin: "https://account.keepswatch.com", "content-type": "application/x-www-form-urlencoded" } });
const owner = (r) => (r.headers.getSetCookie?.() || []).find((c) => c.startsWith("kt_owner=") && !c.startsWith("kt_owner=;")) || null;
const ALPHA = [{ company_id: "c_alpha", company: "Alpha SAMPLE", role: "staff" }], BETA = [{ company_id: "c_beta", company: "Beta SAMPLE", role: "staff" }];

test("the staff address is exact: https://name.keepstally.com, no path, no slash", () => {
  assert.equal(staffUrl(BASE, "alpha"), "https://alpha.keepstally.com");
  assert.equal(kwAt(at(2)), "https://alpha.keepstally.com"); assert.equal(kwAt(BASE), "https://app.keepstally.com");
  assert.equal(kwAt({ ...BASE, COMPANY_DOMAIN: "" }), null, "addresses off: nothing sent");
});
test("names Keeps Watch refuses are refused here too: app-, my-, www- and the reserved ones", () => {
  for (const n of ["app", "my", "www", "app-x", "my-x", "www-x", "a.b"]) assert.equal(slugOk(n), false, n);
  for (const n of ["App Fund", "www co", "My Fund"]) assert.ok(slugOk(slugFrom(n)), `${n} -> ${slugFrom(n)}`);
});
test("1. the hop from a company's address adds &at=<that exact address>; from app. it adds none", async () => {
  const nav = (host) => new Request(`https://${host}/`, { headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } });
  kw(); let h = await kwHop(nav("alpha.keepstally.com"), envOf(2), new URL("https://alpha.keepstally.com/"));
  assert.equal(new URL(h.headers.get("location")).searchParams.get("at"), "https://alpha.keepstally.com");
  kw(); h = await kwHop(nav("app.keepstally.com"), envOf(null), new URL("https://app.keepstally.com/"));
  assert.equal(new URL(h.headers.get("location")).searchParams.get("at"), null);
});
test("2. redeem sends at; the right company: a session, host-only cookie (no Domain)", async () => {
  kw("c_alpha", ALPHA); const env = envOf(2), r = await kwOpen(openPost("alpha.keepstally.com"), env);
  assert.equal(calls.find((c) => c.u.endsWith("/v1/pass/redeem")).body.at, "https://alpha.keepstally.com");
  const c = owner(r); assert.ok(c, "session made"); assert.doesNotMatch(c, /domain=/i); assert.equal(env.DB.t.sessions[0].account_id, 2);
});
test("3. for_company_id is another company (Beta) on Alpha's address: NO session, no rows", async () => {
  kw("c_beta", BETA); const env = envOf(2), r = await kwOpen(openPost("alpha.keepstally.com"), env);
  assert.equal(owner(r), null); assert.equal(env.DB.t.sessions.length, 0); assert.equal(env.DB.t.members.length, 0); assert.equal(env.DB.t.users.length, 0);
});
test("3b. mismatch even when the companies list holds Alpha: for_company_id decides", async () => {
  kw("c_beta", ALPHA); const env = envOf(2); assert.equal(owner(await kwOpen(openPost("alpha.keepstally.com"), env)), null); assert.equal(env.DB.t.sessions.length, 0);
});
test("3c. fail closed: no for_company_id, null, a number, or an unmapped company on a company's address", async () => {
  for (const fc of [undefined, null, 2, "c_nobody", "c_owner"]) { kw(fc, ALPHA); const env = envOf(2);
    assert.equal(owner(await kwOpen(openPost("alpha.keepstally.com"), env)), null, String(fc)); assert.equal(env.DB.t.sessions.length, 0); }
});
test("4. on app.: for_company_id must be null; a company with its own address is not opened there", async () => {
  assert.equal(kwRightAddress({ for_company_id: null }, BASE), true); assert.equal(kwRightAddress({ for_company_id: "c_alpha" }, BASE), false);
  kw(null, ALPHA); const env = envOf(null); assert.equal(owner(await kwOpen(openPost("app.keepstally.com"), env)), null, "Alpha has its own address"); assert.equal(env.DB.t.sessions.length, 0);
  kw(null, [{ company_id: "c_owner", company: "SAMPLE", role: "owner" }]); const e1 = envOf(null);
  assert.ok(owner(await kwOpen(openPost("app.keepstally.com"), e1)), "account 1 still opens on app."); assert.equal(e1.DB.t.sessions[0].account_id, 1);
});
test("addresses off (today): nothing sent, nothing checked, as before", async () => {
  kw(undefined, [{ company_id: "c_owner", company: "SAMPLE", role: "owner" }]);
  const env = Object.assign(Object.create({ ...BASE, COMPANY_DOMAIN: "" }), { DB: fakeDb() });
  assert.ok(owner(await kwOpen(openPost("app.keepstally.com"), env))); assert.equal("at" in calls.find((c) => c.u.endsWith("/v1/pass/redeem")).body, false);
});
test("5. cookie replay: Alpha's session cookie on Beta's address opens nothing (404)", async () => {
  kw("c_alpha", ALPHA); const db = fakeDb(), env = Object.assign(Object.create(BASE), { DB: db });
  const r = await kwOpen(openPost("alpha.keepstally.com"), Object.assign(Object.create(at(2)), { DB: db }));
  const cookie = owner(r).split(";")[0]; assert.equal(db.t.sessions[0].account_id, 2);
  const get = (host) => worker.fetch(new Request(`https://${host}/api/data`, { headers: { cookie } }), env);
  assert.equal((await get("beta.keepstally.com")).status, 404, "Beta's address");
  assert.equal((await get("app.keepstally.com")).status, 404, "app. no longer shows Alpha");
});
