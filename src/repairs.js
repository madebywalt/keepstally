// Repairs sync. Read-only: GET /api/company/money from the owner's repairs app with Keeps Tally's key.
// Worker secrets: REPAIRS_URL, REPAIRS_TOKEN, REPAIRS_BILLED_TO (the company name the
// repairs app bills this fund as) and REPAIRS_PARCELS (JSON: {"<parcel street>": "<parent building street>"}). It never writes to the repairs app.
// Rules: expenses billed to REPAIRS_BILLED_TO, matched to a building by the job's street address (no ZIP), summed by month
// into actuals.repairs. A month with no records stays empty: no record means missing, never zero. Records whose address
// matches no Keeps Tally building are listed as "Not in a fund" and not counted. Parcels in REPAIRS_PARCELS are booked to
// their parent building.
const norm = (s) => String(s || "").toLowerCase()
  .replace(/[.,#]/g, " ").replace(/\bavenue\b/g, "ave").replace(/\bstreet\b/g, "st").replace(/\bsouth\b/g, "s").replace(/\bnorth\b/g, "n")
  .replace(/\bway\b/g, "way").replace(/\s+/g, " ").trim();
// "12 Maple Ave, Sampletown, PA" and "12 Maple Avenue, repairs" both become "12 maple ave".
export const streetKey = (s) => { const m = norm(String(s || "").split(",")[0]).match(/^(\d+[a-z]?)\s+(.+?)$/); return m ? `${m[1]} ${m[2]}` : null; };

export const repairsConfigured = (env) => !!(env.REPAIRS_TOKEN && env.REPAIRS_URL && env.REPAIRS_BILLED_TO);
export function repairsRules(env) {
  let parcels = {}; try { parcels = JSON.parse(env.REPAIRS_PARCELS || "{}"); } catch { throw new Error("REPAIRS_PARCELS isn't valid JSON."); }
  const p = {}; for (const [k, v] of Object.entries(parcels)) { const a = streetKey(k), b = streetKey(v); if (a && b) p[a] = b; }
  return { billedTo: String(env.REPAIRS_BILLED_TO || "").trim().toLowerCase(), parcels: p };
}
async function fetchMoney(env) {
  const res = await fetch(`${String(env.REPAIRS_URL).replace(/\/$/, "")}/api/company/money`, { method: "GET", redirect: "manual", headers: { authorization: `Bearer ${String(env.REPAIRS_TOKEN).trim()}`, accept: "application/json" } });
  if (res.status === 401 || res.status === 403) throw new Error("The repairs app refused Keeps Tally's key.");
  if (res.status >= 300 && res.status < 400) throw new Error("The repairs app's address is behind a sign-in page, so the key can't reach it.");
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) throw new Error((out && out.error) || `The repairs app answered ${res.status}.`);
  return out.records || [];
}

// Pure: group repairs-app records into building months. Returns { byBuilding: Map(id -> Map(month -> amount)), unmatched: [...] }.
// rules: { billedTo, parcels } from repairsRules(env); tests pass SAMPLE rules.
export function repairsFrom(records, buildings, { billedTo, parcels = {} }) {
  const keys = new Map();
  for (const b of buildings) for (const a of [b.address, b.kh_property, b.name]) { const k = streetKey(a); if (k && !keys.has(k)) keys.set(k, b.id); }
  const byBuilding = new Map(), unmatched = [];
  for (const r of records) {
    if (r.kind !== "expense" || String(r.billed_to).toLowerCase() !== String(billedTo || "").toLowerCase() || !(Number(r.amount) > 0) || !/^\d{4}-\d{2}/.test(r.date || "")) continue;
    const k = streetKey(r.job_address);
    const id = keys.get(k) || keys.get(parcels[k]) || null;
    if (!id) { unmatched.push({ date: r.date, amount: Number(r.amount), address: r.job_address || "No job address", job: r.job_name || null }); continue; }
    const m = r.date.slice(0, 7);
    if (!byBuilding.has(id)) byBuilding.set(id, new Map());
    const mm = byBuilding.get(id); mm.set(m, Math.round(((mm.get(m) || 0) + Number(r.amount)) * 100) / 100);
  }
  return { byBuilding, unmatched };
}

export async function syncRepairs(env, by = "sync") {
  if (!repairsConfigured(env)) throw new Error("The repairs connection isn't set up.");
  const rules = repairsRules(env);
  const records = await fetchMoney(env);
  const { results: buildings } = await env.DB.prepare("SELECT id, name, address, kh_property FROM buildings WHERE account_id = 1").all();   // the Worker-level repairs link serves account 1 only
  const { byBuilding, unmatched } = repairsFrom(records, buildings, rules);
  const now = new Date().toISOString();
  // Months this sync wrote last time: cleared first if the repairs app no longer has records for them.
  const prevRow = await env.DB.prepare("SELECT value FROM settings WHERE account_id = 1 AND key = 'repairs_months'").first();   // old key read once, then removed below
  let prev = {}; try { prev = JSON.parse(prevRow?.value || "{}"); } catch {}
  const stmts = [], next = {};
  for (const b of buildings) {
    const mm = byBuilding.get(b.id) || new Map();
    next[b.id] = [...mm.keys()];
    for (const m of prev[b.id] || []) if (!mm.has(m)) stmts.push(env.DB.prepare("UPDATE actuals SET repairs = NULL, updated_at = ?, updated_by = ? WHERE account_id = 1 AND building_id = ? AND month = ? AND source = 'keeps_house'").bind(now, by, b.id, m));
    for (const [m, amt] of mm) stmts.push(env.DB.prepare(`INSERT INTO actuals (account_id, building_id, month, repairs, source, updated_at, updated_by) VALUES (1, ?, ?, ?, 'keeps_house', ?, ?)
      ON CONFLICT (building_id, month) DO UPDATE SET repairs = CASE WHEN actuals.source = 'keeps_house' THEN excluded.repairs ELSE COALESCE(actuals.repairs, excluded.repairs) END,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(b.id, m, amt, now, by));
  }
  stmts.push(env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (1, 'repairs_months', ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(next)));
  stmts.push(env.DB.prepare("INSERT INTO settings (account_id, key, value) VALUES (1, 'repairs_unmatched', ?) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(unmatched.slice(0, 200))));
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  const months = [...byBuilding.values()].reduce((s, m) => s + m.size, 0);
  const summary = `${records.length} records read; repairs in ${months} building-months; ${unmatched.length} not in a fund.`;
  await env.DB.prepare("INSERT INTO sync_log (account_id, source, ran_at, ok, summary) VALUES (1, 'repairs', ?, 1, ?)").bind(now, summary).run();
  return { ok: true, summary, unmatched };
}
