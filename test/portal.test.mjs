// The portal payload: one investor's figures only. SAMPLE data in a fake database.
import test from "node:test";
import assert from "node:assert/strict";
import { investorPayload } from "../src/portal.js";

const rows = {
  investors: [{ id: "i1", name: "Avery Sample" }, { id: "i2", name: "Other Sample" }],
  positions: [{ id: "p1", fund_id: "f", investor_id: "i1", class: "A", committed: 100000 }, { id: "p2", fund_id: "f", investor_id: "i2", class: "B" }],
  capital_txns: [{ id: "t1", position_id: "p1", kind: "contribution", amount: 100000, on_date: "2025-01-02" }, { id: "t2", position_id: "p2", kind: "contribution", amount: 300000, on_date: "2025-01-02" }]
};
const db = { prepare(sql) { const st = { args: [], bind(...a) { st.args = a; return st; },
  async first() { if (/FROM investors WHERE id/.test(sql)) return rows.investors.find((x) => x.id === st.args[0]) || null; if (/FROM funds/.test(sql)) return { id: "f", name: "Sample Fund", entity: "Sample Fund LP" }; return null; },
  async all() { if (/FROM positions WHERE investor_id/.test(sql)) return { results: rows.positions.filter((p) => p.investor_id === st.args[0]) }; if (/FROM positions WHERE fund_id/.test(sql)) return { results: rows.positions };
    if (/FROM capital_txns/.test(sql)) return { results: rows.capital_txns }; if (/FROM settings/.test(sql)) return { results: [] }; if (/FROM documents/.test(sql)) return { results: [] }; return { results: [] }; } }; return st; } };

test("an investor sees only their own positions and share", async () => {
  const out = await investorPayload({ DB: db }, "i1");
  assert.equal(out.investor.name, "Avery Sample");
  assert.equal(out.funds[0].positions.length, 1);
  assert.equal(out.funds[0].positions[0].contributed, 100000);
  assert.equal(out.funds[0].positions[0].share, 0.25);
  assert.ok(!JSON.stringify(out).includes("Other Sample"));
  assert.ok(!JSON.stringify(out).includes("300000"));
});
