// Keeps House sync: copies building totals by month into actuals. Read-only. Runs nightly (cron) and from Settings › Keeps House.
// Preferred path: Keeps House's own API (/fapi/v1) with an owner's key (secret KEEPS_HOUSE_KEY), so nothing connects until
// The owner makes a key in Keeps House (Settings › Connected apps) and nothing reads once they revoke it.
// Fallback until the API path matches: the old read-only D1 binding (KH), through the khRead() guard below.
// Same fields and rules either way:
// - Rent collected: rent records by the month the rent was for; a month with none uses payments received that month.
// - Utilities: electric, gas and water/sewer. A month counts only when every one of those services has a bill; missing is never zero.
// - Property taxes: the tax bills, in the month billed.
// - Property management: the building's management fee, each month from purchase, when the fee is set above $0.
// - Other income: laundry receipts, in the month received.
// Insurance is not synced: one financed premium is listed under several buildings in Keeps House, so it can't be split here.
// Only these fields are written. A row entered by hand or by CSV keeps its own values; the sync fills only its empty fields.
// Building totals only: no tenant names or personal details are read into Keeps Tally.

const UTIL = /(electric|gas|water)/i;
const ym = (d) => String(d || "").slice(0, 7);
function monthsFrom(start, end) {
  const out = []; let y = +start.slice(0, 4), m = +start.slice(5, 7);
  while (`${y}-${String(m).padStart(2, "0")}` <= end) { out.push(`${y}-${String(m).padStart(2, "0")}`); if (++m > 12) { m = 1; y++; } }
  return out;
}
// Last full month in Pittsburgh time.
function lastFullMonth(now = new Date()) {
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  et.setDate(1); et.setMonth(et.getMonth() - 1);
  return `${et.getFullYear()}-${String(et.getMonth() + 1).padStart(2, "0")}`;
}

