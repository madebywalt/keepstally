// Close tells the sign-up service to stop billing. Made-up company; the service is faked.
import test from "node:test";
import assert from "node:assert/strict";
import { cancelAtSignup, slugTries } from "../src/provision.js";
import { slugOk } from "../src/hosts.js";

function db(row) { const ups = []; return { ups, prepare(sql) { const st = { a: [], bind(...a) { st.a = a; return st; },
  async first() { return /FROM accounts WHERE id = \? AND id <> 1/.test(sql) && st.a[0] !== 1 ? row : null; },
  async run() { if (/SET cancel_sent_at/.test(sql)) { row.cancel_sent_at = st.a[0]; ups.push(st.a[1]); } return { meta: { changes: 1 } }; } }; return st; } }; }
const ENV = { SIGNUP_API: "https://signup.example.test", SIGNUP_SECRET: "s".repeat(40) };
let sent; const svc = (status) => { sent = []; globalThis.fetch = async (u, o) => { sent.push({ u: String(u), o }); return new Response("{}", { status }); }; };

test("close: one call to the sign-up service with the signup_ref, then marked sent", async () => {
  svc(200); const row = { signup_ref: "cs_test_SAMPLE_close", cancel_sent_at: null };
  assert.equal(await cancelAtSignup({ ...ENV, DB: db(row) }, 7), "sent");
  assert.equal(sent.length, 1); assert.equal(sent[0].u, "https://signup.example.test/v1/accounts/close");
  assert.deepEqual(JSON.parse(sent[0].o.body), { app: "keepstally", signup_ref: "cs_test_SAMPLE_close" });
  assert.equal(sent[0].o.headers.authorization, `Bearer ${ENV.SIGNUP_SECRET}`); assert.ok(row.cancel_sent_at);
  assert.equal(await cancelAtSignup({ ...ENV, DB: db(row) }, 7), "none", "never twice");
});
test("close: the service fails or isn't set: pending (retried daily; no delete meanwhile)", async () => {
  svc(500); const row = { signup_ref: "cs_test_SAMPLE_close", cancel_sent_at: null };
  assert.equal(await cancelAtSignup({ ...ENV, DB: db(row) }, 7), "pending"); assert.equal(row.cancel_sent_at, null);
  svc(200); assert.equal(await cancelAtSignup({ DB: db(row) }, 7), "pending"); assert.equal(sent.length, 0);
});
test("close: nothing to stop for a company made here (no signup_ref) or account 1", async () => {
  svc(200); assert.equal(await cancelAtSignup({ ...ENV, DB: db({ signup_ref: null }) }, 7), "none");
  assert.equal(await cancelAtSignup({ ...ENV, DB: db({ signup_ref: "x" }) }, 1), "none"); assert.equal(sent.length, 0);
});
test("every address name tried works: no '--2' after a dash, no my-my-", () => {
  for (const b of ["a".repeat(35) + "-bbbb", "my-my-co", "x-", "harbor"]) for (const t of slugTries(b)) assert.ok(slugOk(t), `${b} -> ${t}`);
  assert.equal(slugTries("a".repeat(35) + "-bbbb")[1], "a".repeat(35) + "-2");
});
