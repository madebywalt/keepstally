// The owner (a member invited here, source NULL) signs in with an emailed code even when KW_COMPANIES is empty and
// Keeps Watch would refuse him. Made-up owner only.
import test from "node:test";
import assert from "node:assert/strict";
import { handleAuth } from "../src/auth.js";
import { sha256 } from "../src/portal.js";

test("owner with an emailed code: signed in, whatever Keeps Watch says", async () => {
  const code = "123456", uid = "u_owner";
  const t = { codes: [{ id: "c1", code_hash: await sha256(`${uid}:${code}`), tries: 0 }], sessions: [] };
  const DB = { prepare(sql) { const st = { a: [], bind(...a) { st.a = a; return st; },
    async first() {
      if (/FROM users WHERE email/.test(sql)) return st.a[0] === "owner@example.test" ? { id: uid } : null;
      if (/FROM user_codes/.test(sql)) return t.codes[0];
      if (/FROM members WHERE user_id = \? AND source IS NULL/.test(sql)) return { account_id: 1 };
      return null; },
    async run() { if (/INSERT INTO user_sessions/.test(sql)) t.sessions.push(st.a); return { meta: { changes: 1 } }; } }; return st; } };
  const env = { DB, KEEPS_WATCH: "on", KW_API: "https://kw.example", KW_APP_ID: "keepstally", KW_APP_SECRET: "x", KW_COMPANIES: "" };
  const req = new Request("https://app.example/auth/api/verify", { method: "POST", headers: { "content-type": "application/json", origin: "https://app.example" }, body: JSON.stringify({ email: "owner@example.test", code }) });
  const r = await handleAuth(req, env, new URL(req.url));
  assert.equal(r.status, 200); assert.match(r.headers.get("set-cookie"), /kt_owner=|HttpOnly/); assert.equal(t.sessions.length, 1);
});
