// my. for customers (investors), app. for staff. The old investor host answers 301; share and sign reader pages pass to
// their own Workers; nothing else of theirs (their owner screens) is reachable on my.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const T = "A".repeat(43);
const env = { PORTAL_HOST: "my.keepstally.com", PORTAL_OLD_HOSTS: "investors.keepstally.com",
  LINKS: { fetch: async (r) => new Response("links:" + new URL(r.url).pathname) }, SIGN: { fetch: async (r) => new Response("sign:" + new URL(r.url).pathname) },
  ASSETS: { fetch: async () => new Response("portal page") } };
test("investors.keepstally.com answers 301 to the same path on my.", async () => {
  const r = await worker.fetch(new Request("https://investors.keepstally.com/portal?x=1"), env);
  assert.equal(r.status, 301); assert.equal(r.headers.get("location"), "https://my.keepstally.com/portal?x=1");
});
test("my./d/<token> and my./s/<token> reach keeps-links and keeps-sign", async () => {
  assert.equal(await (await worker.fetch(new Request(`https://my.keepstally.com/d/${T}`), env)).text(), `links:/d/${T}`);
  assert.equal(await (await worker.fetch(new Request(`https://my.keepstally.com/d/${T}/file`), env)).text(), `links:/d/${T}/file`);
  assert.equal(await (await worker.fetch(new Request(`https://my.keepstally.com/s/${T}/sign`, { method: "POST" }), env)).text(), `sign:/s/${T}/sign`);
});
test("their owner screens never pass through my.", async () => {
  for (const p of ["/admin.html", "/admin/api/data", "/admin/api/signin", "/d/short", `/s/${T}/../admin`, "/admin.js"]) {
    const r = await worker.fetch(new Request(`https://my.keepstally.com${p}`), env); const t = await r.text();
    assert.ok(!t.startsWith("links:") && !t.startsWith("sign:"), p);
  }
});
