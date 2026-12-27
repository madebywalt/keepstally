import { test } from "node:test"; import assert from "node:assert/strict";
import { PRICE, monthlyCents } from "../src/price.js";
test("1, 2, 3 funds = $149, $228, $307", () => assert.deepEqual([1, 2, 3].map((n) => monthlyCents(n)), [14900, 22800, 30700]));
test("with a paid Keeps House plan = $0, $79, $158", () => assert.deepEqual([1, 2, 3].map((n) => monthlyCents(n, true)), [0, 7900, 15800]));
test("first fund $149, each extra $79, 50 investors a fund", () => { assert.equal(PRICE.first_fund_cents, 14900); assert.equal(PRICE.extra_fund_cents, 7900); assert.equal(PRICE.investors_per_fund, 50); });
test("no funds, no charge", () => assert.equal(monthlyCents(0), 0));
