// Investor portal: read-only. An investor signs in with a one-time code sent to their email (no passwords) and sees only
// their own positions, statements and shared documents. Every sign-in, view and download is logged for the owner.
// Served only on PORTAL_HOST, outside Cloudflare Access; the owner's app stays behind Access.
// Nothing here writes to capital, buildings or actuals.
import { account, fundAccounts, terms, quarterRange, quarterOf, lastFullQuarter, positionReturns } from "../public/capital.js";
import { sendMail } from "./mail.js";
// K-1 legal hold. Every query that
// can hand a document to an investor leaves out K-1s unless BOTH the operator's K1_PORTAL_ALLOWED=yes and the account Owner's
// setting k1_portal=on. Today K1_PORTAL_ALLOWED is unset, so no investor sees a K-1.
export const k1PortalAllowed = (env) => env.K1_PORTAL_ALLOWED === "yes";
export function k1Gate(env, t) {
  const notK1 = `(${t}.doc_type IS NULL OR ${t}.doc_type <> 'k1')`;
  return k1PortalAllowed(env) ? `AND (${notK1} OR EXISTS (SELECT 1 FROM settings ks WHERE ks.account_id = ${t}.account_id AND ks.key = 'k1_portal' AND ks.value = 'on'))` : `AND ${notK1}`;
}

const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const enc = new TextEncoder();
export const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const now = () => new Date().toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();
const COOKIE = "kf_portal";
const SAME = "If that email has access, a code is on its way. It works for 10 minutes.";

// req is passed for sign-in and download events, so the log keeps the IP and a short user-agent.
async function log(env, investorId, event, detail = "", req = null) {
  const ip = req ? (req.headers.get("cf-connecting-ip") || "").slice(0, 64) : null, ua = req ? (req.headers.get("user-agent") || "").slice(0, 160) : null;
  await env.DB.prepare("INSERT INTO portal_log (account_id, investor_id, event, detail, at, ip, ua) VALUES ((SELECT account_id FROM investors WHERE id = ?), ?, ?, ?, ?, ?, ?)").bind(investorId, investorId, event, String(detail).slice(0, 300), now(), ip, ua).run().catch(() => {});
}
// Every portal response, JSON and downloads included, carries these (static files also get them from _headers).
const SEC = { "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" };
export async function handlePortal(request, env, url) {
  const res = await portal(request, env, url);
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SEC)) out.headers.set(k, v);
  return out;
}
async function session(request, env) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  if (!m) return null;
  const s = await env.DB.prepare("SELECT s.investor_id, s.expires_at, i.portal_on, a.portal_allowed FROM portal_sessions s JOIN investors i ON i.id = s.investor_id AND i.account_id = s.account_id JOIN accounts a ON a.id = i.account_id WHERE s.token_hash = ? AND (? IS NULL OR s.account_id = ?)").bind(await sha256(m[1]), env.PORTAL_ACCOUNT ?? null, env.PORTAL_ACCOUNT ?? null).first();   // a company's own portal address: only its own investors
  if (!s || s.expires_at < now() || !s.portal_on || !s.portal_allowed) return null;   // turning the portal off ends every session at once
  return s.investor_id;
}

