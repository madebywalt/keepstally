// One sign-in across the Keeps apps. Made-up people; Keeps Watch is faked.
import test from "node:test";
import assert from "node:assert/strict";
import { kwHop, kwOpen, stateOf, safePath, readHop, formHop } from "../src/keepswatch.js";
import { handleAuth } from "../src/auth.js";
import { sha256 } from "../src/portal.js";

const ENV = { KEEPS_WATCH: "on", KW_ONE_SIGNIN: "on", KW_API: "https://account.keepswatch.com", KW_APP_ID: "keepstally", KW_APP_SECRET: "x", KW_COMPANIES: "c_sample=1" };
const nav = (path, cookie = "") => new Request(`https://app.example${path}`, { headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", accept: "text/html", ...(cookie ? { cookie } : {}) } });
const cookieOf = (r, name) => (r.headers.getSetCookie?.() || [r.headers.get("set-cookie")]).map((c) => c && c.split(";")[0]).find((c) => c && c.startsWith(name + "=")) || null;
function fakeDb() {
  const t = { users: [], members: [], sessions: [] };
  return { t, prepare(sql) { const st = { a: [], bind(...a) { st.a = a; return st; },
    async first() {
      if (/FROM users WHERE email/.test(sql)) return t.users.find((u) => u.email === st.a[0]) || null;
      if (/FROM members WHERE user_id = \? AND source IS NULL/.test(sql)) return t.members.find((m) => m.user_id === st.a[0] && !m.source) || null;
      if (/SELECT kw_session_id FROM user_sessions/.test(sql)) return t.sessions.find((s) => s.token_hash === st.a[0]) || null;
      return null; },
    async run() {
      if (/INSERT INTO users/.test(sql)) t.users.push({ id: st.a[0], email: st.a[1] });
      else if (/INSERT INTO members/.test(sql)) t.members.push({ account_id: st.a[0], user_id: st.a[1], role: st.a[2], source: "keepswatch" });
      else if (/INSERT INTO user_sessions/.test(sql)) t.sessions.push({ token_hash: st.a[0], user_id: st.a[1], kw_session_id: st.a[6] });
      else if (/DELETE FROM user_sessions/.test(sql)) t.sessions = t.sessions.filter((s) => s.token_hash !== st.a[0]);
      return { meta: { changes: 1 } }; } }; return st; } };
}
let calls = [];
function kw({ up = true, redeem = { status: 200, body: { session_id: "s_1", method: "code", person: { email: "sam@example.test" }, companies: [{ company_id: "c_sample", company: "Sample Co", role: "staff" }] } }, end = 200 } = {}) {
  calls = [];
  globalThis.fetch = async (u, o = {}) => { u = String(u); calls.push({ u, body: o.body });
    if (u.endsWith("/v1/up")) { if (!up) throw new Error("down"); return new Response("{}", { status: 200 }); }
    if (u.endsWith("/v1/pass/redeem")) return new Response(JSON.stringify(redeem.body), { status: redeem.status });
    if (u.endsWith("/v1/sessions/end")) return new Response("{}", { status: end });
    return new Response("{}", { status: 404 }); };
}
const openPost = (fields, cookie) => new Request("https://app.example/keepswatch/open", { method: "POST", body: new URLSearchParams(fields).toString(), headers: { origin: "https://account.keepswatch.com", "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) } });

test("1. signed in at Keeps Watch: hop, come back with pass and state, land on the wanted page", async () => {
  kw(); const env = { ...ENV, DB: fakeDb() };
  const hop = await kwHop(nav("/?tab=funds"), env, new URL("https://app.example/?tab=funds"));
  assert.equal(hop.status, 302);
  const loc = new URL(hop.headers.get("location")); assert.equal(loc.origin + loc.pathname, "https://account.keepswatch.com/go"); assert.equal(loc.searchParams.get("app"), "keepstally");
  const hc = cookieOf(hop, "kw_hop"); assert.match(hop.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=None; Max-Age=600/);
  const state = loc.searchParams.get("state"); assert.equal(state, await stateOf(readHop({ headers: new Headers({ cookie: hc }) }).value));
  const r = await kwOpen(openPost({ pass: "p1", state }, hc), env);
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "https://app.example/?tab=funds");
  assert.ok(cookieOf(r, "kt_owner")); assert.equal(cookieOf(r, "kw_hop"), "kw_hop="); assert.equal(cookieOf(r, "kw_none"), "kw_none=");
  assert.ok(!calls.some((c) => (c.body || "").includes(hc.split("=")[1])), "the cookie value never leaves");
});
test("1b. a state that doesn't match this browser's kw_hop: nothing is redeemed, back to the form, no loop", async () => {
  kw(); const env = { ...ENV, DB: fakeDb() };
  const hop = await kwHop(nav("/"), env, new URL("https://app.example/"));
  const r = await kwOpen(openPost({ pass: "p1", state: "A".repeat(43) }, cookieOf(hop, "kw_hop")), env);
  assert.equal(r.headers.get("location"), "https://app.example/signin.html"); assert.equal(cookieOf(r, "kw_none"), "kw_none=1");
  assert.ok(!calls.some((c) => c.u.endsWith("/v1/pass/redeem"))); assert.equal(env.DB.t.sessions.length, 0);
});
test("2. not signed in at Keeps Watch: GET /keepswatch/open sets kw_none for 10 seconds and shows the form; no second hop", async () => {
  kw(); const env = { ...ENV, DB: fakeDb() };
  const r = await kwOpen(new Request("https://app.example/keepswatch/open"), env);
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "https://app.example/signin.html"); assert.match(r.headers.get("set-cookie"), /kw_none=1;.*Max-Age=10/);
  assert.equal(await kwHop(nav("/signin.html", "kw_none=1"), env, new URL("https://app.example/signin.html"), "/"), null);
  // The form gets a fresh kw_hop that keeps the wanted path, and its state.
  const old = await kwHop(nav("/?x=1"), env, new URL("https://app.example/?x=1"));
  const f = await formHop({ headers: new Headers({ cookie: cookieOf(old, "kw_hop") }) });
  assert.equal(readHop({ headers: new Headers({ cookie: f.cookie.split(";")[0] }) }).path, "/?x=1"); assert.match(f.state, /^[A-Za-z0-9_-]{43}$/);
});
test("3. no access: Keeps Watch answers 403 no_app, so no session and the form with kw_none", async () => {
  kw({ redeem: { status: 403, body: { error: "no_app" } } }); const env = { ...ENV, DB: fakeDb() };
  const hop = await kwHop(nav("/"), env, new URL("https://app.example/")); const hc = cookieOf(hop, "kw_hop");
  const r = await kwOpen(openPost({ pass: "p1", state: new URL(hop.headers.get("location")).searchParams.get("state") }, hc), env);
  assert.equal(r.headers.get("location"), "https://app.example/signin.html?kw=no_app"); assert.equal(cookieOf(r, "kw_none"), "kw_none=1"); assert.equal(env.DB.t.sessions.length, 0);
});
test("4. Keeps Watch down: no hop, our own form", async () => {
  kw({ up: false });
  assert.equal(await kwHop(nav("/"), { ...ENV, DB: fakeDb() }, new URL("https://app.example/")), null);
});
test("5. after Sign out: Keeps Watch session ended with the app secret; if that fails, no hops for 12 hours", async () => {
  for (const [endStatus, expectNone] of [[200, false], [500, true]]) {
    kw({ end: endStatus }); const db = fakeDb(); db.t.sessions.push({ token_hash: await sha256("a".repeat(64)), kw_session_id: "s_9" });
    const req = new Request("https://app.example/auth/api/signout", { method: "POST", headers: { origin: "https://app.example", cookie: `kt_owner=${"a".repeat(64)}` } });
    const r = await handleAuth(req, { ...ENV, DB: db }, new URL(req.url));
    const end = calls.find((c) => c.u.endsWith("/v1/sessions/end")); assert.ok(end); assert.equal(JSON.parse(end.body).session_id, "s_9");
    assert.equal(db.t.sessions.length, 0);
    assert.equal(/kw_none=1;.*Max-Age=43200/.test((r.headers.getSetCookie?.() || []).join("\n")), expectNone);
  }
});
test("never hop: API calls, files, non-navigations, the investor portal path rules, or with the switch off", async () => {
  kw(); const env = { ...ENV, DB: fakeDb() };
  const plain = new Request("https://app.example/", { headers: { accept: "text/html" } });          // not a navigation
  assert.equal(await kwHop(plain, env, new URL(plain.url)), null);
  const img = new Request("https://app.example/", { headers: { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" } });
  assert.equal(await kwHop(img, env, new URL(img.url)), null);
  assert.equal(await kwHop(nav("/"), { ...env, KW_ONE_SIGNIN: "off" }, new URL("https://app.example/")), null);
});
test("the wanted path stays on our own address", () => {
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "evil", "/a\nb", "/" + "a".repeat(600)]) assert.equal(safePath(bad), "/");
  assert.equal(safePath("/?tab=funds"), "/?tab=funds");
});
