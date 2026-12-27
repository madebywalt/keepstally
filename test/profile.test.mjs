// SAMPLE values only.
import test from "node:test";
import assert from "node:assert/strict";
import { looksSecret, phoneOk, fieldError, formatPhone, SECRET_MSG, PHONE_MSG } from "../public/profile-rules.js";
test("phone fields accept real phones typed any way", () => {
  for (const p of ["4125550100", "412-555-0100", "(412) 555-0100", "1 412 555 0100", "14125550100", "+1 412 555 0100", "412.555.0100"]) assert.equal(phoneOk(p), true, p);
});
test("phone fields still refuse an SSN shape or a nine-digit number", () => {
  for (const p of ["123-45-6789", "123 45 6789", "123456789", "12-3456789", "555-0100", "41255501001234", "+44 20 7946 0958"]) assert.equal(phoneOk(p), false, p);
});
test("other fields refuse tax ID and bank number shapes, keep addresses", () => {
  for (const s of ["123-45-6789", "12-3456789", "021000021", "acct 4125550100"]) assert.equal(looksSecret(s), true, s);
  for (const s of ["15201", "15201-1234", "1200 Main St Apt 4", "PO Box 123456"]) assert.equal(looksSecret(s), false, s);
});
test("a field's message clears once it is corrected; empty fields never show one", () => {
  assert.equal(fieldError("123-45-6789", false), SECRET_MSG); assert.equal(fieldError("Apt 4", false), "");
  assert.equal(fieldError("123 45 6789", true), SECRET_MSG); assert.equal(fieldError("555-01", true), PHONE_MSG); assert.equal(fieldError("4125550100", true), "");
  assert.equal(fieldError("", false), ""); assert.equal(fieldError("", true), "");
});
test("every phone shows as (412) 555-0100", () => {
  for (const p of ["4125550100", "412-555-0100", "1 412 555 0100", "+1 (412) 555.0100"]) assert.equal(formatPhone(p), "(412) 555-0100", p);
});