// Cloudflare has no read-only D1 binding, so this wrapper is the guard: every Keeps House statement must be a
// single SELECT. Use only khRead(env); never env.KH directly. Anything else throws before it reaches the database.
export function khRead(env) {
  if (!env.KH) throw new Error("Keeps House isn't connected.");
  return {
    prepare(sql) {
      const q = String(sql).trim();
      if (!/^select\b/i.test(q) || /;\s*\S/.test(q) || /\b(insert|update|delete|replace|drop|alter|create|attach|pragma|vacuum)\b/i.test(q.replace(/'[^']*'/g, "")))
        throw new Error("Keeps House is read-only: only a single SELECT is allowed.");
      return env.KH.prepare(q);
    }
  };
}

export async function syncKeepsHouse(env, by = "sync") {
  const KH = khRead(env);
  const end = lastFullMonth();
  const { results: buildings } = await env.DB.prepare("SELECT id, name, acquired_on, kh_owner, kh_property FROM buildings WHERE account_id = 1 AND kh_owner IS NOT NULL AND acquired_on IS NOT NULL").all();   // the Worker-level Keeps House link serves account 1 only
  const now = new Date().toISOString();
  const report = [];
  for (const b of buildings) {
    report.push(`${b.name}: ${await writeRows(env, b.id, await dbRows(KH, b, end), now, by)} months`);
  }
  const summary = `Through ${end}, from the Keeps House database. ${report.join("; ")}`;
  await env.DB.prepare("INSERT INTO sync_log (account_id, source, ran_at, ok, summary) VALUES (1, 'keeps_house', ?, 1, ?)").bind(now, summary).run();
  return { ok: true, through: end, via: "database", summary };
}

// One building's months from the Keeps House database (the old path).
async function dbRows(KH, b, end) {
    const months = monthsFrom(ym(b.acquired_on), end);
    const lines = (await KH.prepare("SELECT id, name, category, amount, (SELECT COUNT(*) FROM fin_bills x WHERE x.line = l.id) AS n FROM fin_lines l WHERE owner = ?").bind(b.kh_owner).all()).results;
    const bills = (await KH.prepare("SELECT b.line, substr(b.month, 1, 7) AS m, SUM(b.amount) AS s FROM fin_bills b JOIN fin_lines l ON l.id = b.line WHERE l.owner = ? GROUP BY b.line, m").bind(b.kh_owner).all()).results;
    const billBy = new Map(); for (const r of bills) { if (!billBy.has(r.m)) billBy.set(r.m, new Map()); billBy.get(r.m).set(r.line, r.s); }
    const util = lines.filter((l) => l.category === "Utilities" && UTIL.test(l.name) && (l.amount > 0 || l.n > 0));
    const taxes = lines.filter((l) => l.category === "Taxes");
    const laundry = lines.filter((l) => l.category === "Laundry");
    const mgmt = lines.find((l) => l.category === "Management" && l.amount > 0);
    let rent = new Map(), paid = new Map();
    if (b.kh_property) {
      rent = new Map((await KH.prepare("SELECT month AS m, SUM(amount_cents) / 100.0 AS s FROM rent_history WHERE property = ? GROUP BY month").bind(b.kh_property).all()).results.map((r) => [r.m, r.s]));
      paid = new Map((await KH.prepare("SELECT substr(received_on, 1, 7) AS m, SUM(amount_cents) / 100.0 AS s FROM payments WHERE property = ? GROUP BY m").bind(b.kh_property).all()).results.map((r) => [r.m, r.s]));
    }
    const sumOf = (m, ls) => { const got = ls.filter((l) => billBy.get(m)?.has(l.id)); return got.length ? Math.round(got.reduce((s, l) => s + billBy.get(m).get(l.id), 0) * 100) / 100 : null; };
    const rows = months.map((m) => ({ month: m,
        rent_collected: rent.has(m) ? rent.get(m) : paid.has(m) ? paid.get(m) : null,
        utilities: util.length && util.every((l) => billBy.get(m)?.has(l.id)) ? sumOf(m, util) : null,
        taxes: sumOf(m, taxes),
        management: mgmt ? mgmt.amount : null,
        other_income: sumOf(m, laundry) }));
    return rows;
}

const FIELDS = ["rent_collected", "utilities", "taxes", "management", "other_income"];
async function writeRows(env, buildingId, rows, now, by) {
  const stmts = []; let count = 0;
  for (const row of rows) {
      if (FIELDS.every((k) => row[k] === null || row[k] === undefined)) continue;
      count++;
      stmts.push(env.DB.prepare(`INSERT INTO actuals (account_id, building_id, month, rent_collected, utilities, taxes, management, other_income, source, updated_at, updated_by)
        VALUES (1, ?, ?, ?, ?, ?, ?, ?, 'keeps_house', ?, ?)
        ON CONFLICT (building_id, month) DO UPDATE SET
          rent_collected = CASE WHEN actuals.source = 'keeps_house' THEN excluded.rent_collected ELSE COALESCE(actuals.rent_collected, excluded.rent_collected) END,
          utilities      = CASE WHEN actuals.source = 'keeps_house' THEN excluded.utilities      ELSE COALESCE(actuals.utilities, excluded.utilities) END,
          taxes          = CASE WHEN actuals.source = 'keeps_house' THEN excluded.taxes          ELSE COALESCE(actuals.taxes, excluded.taxes) END,
          management     = CASE WHEN actuals.source = 'keeps_house' THEN excluded.management     ELSE COALESCE(actuals.management, excluded.management) END,
          other_income   = CASE WHEN actuals.source = 'keeps_house' THEN excluded.other_income   ELSE COALESCE(actuals.other_income, excluded.other_income) END,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(buildingId, row.month, ...FIELDS.map((k) => row[k] ?? null), now, by));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return count;
}

// ---------- the Keeps House API path ----------
export const apiConfigured = (env) => !!(env.KEEPS_HOUSE_KEY && env.KEEPS_HOUSE_URL);
async function khApi(env, path) {
  const res = await fetch(`${String(env.KEEPS_HOUSE_URL).replace(/\/$/, "")}/fapi/v1${path}`, { method: "GET", redirect: "manual", headers: { authorization: `Bearer ${String(env.KEEPS_HOUSE_KEY).trim()}`, accept: "application/json" } });
  if (res.status === 401) throw new Error("Keeps House refused the key. Make a new one in Keeps House: Settings › Connected apps.");
  if (res.status >= 300 && res.status < 400) throw new Error("Keeps House's API is behind a sign-in page, so the key can't reach it.");
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) throw new Error((out && out.error) || `Keeps House answered ${res.status}.`);
  return out;
}
// Is the connection on? Used by Settings. Never throws.
export async function apiStatus(env) {
  if (!apiConfigured(env)) return { configured: false, ok: false, message: "No Keeps House key saved." };
  try { const r = await khApi(env, "/buildings"); return { configured: true, ok: true, buildings: (r.buildings || r).length }; }
  catch (e) { return { configured: true, ok: false, message: e.message }; }
}
export async function syncViaApi(env, by = "sync") {
  const end = lastFullMonth();
  const list = await khApi(env, "/buildings"); const khb = list.buildings || list;
  const { results: buildings } = await env.DB.prepare("SELECT id, name, acquired_on, kh_property FROM buildings WHERE account_id = 1 AND kh_property IS NOT NULL AND acquired_on IS NOT NULL").all();
  const now = new Date().toISOString(); const report = [];
  for (const b of buildings) {
    if (!khb.some((x) => x.id === b.kh_property)) { report.push(`${b.name}: not in Keeps House`); continue; }
    const r = await khApi(env, `/buildings/${encodeURIComponent(b.kh_property)}/months?from=${b.acquired_on.slice(0, 7)}&to=${end}`);
    report.push(`${b.name}: ${await writeRows(env, b.id, r.months || [], now, by)} months`);
  }
  const summary = `Through ${end}, from the Keeps House API. ${report.join("; ")}`;
  await env.DB.prepare("INSERT INTO sync_log (account_id, source, ran_at, ok, summary) VALUES (1, 'keeps_house', ?, 1, ?)").bind(now, summary).run();
  return { ok: true, through: end, via: "api", summary };
}
// The sync the app runs: the API when a key is saved, else the old database path while it still exists.
// The sync the app runs. While the old database binding exists it stays on it, so the API path is used only after the
// month-by-month compare matches and the binding is removed.
export async function syncKeepsHouseAny(env, by) {
  if (env.KH) return syncKeepsHouse(env, by);
  if (apiConfigured(env)) return syncViaApi(env, by);
  throw new Error("Keeps House isn't connected.");
}

// Month-by-month compare of the API against the database, for every field the sync writes. Writes nothing.
export async function compareApiToDb(env) {
  if (!env.KH) return { error: "The database link is already gone; nothing to compare." };
  if (!apiConfigured(env)) return { error: "No Keeps House key saved." };
  const st = await apiStatus(env); if (!st.ok) return { error: st.message };
  const KH = khRead(env), end = lastFullMonth();
  const { results: buildings } = await env.DB.prepare("SELECT id, name, acquired_on, kh_owner, kh_property FROM buildings WHERE account_id = 1 AND kh_owner IS NOT NULL AND kh_property IS NOT NULL AND acquired_on IS NOT NULL").all();
  const out = []; let months = 0, diffs = 0;
  for (const b of buildings) {
    const db = await dbRows(KH, b, end);
    const api = (await khApi(env, `/buildings/${encodeURIComponent(b.kh_property)}/months?from=${b.acquired_on.slice(0, 7)}&to=${end}`)).months || [];
    const byM = new Map(api.map((r) => [r.month, r]));
    for (const r of db) {
      months++;
      const a = byM.get(r.month) || {};
      for (const k of FIELDS) {
        const x = r[k] ?? null, y = a[k] ?? null;
        if ((x === null) !== (y === null) || (x !== null && Math.abs(x - y) > 0.005)) { diffs++; if (out.length < 60) out.push({ building: b.name, month: r.month, field: k, database: x, api: y }); }
      }
    }
  }
  return { through: end, buildings: buildings.length, months, fields: FIELDS, diffs, sample: out };
}