// Everything one investor may see. Computed here, so no other investor's figures ever leave the server.
export async function investorPayload(env, investorId, accountId = null) {
  // accountId comes from the owner's session (preview); for an investor it is their own record's account.
  const inv = await env.DB.prepare("SELECT id, name, account_id FROM investors WHERE id = ? AND (? IS NULL OR account_id = ?)").bind(investorId, accountId, accountId).first();
  if (!inv) return null;
  const A = inv.account_id;
  const mine = (await env.DB.prepare("SELECT * FROM positions WHERE investor_id = ? AND account_id = ?").bind(investorId, A).all()).results;
  const fundIds = [...new Set(mine.map((p) => p.fund_id))];
  const funds = [];
  for (const fid of fundIds) {
    const f = await env.DB.prepare("SELECT id, name, entity FROM funds WHERE id = ? AND account_id = ?").bind(fid, A).first();
    const settings = Object.fromEntries((await env.DB.prepare("SELECT key, value FROM settings WHERE account_id = ? AND key IN (?, ?)").bind(A, `fund_terms:${fid}`, `fund_pending:${fid}`).all()).results.map((r) => [r.key, r.value]));
    const T = terms(settings, fid);
    const positions = (await env.DB.prepare("SELECT * FROM positions WHERE fund_id = ? AND account_id = ?").bind(fid, A).all()).results;
    const txns = (await env.DB.prepare("SELECT t.id, t.position_id, t.kind, t.bucket, t.amount, t.on_date FROM capital_txns t JOIN positions p ON p.id = t.position_id WHERE p.fund_id = ? AND p.account_id = ? AND t.account_id = ?").bind(fid, A, A).all()).results;
    const data = { positions, capital_txns: txns, investors: [{ id: inv.id, name: inv.name }] };
    const own = (asOf) => fundAccounts(fid, data, T, asOf).rows.filter((r) => r.pos.investor_id === investorId);
    const cur = own(undefined);
    const firstOn = cur.map((r) => r.first_on).filter(Boolean).sort()[0];
    const quarters = [];
    if (firstOn) { let q = quarterOf(firstOn); const last = lastFullQuarter(); while (q <= last) { quarters.push(q); const y = +q.slice(0, 4), k = +q.slice(-1); q = k === 4 ? `${y + 1}-Q1` : `${y}-Q${k + 1}`; } }
    const statements = quarters.reverse().map((q) => {
      const { start, end } = quarterRange(q);
      const before = new Date(Date.parse(start) - 864e5).toISOString().slice(0, 10);
      const a0 = own(before), a1 = own(end);
      return { quarter: q, start, end, positions: a1.map((r) => {
        const r0 = a0.find((x) => x.pos.id === r.pos.id);
        const tq = r.txns.filter((t) => t.on_date >= start);
        const sumT = (k, b) => tq.filter((t) => t.kind === k && (!b || t.bucket === b) && t.bucket !== "compensation").reduce((s, t) => s + t.amount, 0);
        return { class: r.pos.class, opening: r0?.unreturned || 0, contributed: sumT("contribution"), capital_back: sumT("distribution", "capital"), closing: r.unreturned,
          pref_accrued: r.pref_accrued, pref_paid: r.pref_paid, pref_owed: r.pref_owed, pref_due: r.pref_due, next_pref_on: r.next_pref_on, schedule: r.pref_schedule,
          paid_quarter: sumT("distribution"), paid_total: r.distributed, share: r.share };
      }) };
    });
    let pending = []; try { pending = JSON.parse(settings[`fund_pending:${fid}`] || "[]"); } catch {}
    // Returns stay hidden from investors while the fund is Draft; the owner's preview still shows them, labelled Draft.
    const showReturns = pending.length === 0 || accountId !== null;
    funds.push({
      id: fid, name: f.name, entity: f.entity, draft: pending.length > 0,
      positions: cur.map((r) => ({ id: r.pos.id, class: r.pos.class, committed: r.committed || null, contributed: r.contributed, distributed: r.distributed, unreturned: r.unreturned,
        pref_accrued: r.pref_accrued, pref_paid: r.pref_paid, pref_owed: r.pref_owed, pref_due: r.pref_due, first_payout_on: r.first_payout_on, next_pref_on: r.next_pref_on, schedule: r.pref_schedule,
        share: r.share, returns: showReturns ? positionReturns(r.txns, undefined, { closed: r.pos.status === "closed" }) : null, txns: r.txns.filter((t) => t.bucket !== "compensation").map((t) => ({ on_date: t.on_date, kind: t.kind, bucket: t.bucket, amount: t.amount })) })),
      statements
    });
  }
  const docs = (await env.DB.prepare(`SELECT d.id, d.fund_id, d.title, d.file_name, d.size, d.uploaded_at FROM documents d WHERE d.account_id = ? AND d.shared = 1 ${k1Gate(env, "d")} AND (d.investor_id = ? OR (d.investor_id IS NULL AND d.fund_id IN (SELECT fund_id FROM positions WHERE investor_id = ? AND account_id = ?))) ORDER BY d.uploaded_at DESC`).bind(A, investorId, investorId, A).all()).results;
  return { investor: { name: inv.name }, funds, documents: docs, as_of: new Intl.DateTimeFormat("en-CA", { timeZone: env.FUND_TZ || "America/New_York" }).format(new Date()) };
}

const ASSETS = /^\/(portal\.html|portal\.js|capital\.js|theme\.js|wordmark\.js|funds\.css|kh\/[a-z0-9.-]+\.(css|js)|icon[a-z0-9-]*\.(svg|png)|fonts\/[^/]+|robots\.txt)$/;

