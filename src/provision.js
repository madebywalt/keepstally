// Create account: the shared Keeps sign-up service calls this after the emailed code and the first
// payment. It makes an empty Keeps Tally account and its first Owner. Nothing of any other account is copied: no funds,
// investors, positions, money, loans, documents, notes, settings or syncs. The investor portal starts off, and Keeps House,
// repairs and Keeps Level stay unconnected (those links serve account 1 only). The price lives in the sign-up
// service's one setting, never here. Auth: Authorization: Bearer <SIGNUP_SECRET> (32+ characters), server to server only.
import { slugOk, slugFrom } from "./hosts.js";
const now = () => new Date().toISOString();
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const isEmail = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
function same(a, b) { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }

// One way to make an account, used by the owner's New account step and by the sign-up service.
export async function createAccount(env, { name, plan_status = "exempt", paid_through = null, signup_ref = null }) {
  if (!signup_ref) {
    const a = await env.DB.prepare("INSERT INTO accounts (name, portal_allowed, created_at, plan_status, paid_through) VALUES (?, 0, ?, ?, ?) RETURNING id")
      .bind(String(name).slice(0, 80), now(), plan_status, paid_through).first();
    return a.id;
  }
  // Two calls with the same new signup_ref at once both get the same account: insert-or-nothing, then read.
  await env.DB.prepare("INSERT INTO accounts (name, portal_allowed, created_at, plan_status, paid_through, signup_ref) VALUES (?, 0, ?, ?, ?, ?) ON CONFLICT (signup_ref) WHERE signup_ref IS NOT NULL DO NOTHING")
    .bind(String(name).slice(0, 80), now(), plan_status, paid_through, signup_ref).run();
  return (await env.DB.prepare("SELECT id FROM accounts WHERE signup_ref = ?").bind(signup_ref).first()).id;
}
// The first Owner, on the first create only: a repeat with the same signup_ref and another
// owner_email adds nobody. The insert itself refuses when the account already has an Owner, so two calls at once can't both add one.
async function ownerOf(env, account_id, email, name) {
  if (await env.DB.prepare("SELECT 1 AS y FROM members WHERE account_id = ? AND role = 'owner'").bind(account_id).first()) return null;
  await env.DB.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING").bind(crypto.randomUUID(), email, name || null, now()).run();
  const u = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  await env.DB.prepare("INSERT INTO members (account_id, user_id, role, added_at) SELECT ?, ?, 'owner', ? WHERE NOT EXISTS (SELECT 1 FROM members WHERE account_id = ? AND role = 'owner') ON CONFLICT (account_id, user_id) DO NOTHING").bind(account_id, u.id, now(), account_id).run();
  return u.id;
}
// The company's address name. Account 1 never gets one. Every name tried passes slugOk, so a clash
// suffix never follows a dash ("abc--2") and a made name never 404s. Returns the slug, or null.
export function slugTries(base) {
  const b = slugOk(base) ? base : slugFrom(base), out = [b];
  for (let k = 2; k < 50; k++) out.push(`${b.slice(0, 36).replace(/-+$/, "")}-${k}`);
  return out.filter(slugOk);
}
export async function assignSlug(env, id, base) {
  if (!id || id === 1) return null;
  const have = (await env.DB.prepare("SELECT slug FROM accounts WHERE id = ?").bind(id).first())?.slug;
  if (have) return have;
  for (const tryS of slugTries(base)) {
    const r = await env.DB.prepare("UPDATE accounts SET slug = ? WHERE id = ? AND id <> 1 AND slug IS NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE slug = ?)").bind(tryS, id, tryS).run().catch(() => ({ meta: { changes: 0 } }));
    if (r.meta.changes) return tryS;
  }
  return null;
}
// Backfill (daily, and on first use): every company but account 1 with no address name gets one from its name.
export async function backfillSlugs(env) {
  const rows = (await env.DB.prepare("SELECT id, name FROM accounts WHERE id <> 1 AND slug IS NULL AND (plan_status IS NULL OR plan_status <> 'closed') LIMIT 200").all()).results;
  for (const r of rows) await assignSlug(env, r.id, slugFrom(r.name)).catch(() => null);
  return rows.length;
}
// The investors' portal host of an account: my. for account 1 (and while addresses are off), else my-<slug>.
export async function portalHostFor(env, A) {
  const dom = String(env.COMPANY_DOMAIN || "").toLowerCase().replace(/^\.+|\.+$/g, "");
  if (A === 1 || !dom) return env.PORTAL_HOST || null;
  const row = await env.DB.prepare("SELECT slug, name FROM accounts WHERE id = ?").bind(A).first().catch(() => null);
  const slug = row?.slug || (row ? await assignSlug(env, A, slugFrom(row.name)).catch(() => null) : null);
  return slug ? `my-${slug}.${dom}` : null;
}
// Close: tell the sign-up service, which stops the Stripe subscription. Off until the operator sets SIGNUP_API (and the
// shared SIGNUP_SECRET). An account with no signup_ref (made here, exempt) has nothing to stop. A failed call stays
// pending (cancel_sent_at NULL) and the daily run tries again; the company isn't deleted while it is pending.
export async function cancelAtSignup(env, A) {
  const ac = await env.DB.prepare("SELECT signup_ref, cancel_sent_at FROM accounts WHERE id = ? AND id <> 1").bind(A).first().catch(() => null);
  if (!ac || !ac.signup_ref || ac.cancel_sent_at) return "none";
  if (!env.SIGNUP_API || !env.SIGNUP_SECRET) return "pending";
  try {
    const r = await fetch(`${String(env.SIGNUP_API).replace(/\/$/, "")}/v1/accounts/close`, { method: "POST",
      headers: { authorization: `Bearer ${env.SIGNUP_SECRET}`, "content-type": "application/json" }, body: JSON.stringify({ app: "keepstally", signup_ref: ac.signup_ref }) });
    if (!r.ok) { console.error("cancel not sent", r.status); return "pending"; }
  } catch { console.error("cancel not sent"); return "pending"; }
  await env.DB.prepare("UPDATE accounts SET cancel_sent_at = ? WHERE id = ?").bind(now(), A).run();
  return "sent";
}
export async function runCancels(env) {
  const rows = (await env.DB.prepare("SELECT id FROM accounts WHERE plan_status = 'closed' AND signup_ref IS NOT NULL AND cancel_sent_at IS NULL AND id <> 1").all()).results;
  for (const r of rows) await cancelAtSignup(env, r.id).catch(() => null);
}
// Access by paid period. "open": everything. "lapsed": the Owner sees only the payment page and the data download; staff
// pages close; my. (investors) is not affected; nothing is deleted. Open while exempt, while Stripe retries (past_due), or
// through the last paid day (also after Cancel; no refund for part of a period).
export function accountState(acct, today) {
  if (acct && acct.plan_status === "closed") return "lapsed";   // closed: the Owner keeps only the download until the delete runs
  if (!acct || acct.plan_status === "exempt" || acct.plan_status === "past_due") return "open";
  if ((acct.plan_status === "active" || acct.plan_status === "canceled") && isDay(acct.paid_through) && acct.paid_through >= today) return "open";
  return "lapsed";
}
export const accountOpen = (acct, today) => accountState(acct, today) === "open";

