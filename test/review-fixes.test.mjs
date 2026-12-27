// Fixes from a two-company review. SAMPLE data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasBankNumber, fromName, companyFooter } from "../src/mail.js";
import { kwAdmit } from "../src/keepswatch.js";

test("bank numbers are caught, phone numbers are not", () => {
  assert.equal(hasBankNumber("Wire to 021000021 please"), true);
  assert.equal(hasBankNumber("Routing 0210 0002 1"), true);
  assert.equal(hasBankNumber("Account number 4455 for SAMPLE"), true);
  assert.equal(hasBankNumber("Call me at 412-555-0100 about the SAMPLE fund"), false);
  assert.equal(hasBankNumber("Your share is 12.5% of 2026"), false);
});
test("a company name can't fake the sender", () => {
  assert.equal(fromName('Evil <x@y.com>, "Sam"'), "Evil x y.com Sam");
  assert.match(companyFooter("SAMPLE Co"), /Sent through Keeps Tally for SAMPLE Co\./);
});
test("Keeps Watch: on a company's address, its own company is picked", () => {
  const env = { KW_APP_ID: "keepstally", KW_COMPANIES: "c_one=2,c_two=3", HOST_ACCOUNT: 3 };
  const out = { companies: [{ company_id: "c_one", role: "owner", apps: ["keepstally"] }, { company_id: "c_two", role: "owner", apps: ["keepstally"] }] };
  assert.equal(kwAdmit(out, env).account_id, 3);
  assert.equal(kwAdmit(out, { ...env, HOST_ACCOUNT: undefined }).account_id, 2);
});
