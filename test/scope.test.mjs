// Build-failing check: every SQL statement in src/ that touches a customer table must name account_id.
// Statements keyed only by a globally unique id (code, session token) are listed here on purpose.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const CUSTOMER = ["funds", "buildings", "actuals", "plan_history", "loans", "loan_balances", "investors", "positions", "capital_txns", "documents", "emails", "capital_calls", "capital_call_lines", "investor_log", "settings", "sync_log", "portal_log"];
const ALLOWED = [
  "UPDATE portal_codes SET",
  // Template literals the regex cuts short; both carry account_id (cols starts with it; the UPDATE ends "AND account_id = ?").
  "INSERT INTO loans (${cols", "UPDATE loans SET ${ks.map", "FROM portal_codes WHERE investor_id", "DELETE FROM portal_sessions WHERE token_hash", "UPDATE portal_sessions SET last_seen",
  // Fund ids are unique across all accounts: the server checks a new id is free everywhere. Reads only a yes or no.
  "SELECT 1 AS y FROM funds WHERE id = ?",
];
for (const f of ["worker.js", "portal.js", "sync.js", "repairs.js", "auth.js"]) {
  test(`src/${f}: every customer query names account_id`, () => {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    const sqls = [...src.matchAll(/prepare\(\s*(["`])([\s\S]*?)\1/g)].map((m) => m[2]);
    const bad = sqls.filter((q) => CUSTOMER.some((t) => new RegExp(`\\b(FROM|INTO|UPDATE|JOIN)\\s+${t}\\b`, "i").test(q)) && !/account_id/.test(q) && !ALLOWED.some((a) => q.includes(a)));
    assert.deepEqual(bad, [], `Unscoped queries in ${f}`);
  });
}
