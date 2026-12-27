// Suspended company: which Keeps Watch company_states entries Tally saves.
import { test } from "node:test"; import assert from "node:assert/strict";
import { kwStates, saveCompanyNames } from "../src/keepswatch.js";
const env = { KW_COMPANIES: "c_owner=1,c_alpha=2,c_beta=3" };
test("active and suspended are saved, with the note", () => {
  assert.deepEqual(kwStates({ company_states: { c_alpha: { state: "suspended", note: " Unpaid since May " }, c_beta: { state: "active", note: null } } }, env),
    [{ account_id: 2, state: "suspended", note: "Unpaid since May" }, { account_id: 3, state: "active", note: null }]);
});
test("no field, an unknown state, or an unknown company changes nothing", () => {
  assert.deepEqual(kwStates({}, env), []);
  assert.deepEqual(kwStates({ company_states: null }, env), []);
  assert.deepEqual(kwStates({ company_states: { c_alpha: { state: "frozen" }, c_zzz: { state: "suspended" }, c_beta: null } }, env), []);
});
test("account 1 is never suspended", () => {
  assert.deepEqual(kwStates({ company_states: { c_owner: { state: "suspended", note: "x" } } }, env), []);
});
test("the company name is saved as Keeps Watch has it, only for mapped companies, never for account 1", async () => {
  const seen = []; const db = { prepare: (q) => ({ bind: (...a) => { seen.push([q, a]); return {}; } }), batch: async () => [] };
  await saveCompanyNames({ ...env, DB: db }, { companies: [{ company_id: "c_owner", company: "Renamed Fund" }, { company_id: "c_alpha", company: " Sample Fund Co " }, { company_id: "c_other", company: "Not mapped" }, { company_id: "c_beta", company: "" }] });
  assert.equal(seen.length, 1); assert.deepEqual(seen[0][1], ["Sample Fund Co", 2, "Sample Fund Co"]);
});
