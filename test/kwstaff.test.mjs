// Staff access from Keeps Watch. Made-up people and companies only; Keeps Watch is faked.
import test from "node:test";
import assert from "node:assert/strict";
import { kwAdmit, kwSignIn, kwStillOpen, kwOpen } from "../src/keepswatch.js";

const ENV = { KEEPS_WATCH: "on", KW_API: "https://kw.example", KW_APP_ID: "keepstally", KW_APP_SECRET: "x", KW_COMPANIES: "c_sample=1" };
const co = (o) => ({ company_id: "c_sample", company: "Sample Co", role: "staff", ...o });   // the real answer: { company_id, company, role }

test("invited with Keeps Tally: in, staff and admin as Viewer, owner as Owner", () => {
  assert.deepEqual(kwAdmit({ companies: [co()] }, ENV), { ok: true, account_id: 1, role: "viewer", company_id: "c_sample" });
  assert.equal(kwAdmit({ companies: [co({ role: "admin" })] }, ENV).role, "viewer");
  assert.equal(kwAdmit({ companies: [co({ role: "owner", apps: ["*"] })] }, ENV).role, "owner");
});
test("not invited: this app's company isn't in the answer", () => {
  assert.equal(kwAdmit({ companies: [] }, ENV).why, "not_in_company");
  assert.equal(kwAdmit({ companies: [co({ company_id: "c_other" })] }, ENV).why, "not_in_company");
});
test("invited to another app only: Keeps Watch leaves this company out of the list, so refused", () => {
  assert.equal(kwAdmit({ companies: [] }, ENV).why, "not_in_company");          // 200 answer with an empty list
  assert.equal(kwAdmit({ companies: [co({ apps: ["keepshouse"] })] }, ENV).why, "app_not_given"); // if apps are ever named, they must include this app
});
test("fail closed: no company setting, no answer, no apps in the answer, unknown role", () => {
  assert.equal(kwAdmit({ companies: [co()] }, { ...ENV, KW_COMPANIES: "" }).why, "no_company_setting");
  assert.equal(kwAdmit({}, ENV).why, "no_companies_in_answer");
  assert.equal(kwAdmit(null, ENV).why, "no_companies_in_answer");
  assert.equal(kwAdmit({ companies: [co({ role: "viewer" })] }, ENV).why, "unknown_role");
  assert.equal(kwAdmit({ companies: [co({ role: "toString" })] }, ENV).why, "unknown_role");
  assert.equal(kwAdmit({ companies: [co({ role: "staff", apps: [] })] }, ENV).why, "app_not_given");
});

// A tiny fake database for the sign-in route.
function fakeDb() {
  const t = { users: [], members: [], sessions: [], log: [] };
  return { t, prepare(sql) { const st = { a: [], bind(...a) { st.a = a; return st; },
    async first() {
      if (/FROM users WHERE email/.test(sql)) return t.users.find((u) => u.email === st.a[0]) || null;
      if (/FROM members WHERE user_id = \? AND source IS NULL/.test(sql)) return t.members.find((m) => m.user_id === st.a[0] && !m.source) || null;
      return null; },
    async run() {
      if (/INSERT INTO users/.test(sql)) t.users.push({ id: st.a[0], email: st.a[1], name: st.a[2] });
      else if (/INSERT INTO members/.test(sql)) { const ex = t.members.find((m) => m.account_id === st.a[0] && m.user_id === st.a[1]); if (ex) ex.kw_company = st.a[4]; else t.members.push({ account_id: st.a[0], user_id: st.a[1], role: st.a[2], source: "keepswatch", kw_company: st.a[4] }); }
      else if (/DELETE FROM members WHERE user_id = \? AND source = 'keepswatch'/.test(sql)) t.members = t.members.filter((m) => !(m.user_id === st.a[0] && m.source === "keepswatch"));
      else if (/INSERT INTO user_sessions/.test(sql)) t.sessions.push({ token_hash: st.a[0], user_id: st.a[1], account_id: st.a[2], kw_session_id: st.a[6] });
      else if (/DELETE FROM user_sessions/.test(sql)) t.sessions = t.sessions.filter((s) => s.token_hash !== st.a[0]);
      else if (/INSERT INTO user_log/.test(sql)) t.log.push(st.a);
      return { meta: { changes: 1 } }; } }; return st; } };
}
const req = () => new Request("https://app.example/auth/api/keepswatch", { method: "POST", body: JSON.stringify({ pass: "p" }), headers: { "content-type": "application/json" } });
const answer = (companies) => { globalThis.fetch = async () => new Response(JSON.stringify({ session_id: "s_1", method: "code", person: { email: "sam@example.com", name: "Sam Sample" }, companies }), { status: 200 }); };

