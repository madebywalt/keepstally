// Owner sign-in for hosted accounts. Same one-time email code as the
// investor portal: 6 digits, stored only as a hash, 10 minutes, 5 tries, single use; sessions are a random token
// whose hash is stored; 5 codes per person per hour. Owner tables (users, user_codes, user_sessions) are separate
// from the portal's, so an investor session never opens the owner app and an owner session never opens the portal.
// The owner keeps Cloudflare Access until he switches; authorize() in worker.js accepts either.
import { sha256 } from "./portal.js";
import { sendMail, mailConfigured, fromName, hasBankNumber, companyFooter } from "./mail.js";
import { createAccount, assignSlug } from "./provision.js";
import { slugFrom } from "./hosts.js";
import { kwConfig, kwSignIn, kwStillOpen, formHop, kwEnd, oneSignin, noneFor } from "./keepswatch.js";

export const OWNER_COOKIE = "kt_owner";
const now = () => new Date().toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", ...headers } });
const isEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const SAME = "If that email has access, a code is on its way. It works for 10 minutes.";
const BAD = "That code didn't work. Check it, or send a new one.";
const sixDigits = () => { let r; do { r = crypto.getRandomValues(new Uint32Array(1))[0]; } while (r >= 4294000000); return String(r % 1000000).padStart(6, "0"); };

