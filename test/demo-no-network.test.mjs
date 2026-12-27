// Demo mode never reaches the server. Every exported API call runs with KF_DEMO on and fetch
// watched: the test fails if any of them makes any network request at all. The app's own direct fetches (sign out, the
// Keeps House status) must sit behind a demo check too.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.KF_DEMO = true;
const calls = [];
globalThis.fetch = async (u, o = {}) => { calls.push(`${o.method || "GET"} ${u}`); return new Response("{}", { status: 200 }); };
const api = await import("../public/api.js");

const fd = () => { const f = new FormData(); f.append("file", new File(["%PDF-1.4 SAMPLE"], "sample.pdf", { type: "application/pdf" })); f.append("fund_id", "sample-fund"); f.append("investor_id", "sample-inv-1"); f.append("tax_year", "2025"); return f; };
const ARGS = { savePlan: ["sample-maple", { units: [] }, {}], saveLogo: [new Blob(["x"], { type: "image/png" })], saveActuals: ["sample-maple", [], "manual"], deleteActual: ["sample-maple", "2026-01"],
  saveLoanBalance: ["x", 1, "2026-01-01"], saveFundDefaults: ["sample-fund", {}], saveTerms: ["sample-fund", {}], setPortal: ["sample-inv-1", true], portalLog: ["sample-inv-1"],
  uploadDocument: [fd()], uploadK1: [fd()], updateDocument: ["sample-doc-1", { shared: true }], setDocSign: ["sample-doc-2", "sent"], uploadSigned: ["sample-doc-2", fd()],
  createCall: ["sample-fund", { lines: [] }], addLog: ["sample-inv-1", { kind: "note", text: "x" }], setLogDone: ["x", true], saveProfile: ["sample-inv-1", {}], closeAccount: ["Sample Capital LLC (SAMPLE)"],
  setPerm: ["x", true], setRole: ["x", "viewer"] };

test("demo: no API call makes a network request, write or read", async () => {
  await api.load();
  const names = Object.keys(api).filter((k) => typeof api[k] === "function");
  assert.ok(names.length > 40, `found ${names.length} API calls`);
  for (const n of names) { try { await api[n](...(ARGS[n] || [{ id: "sample-x", name: "x" }])); } catch { /* a demo refusal is fine */ } }
  assert.deepEqual(calls, [], `demo reached the network: ${calls.join(", ")}`);
});
test("demo: the app's own fetches are behind a demo check", () => {
  const src = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8").split("\n");
  const bad = [];
  src.forEach((l, i) => { if (/\bfetch\(/.test(l)) { const ctx = src.slice(Math.max(0, i - 3), i + 1).join("\n"); if (!/api\.DEMO/.test(ctx)) bad.push(i + 1); } });
  assert.deepEqual(bad, [], `fetch without a demo check at app.js lines ${bad.join(", ")}`);
});