export async function handleProvision(request, env, url) {
  if (!env.SIGNUP_SECRET || String(env.SIGNUP_SECRET).length < 32) return json({ error: "Not found." }, 404);   // off unless the operator sets the secret
  const auth = request.headers.get("authorization") || "";
  if (!same(auth, `Bearer ${env.SIGNUP_SECRET}`)) return json({ error: "Not allowed." }, 401);
  const b = await request.json().catch(() => null); if (!b || typeof b !== "object") return json({ error: "Bad request." }, 400);
  const p = url.pathname, m = request.method;
  if (p === "/provision/api/accounts" && m === "POST") {
    const ref = String(b.signup_ref || "").slice(0, 120), company = String(b.company || "").trim().slice(0, 80);
    const email = String(b.owner_email || "").trim().toLowerCase().slice(0, 160), name = String(b.owner_name || "").trim().slice(0, 80);
    if (!ref || !company || !isEmail(email) || !isDay(b.paid_through)) return json({ error: "signup_ref, company, owner_email and paid_through are needed." }, 400);
    // The company's address name: asked for (must be allowed and free), or made from the company name.
    const want = b.slug === undefined || b.slug === null || b.slug === "" ? null : String(b.slug).toLowerCase();
    if (want !== null && !slugOk(want)) return json({ error: "That address name isn't allowed. Use 2 to 40 letters, digits or dashes; app, my, www, api, admin, mail, investors and names starting with app-, my- or www- are kept." }, 400);
    const old = await env.DB.prepare("SELECT id, slug FROM accounts WHERE signup_ref = ?").bind(ref).first();
    if (want !== null && (!old || old.slug !== want) && await env.DB.prepare("SELECT 1 AS y FROM accounts WHERE slug = ?").bind(want).first()) return json({ error: "That address is taken." }, 409);
    // The company's Keeps Watch id, so its people can sign in without the operator adding it by hand.
    const kwc = b.kw_company_id === undefined || b.kw_company_id === null || b.kw_company_id === "" ? null : String(b.kw_company_id);
    if (kwc !== null && !/^c_[A-Za-z0-9_-]{2,60}$/.test(kwc)) return json({ error: "kw_company_id isn't a Keeps Watch company id." }, 400);
    if (kwc !== null && await env.DB.prepare("SELECT 1 AS y FROM accounts WHERE kw_company_id = ? AND (signup_ref IS NULL OR signup_ref <> ?)").bind(kwc, ref).first()) return json({ error: "That Keeps Watch company already has an account." }, 409);
    const id = await createAccount(env, { name: company, plan_status: "active", paid_through: b.paid_through, signup_ref: ref });
    if (kwc !== null && id !== 1) {
      const r = await env.DB.prepare("UPDATE accounts SET kw_company_id = ? WHERE id = ? AND id <> 1 AND (kw_company_id IS NULL OR kw_company_id = ?)").bind(kwc, id, kwc).run();
      if (!r.meta.changes) return json({ error: "This account already has another Keeps Watch company." }, 409);
    }
    if (!old) await ownerOf(env, id, email, name);   // a repeat create changes no Owner
    const slug = await assignSlug(env, id, want || slugFrom(company));   // account 1 has no own address: it stays on app.
    // url: the exact staff address, for the sign-up service to give Keeps Watch (call D): no path, no trailing slash.
    // The my- investor address stays out of Keeps Watch (investors sign in through the portal).
    const dom = String(env.COMPANY_DOMAIN || "").toLowerCase().replace(/^\.+|\.+$/g, "");
    return json({ ok: true, account_id: id, existed: !!old, slug, kw_company_id: kwc, ...(dom && slug && id !== 1 ? { url: `https://${slug}.${dom}`, investors_url: `https://my-${slug}.${dom}` } : {}) });
  }
  const mm = p.match(/^\/provision\/api\/accounts\/([A-Za-z0-9_.:-]{1,120})\/billing$/);
  if (mm && m === "PUT") {
    // From the sign-up service's Stripe webhook. Cancel keeps access to paid_through; a renewal moves paid_through on.
    const st = ["active", "canceled", "past_due", "lapsed"].includes(b.status) ? b.status : null;   // lapsed: Stripe gave up
    if (!st || (b.paid_through !== undefined && b.paid_through !== null && !isDay(b.paid_through))) return json({ error: "status (active, canceled, past_due or lapsed) and an optional paid_through (YYYY-MM-DD)." }, 400);
    const amt = b.amount_cents === undefined || b.amount_cents === null ? null : Number(b.amount_cents);   // final amount after offers
    if (amt !== null && !(Number.isInteger(amt) && amt >= 0)) return json({ error: "amount_cents should be whole cents, 0 or more." }, 400);
    // seq: a whole number from the sign-up service that only goes up per signup_ref. An older message never undoes a newer one.
    const seq = Number(b.seq);
    if (!Number.isSafeInteger(seq) || seq < 1) return json({ error: "seq should be a whole number, 1 or more, that only goes up." }, 400);
    const r = await env.DB.prepare("UPDATE accounts SET plan_status = ?, paid_through = COALESCE(?, paid_through), billed_cents = COALESCE(?, billed_cents), billing_seq = ? WHERE signup_ref = ? AND plan_status NOT IN ('exempt', 'closed') AND billing_seq < ?").bind(st, b.paid_through || null, amt, seq, mm[1], seq).run();
    if (r.meta.changes) return json({ ok: true });
    const ac = await env.DB.prepare("SELECT billing_seq FROM accounts WHERE signup_ref = ? AND plan_status NOT IN ('exempt', 'closed')").bind(mm[1]).first();
    if (ac) return json({ ok: true, ignored: "older or repeated seq", seq: ac.billing_seq });
    // A closed (or exempt) company takes no billing changes, but the message is answered so the sign-up service stops retrying.
    const done = await env.DB.prepare("SELECT plan_status FROM accounts WHERE signup_ref = ? AND plan_status IN ('exempt', 'closed')").bind(mm[1]).first();
    return done ? json({ ok: true, ignored: done.plan_status }) : json({ error: "No such account." }, 404);
  }
  return json({ error: "Not found." }, 404);
}
