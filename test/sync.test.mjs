// The Keeps House guard: only a single SELECT gets through.
import test from "node:test";
import assert from "node:assert/strict";
import { khRead } from "../src/sync.js";

const env = { KH: { prepare: (q) => ({ q }) } };
test("a SELECT passes", () => { assert.equal(khRead(env).prepare("SELECT id FROM fin_lines WHERE owner = ?").q, "SELECT id FROM fin_lines WHERE owner = ?"); });
test("writes and tricks are refused", () => {
  for (const q of ["INSERT INTO x VALUES (1)", "UPDATE fin_lines SET amount = 0", "DELETE FROM payments", "select 1; delete from payments", "DROP TABLE units", "SELECT 1 WHERE 1 = (DELETE FROM x)", "PRAGMA writable_schema = 1", "  with t as (select 1) delete from x"])
    assert.throws(() => khRead(env).prepare(q), /read-only/);
});
test("no binding, no reads", () => { assert.throws(() => khRead({}), /isn't connected/); });
