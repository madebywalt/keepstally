// Only a real Keeps Tally session opens the app. A leftover Cloudflare Access token opens nothing.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const tok = ["eyJhbGciOiJSUzI1NiIsImtpZCI6InNhbXBsZSJ9", "eyJlbWFpbCI6Im93bmVyQGV4YW1wbGUudGVzdCIsImV4cCI6NDEwMjQ0NDgwMH0", "c2lnbmF0dXJl"].join(".");
const db = { prepare() { const st = { bind() { return st; }, async first() { return null; }, async run() { return { meta: { changes: 0 } }; }, async all() { return { results: [] }; } }; return st; } };
const env = { DB: db, KEEPS_WATCH: "on", KW_ONE_SIGNIN: "on", KW_API: "https://account.keepswatch.com", KW_APP_ID: "keepstally", KW_APP_SECRET: "x", ACCESS_TEAM_DOMAIN: "sample.cloudflareaccess.com", ACCESS_AUD: "sample", OWNER_EMAILS: "owner@example.test", ASSETS: { fetch: async () => new Response("page") } };
globalThis.fetch = async (u) => (String(u).endsWith("/v1/up") ? new Response("{}") : new Response("no", { status: 500 }));
const H = { "cf-access-jwt-assertion": tok, cookie: `CF_Authorization=${tok}` };
test("a good-looking Access token and no session: a page hops to Keeps Watch", async () => {
  const r = await worker.fetch(new Request("https://app.keepstally.com/", { headers: { ...H, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", accept: "text/html" } }), env);
  assert.equal(r.status, 302); assert.match(r.headers.get("location"), /^https:\/\/account\.keepswatch\.com\/go\?app=keepstally&state=/);
});
test("a good-looking Access token and no session: the API answers 401", async () => {
  for (const p of ["/api/data", "/api/session", "/api/portal-preview/sample-inv-1"]) {
    const r = await worker.fetch(new Request(`https://app.keepstally.com${p}`, { headers: H }), env); assert.equal(r.status, 401, p);
  }
});
test("with Keeps Watch off, an Access token still opens nothing (no fallback)", async () => {
  const r = await worker.fetch(new Request("https://app.keepstally.com/api/data", { headers: H }), { ...env, KEEPS_WATCH: "off", KW_ONE_SIGNIN: "off" });
  assert.equal(r.status, 401);
});
