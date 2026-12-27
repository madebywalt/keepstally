// Open sign-up: a self-serve company's Keeps Watch id comes from accounts.kw_company_id (set at provisioning), not only
// from the operator's KW_COMPANIES. Made-up companies.
import test from "node:test";
import assert from "node:assert/strict";
import { kwCompanies, withKwMap, kwAdmit, kwRightAddress } from "../src/keepswatch.js";

const db = (rows) => ({ prepare: () => ({ bind() { return this; }, all: async () => ({ results: rows }) }) });
const BASE = { KEEPS_WATCH: "on", KW_API: "https://account.keepswatch.com", KW_APP_ID: "keepstally", KW_APP_SECRET: "x", KW_COMPANIES: "c_owner=1" };

test("a company provisioned with kw_company_id is mapped from the database", async () => {
  const env = await withKwMap({ ...BASE, DB: db([{ id: 7, kw_company_id: "c_newco" }]) });
  assert.equal(kwCompanies(env).get("c_newco"), 7);
  assert.deepEqual(kwAdmit({ companies: [{ company_id: "c_newco", role: "owner" }] }, env), { ok: true, account_id: 7, role: "owner", company_id: "c_newco" });
  const onAddr = Object.assign(Object.create(env), { HOST_ACCOUNT: 7, HOST_AT: "https://newco.keepstally.com", COMPANY_DOMAIN: "keepstally.com" });
  assert.equal(kwRightAddress({ for_company_id: "c_newco" }, onAddr), true);
  assert.equal(kwRightAddress({ for_company_id: "c_owner" }, onAddr), false);
});
test("the database can never map a company to account 1, and the operator's setting wins on a clash", async () => {
  const env = await withKwMap({ ...BASE, DB: db([{ id: 1, kw_company_id: "c_sneaky" }, { id: 9, kw_company_id: "c_owner" }, { id: 8, kw_company_id: "not-an-id" }]) });
  const m = kwCompanies(env);
  assert.equal(m.get("c_sneaky"), undefined); assert.equal(m.get("c_owner"), 1); assert.equal(m.size, 1);
});
test("no column yet (old database): only the operator's setting, no crash", async () => {
  const env = await withKwMap({ ...BASE, DB: { prepare: () => ({ all: async () => { throw new Error("no such column"); } }) } });
  assert.deepEqual([...kwCompanies(env)], [["c_owner", 1]]);
});
