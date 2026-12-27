// Company addresses: names, reserved names and which kind of address a request came to.
import { test } from "node:test"; import assert from "node:assert/strict";
import { slugOk, slugFrom, hostKind } from "../src/hosts.js";
const env = { COMPANY_DOMAIN: "keepstally.com" };
test("reserved names and my- are never a company's", () => {
  for (const s of ["app", "my", "www", "api", "admin", "mail", "investors", "my-co", "a", "-ab", "ab-", "a--b", "x".repeat(41), "Ab"]) assert.equal(slugOk(s), false, s);
  for (const s of ["harbor-lane", "ab", "co2"]) assert.equal(slugOk(s), true, s);
});
test("a name made from the company name is always allowed", () => {
  for (const n of ["Harbor Lane Capital (SAMPLE)", "My Fund", "App", "Ü", "", "Investors", "---"]) assert.ok(slugOk(slugFrom(n)), `${n} -> ${slugFrom(n)}`);
  assert.equal(slugFrom("Harbor Lane Capital (SAMPLE)"), "harbor-lane-capital-sample");
});
test("which address", () => {
  assert.deepEqual(hostKind("app.keepstally.com", env), { kind: "default" });
  assert.deepEqual(hostKind("my.keepstally.com", env), { kind: "portal", account: 1 });
  assert.deepEqual(hostKind("harbor.keepstally.com", env), { kind: "staff", slug: "harbor" });
  assert.deepEqual(hostKind("my-harbor.keepstally.com", env), { kind: "portal", slug: "harbor" });
  assert.deepEqual(hostKind("a.b.keepstally.com", env), { kind: "none" });
  assert.deepEqual(hostKind("my-app.keepstally.com", env), { kind: "none" });
  assert.deepEqual(hostKind("harbor.keepstally.com", {}), { kind: "default" });   // off until COMPANY_DOMAIN is set
  assert.deepEqual(hostKind("keepstally.workers.dev", env), { kind: "default" });
});
