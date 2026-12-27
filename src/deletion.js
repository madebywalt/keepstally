// Delete a closed company. Data stays while the account is open. 14 days
// after the Owner closes it, Tally's own daily cron deletes it, well inside the 30-day promise. Backups (D1 Time Travel)
// drop it on their own within 30 more days. Refuses account 1 and anything not 'closed'. The list of tables comes from
// the database itself: every table with an account_id column. Only row COUNTS are written down (table deletions).
const now = () => new Date().toISOString();
export const DELETE_AFTER_DAYS = 14;
// Tables with no account_id. Each one is either handled below or holds nothing about a company.
// test/delete-account.sh fails when a new table is neither here nor has an account_id column.
export const NO_ACCOUNT_ID = { accounts: "the account row itself, deleted last", users: "people only in this account, deleted", user_codes: "sign-in codes of those people, deleted", d1_migrations: "schema history" };
// Tables WITH account_id that are kept on purpose: the deletion record itself (counts only, no company data).
export const KEEP = new Set(["deletions"]);

const ident = (t) => { if (!/^[a-z_][a-z0-9_]*$/.test(t)) throw new Error("odd table name"); return t; };

// Every table with an account_id column, children before parents (by foreign keys), so deletes never break a reference.
export async function accountTables(env) {
  const all = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all()).results.map((r) => r.name);
  const withId = [];
  for (const t of all) {
    const cols = (await env.DB.prepare(`SELECT name FROM pragma_table_info('${ident(t)}')`).all()).results.map((r) => r.name);
    if (cols.includes("account_id") && !KEEP.has(t)) withId.push(t);
  }
  const refs = {};   // table -> tables it points at
  for (const t of withId) refs[t] = (await env.DB.prepare(`SELECT "table" AS p FROM pragma_foreign_key_list('${t}')`).all()).results.map((r) => r.p).filter((p) => p !== t);
  const order = [], seen = new Set();
  const visit = (t, path = new Set()) => { if (seen.has(t) || path.has(t)) return; path.add(t); for (const c of withId) if (refs[c].includes(t)) visit(c, path); seen.add(t); order.push(t); };
  for (const t of withId) visit(t);
  return { all, withId, order };
}
async function counts(env, A, tables) {
  const out = {};
  for (const t of tables) out[t] = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE account_id = ?`).bind(A).first()).n;
  return out;
}

export async function deleteClosedAccount(env, A) {
  A = Number(A);
  if (!Number.isInteger(A) || A <= 1) throw new Error("refused: account 1 and odd ids are never deleted");
  const ac = await env.DB.prepare("SELECT id, plan_status, closed_at, signup_ref, cancel_sent_at FROM accounts WHERE id = ?").bind(A).first();
  if (!ac || ac.plan_status !== "closed" || !ac.closed_at) throw new Error("refused: the account is not closed");
  const { order } = await accountTables(env);
  const before = await counts(env, A, order);
  // DOCS files: everything under doc/A/ (the documents rows point only there).
  let docs = 0;
  if (ac.signup_ref && !ac.cancel_sent_at) throw new Error("refused: the sign-up service hasn't been told to stop billing");
  if (env.DOCS) { await env.DOCS.delete(`logo/${A}`); docs++;   // the company logo (Settings), kept as logo/<account>
    let cursor; do { const l = await env.DOCS.list({ prefix: `doc/${A}/`, cursor }); for (const k of l.keys) { await env.DOCS.delete(k.name); docs++; } cursor = l.list_complete ? null : l.cursor; } while (cursor); }
  // People who belong only to this account go too; anyone also in another account keeps their user row.
  const only = (await env.DB.prepare("SELECT user_id FROM members WHERE account_id = ? AND user_id NOT IN (SELECT user_id FROM members WHERE account_id <> ?)").bind(A, A).all()).results.map((r) => r.user_id);
  await env.DB.batch(order.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(A)));
  const people = [];
  for (const u of only) people.push(env.DB.prepare("DELETE FROM user_codes WHERE user_id = ?").bind(u), env.DB.prepare("DELETE FROM users WHERE id = ? AND id NOT IN (SELECT user_id FROM members)").bind(u));
  if (people.length) await env.DB.batch(people);
  const after = await counts(env, A, order);
  if (Object.values(after).some((n) => n)) throw new Error("rows left after the delete: " + JSON.stringify(after));
  await env.DB.batch([
    env.DB.prepare("INSERT INTO deletions (account_id, closed_at, deleted_at, before_json, after_json, docs_keys) VALUES (?, ?, ?, ?, ?, ?)").bind(A, ac.closed_at, now(), JSON.stringify(before), JSON.stringify(after), docs),
    env.DB.prepare("DELETE FROM accounts WHERE id = ? AND plan_status = 'closed'").bind(A),
  ]);
  return { account_id: A, before, after, docs_keys: docs, people: only.length };
}

// Daily cron: every closed company DELETE_AFTER_DAYS or more after closed_at. One failure never stops the others.
export async function runDeletions(env) {
  const cut = new Date(Date.now() - DELETE_AFTER_DAYS * 86400e3).toISOString();
  const due = (await env.DB.prepare("SELECT id FROM accounts WHERE plan_status = 'closed' AND closed_at IS NOT NULL AND closed_at <= ? AND id <> 1").bind(cut).all()).results;
  const done = [];
  for (const r of due) { try { done.push(await deleteClosedAccount(env, r.id)); } catch (e) { console.error("delete", r.id, e.message); } }
  return done;
}
