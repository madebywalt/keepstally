// SAMPLE records and SAMPLE rules only: made-up addresses and company names.
import test from "node:test";
import assert from "node:assert/strict";
import { repairsFrom, repairsRules, streetKey } from "../src/repairs.js";

const RULES = { billedTo: "harbor lane fund", parcels: { "14 maple ave": "12 maple ave" } };
const B = [{ id: "b12", address: "12 Maple Ave" }, { id: "b40", address: "40 Birch Ave", kh_property: "40 Birch Ave" }, { id: "b9", address: "9 S. 3rd Street, Sampletown, PA" }];
test("addresses match without ZIP, case or abbreviations", () => {
  assert.equal(streetKey("9 South 3rd St"), streetKey("9 S. 3rd Street, Sampletown"));
  assert.equal(streetKey("40 Birch Avenue, repairs"), "40 birch ave");
});
test("only the fund's expenses count; summed by month; unmatched kept apart", () => {
  const r = repairsFrom([
    { kind: "expense", billed_to: "Harbor Lane Fund", amount: 100, date: "2026-12-03", job_address: "40 Birch Ave" },
    { kind: "expense", billed_to: "harbor lane fund", amount: 50.5, date: "2026-12-20", job_address: "40 Birch Ave" },
    { kind: "expense", billed_to: "other company", amount: 70, date: "2026-12-20", job_address: "40 Birch Ave" },
    { kind: "income", billed_to: "harbor lane fund", amount: 900, date: "2026-12-20", job_address: "40 Birch Ave" },
    { kind: "expense", billed_to: "harbor lane fund", amount: 30, date: "2026-11-02", job_address: "9 S 3rd St" },
    { kind: "expense", billed_to: "harbor lane fund", amount: 12, date: "2026-11-02", job_address: "14 Maple Ave" }
  ], B, RULES);
  assert.equal(r.byBuilding.get("b40").get("2026-12"), 150.5);
  assert.equal(r.byBuilding.get("b9").get("2026-11"), 30);
  assert.equal(r.byBuilding.get("b12").get("2026-11"), 12);          // SAMPLE parcel booked to its parent building
  assert.equal(r.unmatched.length, 0);
  assert.equal(repairsFrom([{ kind: "expense", billed_to: "harbor lane fund", amount: 5, date: "2026-11-02", job_address: "9 Elsewhere Rd" }], B, RULES).unmatched.length, 1);
});
test("no records means no months, not zero", () => { assert.equal(repairsFrom([], B, RULES).byBuilding.size, 0); });
test("rules come from Worker secrets (SAMPLE values)", () => {
  const r = repairsRules({ REPAIRS_BILLED_TO: " Harbor Lane Fund ", REPAIRS_PARCELS: '{"14 Maple Avenue":"12 Maple Ave"}' });
  assert.equal(r.billedTo, "harbor lane fund"); assert.deepEqual(r.parcels, { "14 maple ave": "12 maple ave" });
  assert.equal(repairsRules({ REPAIRS_BILLED_TO: "x" }).parcels["14 maple ave"], undefined);
});