test("sign-in: invited staff gets a Viewer row marked keepswatch; not invited and other-app-only are refused", async () => {
  const db = fakeDb(); const env = { ...ENV, DB: db };
  answer([co()]); let r = await kwSignIn(req(), env);
  assert.equal(r.status, 200); assert.equal(db.t.members.length, 1); assert.equal(db.t.members[0].role, "viewer"); assert.equal(db.t.members[0].source, "keepswatch");
  answer([]); r = await kwSignIn(req(), env);   // the owner took Keeps Tally away: the company drops out of the list
  assert.equal(r.status, 403); assert.equal(db.t.members.length, 0, "their old row is removed when they no longer pass");
  answer([]); r = await kwSignIn(req(), { ...ENV, DB: fakeDb() }); assert.equal(r.status, 403);
});
test("sign-in: a member invited here keeps working, whatever the answer says", async () => {
  const db = fakeDb(); db.t.users.push({ id: "u_k", email: "sam@example.com" }); db.t.members.push({ account_id: 1, user_id: "u_k", role: "owner", source: null });
  answer([]); const r = await kwSignIn(req(), { ...ENV, KW_COMPANIES: "", DB: db });
  assert.equal(r.status, 200); assert.equal(db.t.members[0].role, "owner");
});
test("removed: Keeps Watch says the session ended, so it ends here at once", async () => {
  const db = fakeDb(); db.t.sessions.push({ token_hash: "h", kw_session_id: "s_1" });
  globalThis.fetch = async () => new Response(JSON.stringify({ ended: ["s_1"] }), { status: 200 });
  assert.equal(await kwStillOpen({ ...ENV, DB: db }, "h", { kw_session_id: "s_1", kw_checked_at: new Date().toISOString() }), false);
  assert.equal(db.t.sessions.length, 0);
});
test("Keeps Watch unreachable: allowed for under a minute after the last good check, then out", async () => {
  const db = fakeDb(); globalThis.fetch = async () => { throw new Error("down"); };
  assert.equal(await kwStillOpen({ ...ENV, DB: db }, "h", { kw_session_id: "s_1", kw_checked_at: new Date(Date.now() - 20e3).toISOString() }), true);
  assert.equal(await kwStillOpen({ ...ENV, DB: db }, "h", { kw_session_id: "s_1", kw_checked_at: new Date(Date.now() - 61e3).toISOString() }), false);
  globalThis.fetch = async () => new Response("no", { status: 500 });
  assert.equal(await kwStillOpen({ ...ENV, DB: db }, "h", { kw_session_id: "s_1", kw_checked_at: new Date(Date.now() - 90e3).toISOString() }), false);
});

// One-click open: a form POST from the Keeps Watch account page.
const openReq = (origin, pass = "pass-123") => new Request("https://app.example/keepswatch/open", { method: "POST", body: new URLSearchParams({ pass }).toString(),
  headers: { "content-type": "application/x-www-form-urlencoded", ...(origin ? { origin } : {}) } });
test("one-click open: right Origin and this app -> 303 to / with a Lax session cookie; the pass is never in the address", async () => {
  const db = fakeDb(); answer([co()]);
  const r = await kwOpen(openReq("https://account.keepswatch.com"), { ...ENV, DB: db });
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "https://app.example/");
  assert.match(r.headers.get("set-cookie"), /SameSite=Lax/); assert.match(r.headers.get("set-cookie"), /HttpOnly; Secure/);
  assert.ok(!r.headers.get("location").includes("pass-123")); assert.equal(db.t.sessions.length, 1);
  assert.ok(!JSON.stringify(db.t.log).includes("pass-123"), "the pass is never logged");
});
test("one-click open: wrong or missing Origin is refused before anything is redeemed", async () => {
  let called = false; globalThis.fetch = async () => { called = true; return new Response("{}"); };
  for (const o of ["https://evil.example", "https://account.keepswatch.com.evil.example", "http://account.keepswatch.com", null]) {
    const r = await kwOpen(openReq(o), { ...ENV, DB: fakeDb() }); assert.equal(r.status, 403);
  }
  assert.equal(called, false);
});
test("one-click open: used or old pass -> 303 to sign-in, no session", async () => {
  const db = fakeDb(); globalThis.fetch = async () => new Response(JSON.stringify({ error: "pass_used" }), { status: 401 });
  const r = await kwOpen(openReq("https://account.keepswatch.com"), { ...ENV, DB: db });
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "https://app.example/signin.html"); assert.ok(!/kt_owner=[a-f0-9]/.test(r.headers.get("set-cookie") || "")); assert.equal(db.t.sessions.length, 0);
});
test("one-click open: person without this app -> 303 to sign-in, no session", async () => {
  const db = fakeDb(); answer([]);
  const r = await kwOpen(openReq("https://account.keepswatch.com"), { ...ENV, DB: db });
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "https://app.example/signin.html?kw=no_app"); assert.equal(db.t.sessions.length, 0);
});
test("one-click open: GET, missing pass or JSON body -> 303 to sign-in", async () => {
  const env = { ...ENV, DB: fakeDb() }, O = "https://account.keepswatch.com";
  assert.equal((await kwOpen(new Request("https://app.example/keepswatch/open"), env)).headers.get("location"), "https://app.example/signin.html");
  assert.equal((await kwOpen(openReq(O, ""), env)).status, 303);
  const j = await kwOpen(new Request("https://app.example/keepswatch/open", { method: "POST", body: JSON.stringify({ pass: "x" }), headers: { origin: O, "content-type": "application/json" } }), env);
  assert.equal(j.headers.get("location"), "https://app.example/signin.html");
});

test("Keeps Watch 403 no_app: the card gets the guide's words, one-click open goes to the sign-in page, no session", async () => {
  const db = fakeDb(); globalThis.fetch = async () => new Response(JSON.stringify({ error: "no_app", message: "Keeps Tally isn't on for you yet." }), { status: 403 });
  const r = await kwSignIn(req(), { ...ENV, DB: db });
  assert.equal(r.status, 403); assert.match((await r.json()).error, /isn't on for you yet/);
  const o = await kwOpen(openReq("https://account.keepswatch.com"), { ...ENV, DB: db });
  assert.equal(o.status, 303); assert.equal(o.headers.get("location"), "https://app.example/signin.html?kw=no_app"); assert.equal(db.t.sessions.length, 0);
});