async function portal(request, env, url) {
  const p = url.pathname, m = request.method;
  if (m !== "GET" && m !== "POST") return json({ error: "Not allowed." }, 405);
  if (m === "POST") { const o = request.headers.get("origin"); if (o && o !== url.origin) return json({ error: "Not allowed." }, 403); }
  // Assets serve portal.html at the pretty path /portal (asking for /portal.html redirects there), so fetch that.
  if (p === "/" || p === "/index.html" || p === "/portal") return env.ASSETS.fetch(new Request(new URL("/portal", url), request));
  if (ASSETS.test(p) && m === "GET") return env.ASSETS.fetch(request);
  if (!p.startsWith("/portal/api/")) return new Response("Not found.", { status: 404 });
  const body = async () => (await request.json().catch(() => null)) || {};

  if (p === "/portal/api/code" && m === "POST") {
    const email = String((await body()).email || "").trim().toLowerCase().slice(0, 160);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter your email address." }, 400);
    const inv = await env.DB.prepare("SELECT id, name, email, account_id FROM investors WHERE lower(email) = ? AND portal_on = 1 AND account_id IN (SELECT id FROM accounts WHERE portal_allowed = 1) AND (? IS NULL OR account_id = ?) ORDER BY account_id LIMIT 1").bind(email, env.PORTAL_ACCOUNT ?? null, env.PORTAL_ACCOUNT ?? null).first();
    if (!inv) return json({ ok: true, message: SAME });
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM portal_codes WHERE investor_id = ? AND created_at > ?").bind(inv.id, new Date(Date.now() - 3600e3).toISOString()).first();
    if (recent.n >= 5) { await log(env, inv.id, "code_limited"); return json({ ok: true, message: SAME }); }
    let r; do { r = crypto.getRandomValues(new Uint32Array(1))[0]; } while (r >= 4294000000);   // no modulo bias
    const code = String(r % 1000000).padStart(6, "0");
    await env.DB.prepare("INSERT INTO portal_codes (account_id, id, investor_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").bind(inv.account_id, crypto.randomUUID(), inv.id, await sha256(`${inv.id}:${code}`), now(), later(10 * 60e3)).run();
    try {
      await sendMail(env, { to: inv.email, subject: `Your Keeps Tally sign-in code: ${code}`, text: `Your sign-in code is ${code}. It works once, for the next 10 minutes.\n\nIf you didn't ask for it, you can ignore this email.\n\nKeeps Tally` });
      await log(env, inv.id, "code_sent", "", request);
    } catch (e) { await log(env, inv.id, "code_failed", e.message); }
    return json({ ok: true, message: SAME });
  }
  if (p === "/portal/api/verify" && m === "POST") {
    const b = await body(); const email = String(b.email || "").trim().toLowerCase(), code = String(b.code || "").replace(/\D/g, "");
    const bad = json({ error: "That code didn't work. Ask for a new one." }, 401);
    const inv = await env.DB.prepare("SELECT id, account_id FROM investors WHERE lower(email) = ? AND portal_on = 1 AND account_id IN (SELECT id FROM accounts WHERE portal_allowed = 1) AND (? IS NULL OR account_id = ?) ORDER BY account_id LIMIT 1").bind(email, env.PORTAL_ACCOUNT ?? null, env.PORTAL_ACCOUNT ?? null).first();
    if (!inv || code.length !== 6) return bad;
    const c = await env.DB.prepare("SELECT id, code_hash, tries FROM portal_codes WHERE investor_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1").bind(inv.id, now()).first();
    if (!c || c.tries >= 5) return bad;
    if (c.code_hash !== await sha256(`${inv.id}:${code}`)) { await env.DB.prepare("UPDATE portal_codes SET tries = tries + 1 WHERE id = ?").bind(c.id).run(); await log(env, inv.id, "code_wrong", "", request); return bad; }
    await env.DB.prepare("UPDATE portal_codes SET used_at = ? WHERE id = ?").bind(now(), c.id).run();
    const token = rand(32);
    await env.DB.prepare("INSERT INTO portal_sessions (account_id, token_hash, investor_id, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)").bind(inv.account_id, await sha256(token), inv.id, now(), later(12 * 3600e3), now()).run();
    await log(env, inv.id, "signed_in", "", request);
    return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200` });
  }
  if (p === "/portal/api/signout" && m === "POST") {
    const mt = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
    if (mt) await env.DB.prepare("DELETE FROM portal_sessions WHERE token_hash = ?").bind(await sha256(mt[1])).run();
    return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
  }
  const who = await session(request, env);
  if (!who) return json({ error: "Sign in to see your investment." }, 401);
  if (p === "/portal/api/me" && m === "GET") {
    await env.DB.prepare("UPDATE portal_sessions SET last_seen = ? WHERE investor_id = ?").bind(now(), who).run();
    await log(env, who, "viewed", url.searchParams.get("view") || "overview");
    return json(await investorPayload(env, who));
  }
  let d;
  if ((d = p.match(/^\/portal\/api\/doc\/([A-Za-z0-9-]{8,80})$/)) && m === "GET") {
    const doc = await env.DB.prepare(`SELECT * FROM documents WHERE id = ? AND shared = 1 ${k1Gate(env, "documents")} AND account_id = (SELECT account_id FROM investors WHERE id = ?) AND (investor_id = ? OR (investor_id IS NULL AND fund_id IN (SELECT fund_id FROM positions WHERE investor_id = ?)))`).bind(d[1], who, who, who).first();
    if (!doc || !env.DOCS) return json({ error: "Not found." }, 404);
    const file = await env.DOCS.get(doc.file_key, "arrayBuffer");
    if (!file) return json({ error: "Not found." }, 404);
    await log(env, who, "downloaded", doc.title, request);
    return new Response(file, { headers: { "content-type": doc.mime, "content-disposition": `attachment; filename="${doc.file_name.replace(/[^A-Za-z0-9 ._-]/g, "")}"`, "cache-control": "no-store" } });
  }
  return json({ error: "Not found." }, 404);
}