export async function userLog(env, { user_id = null, account_id = null, event, detail = "", req = null }) {
  const ip = req ? (req.headers.get("cf-connecting-ip") || "").slice(0, 64) : null, ua = req ? (req.headers.get("user-agent") || "").slice(0, 160) : null;
  await env.DB.prepare("INSERT INTO user_log (user_id, account_id, event, detail, ip, ua, at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(user_id, account_id, event, String(detail).slice(0, 300), ip, ua, now()).run().catch(() => {});
}

// Extra permissions are for Viewers only (an Owner can already do everything). Unknown names are dropped.
export const PERMS = ["loan_balances"];
export const permsOf = (m) => (m && m.role === "viewer" ? String(m.perms || "").split(",").filter((x) => PERMS.includes(x)) : []);
// The owner's session from the kt_owner cookie, with their role in the session's account. null if none or ended.
export async function ownerSession(request, env) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${OWNER_COOKIE}=([a-f0-9]{64})`));
  if (!m) return null;
  const th = await sha256(m[1]);
  const s = await env.DB.prepare(`SELECT s.user_id, s.account_id, s.expires_at, s.kw_session_id, s.kw_checked_at, u.email, u.name, mb.role, mb.perms FROM user_sessions s
    JOIN users u ON u.id = s.user_id JOIN members mb ON mb.user_id = s.user_id AND mb.account_id = s.account_id WHERE s.token_hash = ?`).bind(th).first();
  if (!s || s.expires_at < now()) return null;   // removing a member deletes the membership, which ends the session at once
  if (!(await kwStillOpen(env, th, s))) return null;
  return { email: s.email, name: s.name, user_id: s.user_id, account_id: s.account_id, role: s.role, perms: permsOf(s), via: "code" };
}

// The owner through Cloudflare Access: his user row and account-1 ownership are made on first use.
export async function accessUser(env, email) {
  let u = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (!u) { u = { id: crypto.randomUUID() }; await env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)").bind(u.id, email, now()).run(); }
  await env.DB.prepare("INSERT INTO members (account_id, user_id, role, added_at) VALUES (1, ?, 'owner', ?) ON CONFLICT (account_id, user_id) DO NOTHING").bind(u.id, now()).run();
  const mb = await env.DB.prepare("SELECT role FROM members WHERE account_id = 1 AND user_id = ?").bind(u.id).first();
  return { email, user_id: u.id, account_id: 1, role: mb.role, via: "access" };
}

async function inviteByToken(env, token) {
  if (!/^[a-f0-9]{64}$/.test(token || "")) return null;
  const v = await env.DB.prepare(`SELECT i.*, a.name AS org, u.name AS by_name, u.email AS by_email FROM invites i JOIN accounts a ON a.id = i.account_id
    LEFT JOIN users u ON u.id = i.created_by WHERE i.token_hash = ?`).bind(await sha256(token)).first();
  if (!v || v.used_at || !v.sent_at || v.expires_at < now()) return null;
  return v;
}

// /auth/api/*: code, verify, invite lookup, sign-out. Reachable without a session.
export async function handleAuth(request, env, url) {
  const p = url.pathname, m = request.method;
  if (m === "POST") { const o = request.headers.get("origin"); if (o !== url.origin) return json({ error: "Not allowed." }, 403); } // Origin must be present and ours
  const body = async () => (await request.json().catch(() => null)) || {};
  let mm;
  if ((mm = p.match(/^\/auth\/api\/invite\/([a-f0-9]{64})$/)) && m === "GET") {
    const v = await inviteByToken(env, mm[1]); if (!v) return json({ error: "This invite no longer works." }, 404);
    return json({ org: v.org, role: v.role, invited_by: v.by_name || v.by_email || "Your fund", email: v.email });
  }
  if (p === "/auth/api/config" && m === "GET") {
    const c = kwConfig(env);
    if (/^https:\/\/[a-z0-9.-]+(\/[A-Za-z0-9/_?=&.-]*)?$/i.test(String(env.SIGNUP_URL || ""))) c.signup_url = env.SIGNUP_URL;   // off until the sign-up service is live
    // One sign-in: a new kw_hop (keeping the wanted path) and its state for the Keeps Watch form.
    if (c.keeps_watch && oneSignin(env)) { const h = await formHop(request); c.keeps_watch.state = h.state; return json(c, 200, { "set-cookie": h.cookie }); }
    return json(c);
  }
  if (p === "/auth/api/keepswatch" && m === "POST") return kwSignIn(request, env);
  if (p === "/auth/api/code" && m === "POST") {
    const b = await body(); const email = String(b.email || "").trim().toLowerCase().slice(0, 160);
    if (!isEmail(email)) return json({ error: "Enter your email address." }, 400);
    let user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    // An invite lets a new person get their first code; it never changes which email the code goes to.
    if (b.invite) {
      const v = await inviteByToken(env, String(b.invite));
      if (!v || v.email !== email) return json({ ok: true, message: SAME });
      if (!user) { user = { id: crypto.randomUUID() }; await env.DB.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)").bind(user.id, email, null, now()).run(); }
    }
    // A brand-new install: account 1 has nobody yet. The first person whose email is in OWNER_EMAILS becomes its Owner.
    if (!b.invite && !(env.HOST_ACCOUNT > 1) && String(env.OWNER_EMAILS || "").toLowerCase().split(",").map((x) => x.trim()).includes(email)
      && !(await env.DB.prepare("SELECT 1 AS y FROM members WHERE account_id = 1 LIMIT 1").first())) {
      if (!user) { user = { id: crypto.randomUUID() }; await env.DB.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)").bind(user.id, email, null, now()).run(); }
      await env.DB.prepare("INSERT INTO members (account_id, user_id, role, added_at) VALUES (1, ?, 'owner', ?) ON CONFLICT (account_id, user_id) DO NOTHING").bind(user.id, now()).run();
    }
    const member = user && await env.DB.prepare("SELECT account_id FROM members WHERE user_id = ? AND source IS NULL AND (? IS NULL OR account_id = ?) LIMIT 1").bind(user.id, env.HOST_ACCOUNT ?? null, env.HOST_ACCOUNT ?? null).first(); // Keeps Watch staff sign in only through Keeps Watch
    if (!user || (!member && !b.invite)) return json({ ok: true, message: SAME });
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM user_codes WHERE user_id = ? AND created_at > ?").bind(user.id, new Date(Date.now() - 3600e3).toISOString()).first();
    if (recent.n >= 5) { await userLog(env, { user_id: user.id, event: "code_limited", req: request }); return json({ ok: true, message: SAME }); }
    const host = new URL(request.url).hostname;   // codes on screen: a private test copy on workers.dev, or your own computer (DEV_LOCAL_CODES)
    const testCodes = (env.TEST_SHOW_CODES === "on" && host.endsWith(".workers.dev")) || (env.DEV_LOCAL_CODES === "on" && ["localhost", "127.0.0.1"].includes(host));
    if (!mailConfigured(env) && !testCodes) { await userLog(env, { user_id: user.id, event: "code_failed", detail: "sending off", req: request }); return json({ ok: true, message: SAME }); }
    const code = sixDigits();
    await env.DB.prepare("INSERT INTO user_codes (id, user_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), user.id, await sha256(`${user.id}:${code}`), now(), later(10 * 60e3)).run();
    if (testCodes) return json({ ok: true, message: SAME, demo_code: code }); // private test copy only: no email is sent
    try {
      await sendMail(env, { to: email, subject: `Your Keeps Tally sign-in code: ${code}`, text: `Your sign-in code is ${code}. It works once, for the next 10 minutes.\n\nIf you didn't ask for it, you can ignore this email.\n\nKeeps Tally` });
      await userLog(env, { user_id: user.id, event: "code_sent", req: request });
    } catch (e) { await userLog(env, { user_id: user.id, event: "code_failed", detail: e.message, req: request }); }
    return json({ ok: true, message: SAME });
  }
  if (p === "/auth/api/verify" && m === "POST") {
    const b = await body(); const email = String(b.email || "").trim().toLowerCase(), code = String(b.code || "").replace(/\D/g, "");
    const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (!user || code.length !== 6) return json({ error: BAD }, 401);
    const c = await env.DB.prepare("SELECT id, code_hash, tries FROM user_codes WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1").bind(user.id, now()).first();
    if (!c || c.tries >= 5) return json({ error: BAD }, 401);
    if (c.code_hash !== await sha256(`${user.id}:${code}`)) {
      await env.DB.prepare("UPDATE user_codes SET tries = tries + 1 WHERE id = ?").bind(c.id).run();
      await userLog(env, { user_id: user.id, event: "code_wrong", req: request });
      return json({ error: BAD }, 401);
    }
    await env.DB.prepare("UPDATE user_codes SET used_at = ? WHERE id = ?").bind(now(), c.id).run();
    // Accepting an invite: the code proved they own the invited email, so the membership is made now, once.
    if (b.invite) {
      const v = await inviteByToken(env, String(b.invite));
      if (v && v.email === email) {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO members (account_id, user_id, role, added_at) VALUES (?, ?, ?, ?) ON CONFLICT (account_id, user_id) DO UPDATE SET source = NULL, kw_company = NULL").bind(v.account_id, user.id, v.role, now()), // an invite here makes it a normal member
          env.DB.prepare("UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(now(), v.id),
          // The shared name comes from an invite only for account 1; other companies can't name someone for everyone.
          env.DB.prepare("UPDATE users SET name = COALESCE(name, ?) WHERE id = ?").bind(v.account_id === 1 ? (v.name || null) : null, user.id)
        ]);
        await userLog(env, { user_id: user.id, account_id: v.account_id, event: "invite_accepted", detail: v.id, req: request });
      }
    }
    const mb = await env.DB.prepare("SELECT account_id FROM members WHERE user_id = ? AND source IS NULL AND (? IS NULL OR account_id = ?) ORDER BY account_id LIMIT 1").bind(user.id, env.HOST_ACCOUNT ?? null, env.HOST_ACCOUNT ?? null).first();
    if (!mb) return json({ error: BAD }, 401);
    const token = rand(32);
    await env.DB.prepare("INSERT INTO user_sessions (token_hash, user_id, account_id, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)").bind(await sha256(token), user.id, mb.account_id, now(), later(12 * 3600e3), now()).run();
    await userLog(env, { user_id: user.id, account_id: mb.account_id, event: "signed_in", req: request });
    return json({ ok: true }, 200, { "set-cookie": `${OWNER_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200` });
  }
  if (p === "/auth/api/signout" && m === "POST") {
    const mt = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${OWNER_COOKIE}=([a-f0-9]{64})`));
    let ended = true;
    if (mt) {
      const th = await sha256(mt[1]);
      // One sign-in: end Keeps Watch and every Keeps app in this browser. If that fails, no hops here for 12 hours.
      if (oneSignin(env)) { const s0 = await env.DB.prepare("SELECT kw_session_id FROM user_sessions WHERE token_hash = ?").bind(th).first(); ended = await kwEnd(env, s0?.kw_session_id); }
      await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(th).run();
    }
    if (oneSignin(env) && !ended) { const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); h.append("set-cookie", `${OWNER_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`); h.append("set-cookie", noneFor(43200)); return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h }); }
    return json({ ok: true }, 200, { "set-cookie": `${OWNER_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
  }
  return json({ error: "Not found." }, 404);
}

// ---------- People: members and invites of the signed-in account ----------
export async function peopleData(env, user) {
  const A = user.account_id;
  const members = (await env.DB.prepare("SELECT u.id AS user_id, u.name, u.email, mb.role, mb.perms FROM members mb JOIN users u ON u.id = mb.user_id WHERE mb.account_id = ? ORDER BY mb.added_at").bind(A).all()).results
    .map((m) => ({ ...m, perms: permsOf(m), me: m.user_id === user.user_id }));
  const invites = (await env.DB.prepare("SELECT id, name, email, role, sent_at FROM invites WHERE account_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at").bind(A, now()).all()).results;
  return { me_role: user.role, members, invites };
}

// Send one invite. The new token is written first and only then emailed, so a failed write never mails a dead link.
// A fresh token on each send means only the newest email's link works; the 7 days start again.
async function sendInvite(env, url, user, v, request, HttpError) {
  const org = (await env.DB.prepare("SELECT name FROM accounts WHERE id = ?").bind(v.account_id).first()).name;
  // Other companies: at most 25 invite emails a day, their name on it, replies to the person who sent it.
  let extra = {};
  if (v.account_id !== 1) {
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM invites WHERE account_id = ? AND sent_at > ?").bind(v.account_id, new Date(Date.now() - 864e5).toISOString()).first()).n;
    if (n >= 25) throw new HttpError("This company has sent 25 invites in the last day. Try again tomorrow.", 429);
    extra = { from: `${fromName(org) || "Keeps Tally"} via Keeps Tally <hello@keepstally.com>`, reply_to: user.email };
  }
  const token = rand(32), link = `${url.origin}/signin.html?invite=${token}`;
  const prev = { token_hash: v.token_hash, sent_at: v.sent_at, expires_at: v.expires_at };
  const w = await env.DB.prepare("UPDATE invites SET token_hash = ?, sent_at = ?, expires_at = ? WHERE id = ? AND account_id = ? AND used_at IS NULL").bind(await sha256(token), now(), later(7 * 864e5), v.id, v.account_id).run();
  if (!w.meta.changes) throw new HttpError("No such invite.", 404);
  try {
    await sendMail(env, { to: v.email, subject: `Join ${org} on Keeps Tally`, text: `${user.name || user.email} invited you to ${org} on Keeps Tally as ${v.role === "owner" ? "an Owner" : "a Viewer"}.\n\nAccept here: ${link}\n\nThe link works once, for 7 days. You'll sign in with a one-time code sent to this email. No password needed.\n\nKeeps Tally`, ...extra });
  } catch (e) {
    // Not mailed: put the invite back as it was, so the unmailed link never works.
    await env.DB.prepare("UPDATE invites SET token_hash = ?, sent_at = ?, expires_at = ? WHERE id = ? AND account_id = ?").bind(prev.token_hash, prev.sent_at, prev.expires_at, v.id, v.account_id).run();
    throw new HttpError(`The invite email didn't send: ${e.message}`, 502);
  }
  await userLog(env, { user_id: user.user_id, account_id: v.account_id, event: "invite_sent", detail: v.email, req: request });
}

// ---------- New accounts (the owner only: an Owner whose email is in the OWNER_EMAILS secret). No customer self-signup. ----------
export const isAdmin = (env, user) => user.role === "owner" && String(env.OWNER_EMAILS || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean).includes(String(user.email).toLowerCase());
export async function adminData(env, user) {
  if (!isAdmin(env, user)) return null;
  const accounts = (await env.DB.prepare(`SELECT a.id, a.name, a.created_at, (SELECT COUNT(*) FROM members m WHERE m.account_id = a.id) AS members FROM accounts a WHERE a.id <> 1 ORDER BY a.id`).all()).results;
  const invites = (await env.DB.prepare("SELECT id, account_id, name, email, role, sent_at FROM invites WHERE account_id <> 1 AND used_at IS NULL AND expires_at > ? ORDER BY created_at").bind(now()).all()).results;
  return { accounts: accounts.map((a) => ({ ...a, invites: invites.filter((v) => v.account_id === a.id) })) };
}
export async function handleAdmin(request, env, url, user, HttpError) {
  if (!isAdmin(env, user)) throw new HttpError("Not found.", 404);
  const p = url.pathname, m = request.method; let mm;
  const body = async () => { const b = await request.json().catch(() => null); if (!b || typeof b !== "object") throw new HttpError("Bad request."); return b; };
  if (p === "/api/admin/accounts" && m === "POST") {
    const b = await body();
    const name = String(b.name || "").trim().slice(0, 80); if (!name) throw new HttpError("Name the fund or company.");
    const email = String(b.owner_email || "").trim().toLowerCase().slice(0, 160); if (!isEmail(email)) throw new HttpError("Enter the first Owner's email.");
    const ownerName = String(b.owner_name || "").trim().slice(0, 80) || null;
    // The investor portal starts off for every new account (plan decision); the owner turns it on after the leak check.
    const a = { id: await createAccount(env, { name }) };   // one way to make an account (also used by the sign-up service)
    await assignSlug(env, a.id, slugFrom(name));   // its own address name, as every company but account 1
    await env.DB.prepare("INSERT INTO invites (id, account_id, email, name, role, token_hash, created_at, created_by, expires_at) VALUES (?, ?, ?, ?, 'owner', ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), a.id, email, ownerName, `unsent:${crypto.randomUUID()}`, now(), user.user_id, later(7 * 864e5)).run();
    await userLog(env, { user_id: user.user_id, account_id: a.id, event: "account_created", detail: `${name}; owner invite for ${email}`, req: request });
    return { ok: true, id: a.id };
  }
  if ((mm = p.match(/^\/api\/admin\/invites\/([A-Za-z0-9-]{8,80})\/send$/)) && m === "POST") {
    const v = await env.DB.prepare("SELECT * FROM invites WHERE id = ? AND account_id <> 1 AND used_at IS NULL").bind(mm[1]).first();
    if (!v) throw new HttpError("No such invite.", 404);
    await sendInvite(env, url, user, v, request, HttpError);
    return { ok: true };
  }
  if ((mm = p.match(/^\/api\/admin\/invites\/([A-Za-z0-9-]{8,80})$/)) && m === "DELETE") {
    await env.DB.prepare("DELETE FROM invites WHERE id = ? AND account_id <> 1 AND used_at IS NULL").bind(mm[1]).run();
    return { ok: true };
  }
  return null;
}

export async function handlePeople(request, env, url, user, HttpError) {
  const A = user.account_id, p = url.pathname, m = request.method;
  if (user.role !== "owner") throw new HttpError("Only an Owner can change people.", 403);
  const body = async () => { const b = await request.json().catch(() => null); if (!b || typeof b !== "object") throw new HttpError("Bad request."); return b; };
  const owners = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE account_id = ? AND role = 'owner'").bind(A).first()).n;
  let mm;
  if (p === "/api/people/invites" && m === "POST") {
    const b = await body(); const email = String(b.email || "").trim().toLowerCase().slice(0, 160);
    if (!isEmail(email)) throw new HttpError("Enter their email address.");
    const role = b.role === "owner" ? "owner" : "viewer";
    const already = await env.DB.prepare("SELECT 1 FROM members mb JOIN users u ON u.id = mb.user_id WHERE mb.account_id = ? AND u.email = ?").bind(A, email).first();
    if (already) throw new HttpError("That person is already in this account.");
    // The token itself is never stored; only its hash. It is shown once, in the email, when the owner presses Send.
    const name = String(b.name || "").trim().slice(0, 80) || null;
    // Until it is sent, the invite holds a random placeholder that can't match any link.
    await env.DB.prepare("INSERT INTO invites (id, account_id, email, name, role, token_hash, created_at, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), A, email, name, role, `unsent:${crypto.randomUUID()}`, now(), user.user_id, later(7 * 864e5)).run();
    await userLog(env, { user_id: user.user_id, account_id: A, event: "invite_created", detail: `${email} as ${role}`, req: request });
    return { ok: true };
  }
  if ((mm = p.match(/^\/api\/people\/invites\/([A-Za-z0-9-]{8,80})\/send$/)) && m === "POST") {
    const v = await env.DB.prepare("SELECT * FROM invites WHERE id = ? AND account_id = ? AND used_at IS NULL").bind(mm[1], A).first();
    if (!v) throw new HttpError("No such invite.", 404);
    await sendInvite(env, url, user, v, request, HttpError);
    return { ok: true };
  }
  if ((mm = p.match(/^\/api\/people\/invites\/([A-Za-z0-9-]{8,80})$/)) && m === "DELETE") {
    const r = await env.DB.prepare("DELETE FROM invites WHERE id = ? AND account_id = ? AND used_at IS NULL").bind(mm[1], A).run();
    if (!r.meta.changes) throw new HttpError("No such invite.", 404);   // isolation test: another company's id answers 404, not ok
    await userLog(env, { user_id: user.user_id, account_id: A, event: "invite_cancelled", detail: mm[1], req: request });
    return { ok: true };
  }
  // "Update loan balances": an Owner gives it to one Viewer at most. Giving it to someone takes it from anyone else.
  if ((mm = p.match(/^\/api\/people\/([A-Za-z0-9-]{8,80})\/perms$/)) && m === "PUT") {
    const b = await body(); const on = b.loan_balances === true;
    const target = await env.DB.prepare("SELECT role FROM members WHERE account_id = ? AND user_id = ?").bind(A, mm[1]).first();
    if (!target) throw new HttpError("No such person.", 404);
    if (on && target.role !== "viewer") throw new HttpError("Owners can already update loan balances.");
    await env.DB.batch(on ? [
      env.DB.prepare("UPDATE members SET perms = '' WHERE account_id = ? AND perms <> ''").bind(A),
      env.DB.prepare("UPDATE members SET perms = 'loan_balances' WHERE account_id = ? AND user_id = ?").bind(A, mm[1])
    ] : [env.DB.prepare("UPDATE members SET perms = '' WHERE account_id = ? AND user_id = ?").bind(A, mm[1])]);
    await userLog(env, { user_id: user.user_id, account_id: A, event: on ? "perm_given" : "perm_taken", detail: `${mm[1]} loan_balances`, req: request });
    return { ok: true };
  }
  if ((mm = p.match(/^\/api\/people\/([A-Za-z0-9-]{8,80})$/)) && (m === "PUT" || m === "DELETE")) {
    const target = await env.DB.prepare("SELECT role FROM members WHERE account_id = ? AND user_id = ?").bind(A, mm[1]).first();
    if (!target) throw new HttpError("No such person.", 404);
    const role = m === "PUT" ? ((await body()).role === "owner" ? "owner" : "viewer") : null;
    if (target.role === "owner" && (m === "DELETE" || role === "viewer") && (await owners()) <= 1) throw new HttpError("A fund needs at least one Owner.");
    if (m === "PUT") await env.DB.prepare("UPDATE members SET role = ?, perms = '' WHERE account_id = ? AND user_id = ?").bind(role, A, mm[1]).run(); // a role change clears extra permissions
    else await env.DB.batch([
      env.DB.prepare("DELETE FROM members WHERE account_id = ? AND user_id = ?").bind(A, mm[1]),
      env.DB.prepare("DELETE FROM user_sessions WHERE account_id = ? AND user_id = ?").bind(A, mm[1])
    ]);
    await userLog(env, { user_id: user.user_id, account_id: A, event: m === "PUT" ? "role_changed" : "member_removed", detail: `${mm[1]}${role ? ` to ${role}` : ""}`, req: request });
    return { ok: true };
  }
  return null;
}
