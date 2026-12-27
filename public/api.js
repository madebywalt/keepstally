import { callNotice, localDay } from "./capital.js";
// Data layer. Live: the Worker's /api. Demo (demo.html): SAMPLE data held in memory, nothing saved.
export const DEMO = !!globalThis.KF_DEMO;
let store = null;

async function call(method, path, body) {
  if (DEMO) throw new Error("Demo: nothing is sent. This is made-up SAMPLE data.");   // the last guard: no demo request leaves the browser
  const res = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(out.error || `Couldn't load (${res.status}).`); e.status = res.status; e.lapsed = !!out.lapsed; e.closed = !!out.closed; e.pay_url = out.pay_url || null; if (out.suspended) Object.assign(e, { suspended: true, owner: !!out.owner, note: out.note || null, contact: out.contact || null }); throw e; }
  return out;
}

export async function load() {
  if (DEMO) { if (!store) store = structuredClone((await import("./sample.js")).SAMPLE); return store; }
  store = await call("GET", "/api/data");
  return store;
}

const local = (fn) => { fn(store); return Promise.resolve({ ok: true, demo: true }); };

export function savePlan(id, plan, meta) {
  if (DEMO) return local((s) => { const b = s.buildings.find((x) => x.id === id); Object.assign(b, { plan, ...meta, plan_as_of: localDay() }); });
  return call("PUT", `/api/buildings/${encodeURIComponent(id)}/plan`, { plan, ...meta });
}

// Settings (Standard - Keeps settings).
const spOf = (s) => (s.settings_page = s.settings_page || { company: {}, email: {}, plan: { state: "none" }, portal: {}, me: {} });
export function saveCompany(v) {
  if (DEMO) return local((s) => { Object.assign(spOf(s).company, { name: v.name, phone: v.phone, email: v.email, address: v.address }); });
  return call("PUT", "/api/settings/company", v);
}
export function saveMe(v) {
  if (DEMO) return local((s) => { spOf(s).me.name = v.name; });
  return call("PUT", "/api/me", v);
}
export async function saveLogo(blob) {
  if (DEMO) return local(() => {});
  const res = await fetch("/api/settings/logo", { method: "POST", headers: { "content-type": blob.type || "image/png" }, body: blob, credentials: "same-origin" });
  const out = await res.json().catch(() => ({})); if (!res.ok) throw new Error(out.error || "Couldn't save the logo."); return out;
}
export function deleteLogo() {
  if (DEMO) return local((s) => { spOf(s).company.logo = ""; });
  return call("DELETE", "/api/settings/logo");
}
export function saveFund(f) {
  if (DEMO) { const id = String(f.name || "fund").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + Math.random().toString(36).slice(2, 10); return local((s) => { s.funds.push({ ...f, id, notes: "" }); }).then(() => ({ ok: true, id })); }
  return call("POST", "/api/funds", f);
}

export function saveBuilding(b) {
  if (DEMO) return local((s) => { const i = s.buildings.findIndex((x) => x.id === b.id); if (i < 0) s.buildings.push({ ...b, plan: null, actuals: [] }); else Object.assign(s.buildings[i], b); });
  return call(b.isNew ? "POST" : "PUT", b.isNew ? "/api/buildings" : `/api/buildings/${encodeURIComponent(b.id)}`, b);
}

export function saveActuals(buildingId, rows, source) {
  if (DEMO) return local((s) => {
    for (const r of rows) {
      const i = s.actuals.findIndex((x) => x.building_id === buildingId && x.month === r.month);
      const row = { ...r, building_id: buildingId, source };
      if (i < 0) s.actuals.push(row); else s.actuals[i] = row;
    }
  });
  return call("PUT", `/api/buildings/${encodeURIComponent(buildingId)}/actuals`, { rows, source });
}

export function deleteActual(buildingId, month) {
  if (DEMO) return local((s) => { s.actuals = s.actuals.filter((x) => !(x.building_id === buildingId && x.month === month)); });
  return call("DELETE", `/api/buildings/${encodeURIComponent(buildingId)}/actuals/${encodeURIComponent(month)}`);
}

export function saveLoan(l) {
  if (DEMO) return local((s) => { s.loans = s.loans || []; const i = s.loans.findIndex((x) => x.id === l.id); if (i < 0) s.loans.push({ ...l }); else Object.assign(s.loans[i], l); });
  return call(l.isNew ? "POST" : "PUT", l.isNew ? "/api/loans" : `/api/loans/${encodeURIComponent(l.id)}`, l);
}

export function saveLoanBalance(id, balance, as_of) {
  if (DEMO) return local((s) => { Object.assign(s.loans.find((x) => x.id === id), { balance, balance_as_of: as_of }); });
  return call("PUT", `/api/loans/${encodeURIComponent(id)}/balance`, { balance, as_of });
}

export function saveFundDefaults(fundId, a) {
  if (DEMO) return local((s) => { s.settings = s.settings || {}; s.settings[`fund_defaults:${fundId}`] = JSON.stringify(a); });
  return call("PUT", `/api/funds/${encodeURIComponent(fundId)}/defaults`, { a });
}

// Investors and capital. Demo: held in memory only.
const uid = () => `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
export function saveInvestor(i) {
  if (DEMO) { const id = i.id || uid(); return local((s) => { s.investors = s.investors || []; const k = s.investors.findIndex((x) => x.id === id); const row = { id, name: i.name, email: i.email || null, kind: i.kind || "individual" }; if (k < 0) s.investors.push(row); else Object.assign(s.investors[k], row); }).then(() => ({ ok: true, id })); }
  return call(i.isNew ? "POST" : "PUT", i.isNew ? "/api/investors" : `/api/investors/${encodeURIComponent(i.id)}`, i);
}
export function savePosition(p) {
  if (DEMO) { const id = p.id || uid(); return local((s) => { s.positions = s.positions || []; const k = s.positions.findIndex((x) => x.id === id); const row = { id, fund_id: p.fund_id, investor_id: p.investor_id, class: p.class, committed: p.committed, committed_on: p.committed_on, status: p.status || "active" }; if (k < 0) s.positions.push(row); else Object.assign(s.positions[k], row); }).then(() => ({ ok: true, id })); }
  return call(p.isNew ? "POST" : "PUT", p.isNew ? "/api/positions" : `/api/positions/${encodeURIComponent(p.id)}`, p);
}
export function addCapital(t) {
  if (DEMO) { if (!t.source) return Promise.reject(new Error("Say which document or record this comes from.")); return local((s) => { s.capital_txns = s.capital_txns || []; s.capital_txns.push({ ...t, id: uid() }); }); }
  return call("POST", "/api/capital", t);
}
export function deleteCapital(id) {
  if (DEMO) return local((s) => { s.capital_txns = (s.capital_txns || []).filter((x) => x.id !== id); });
  return call("DELETE", `/api/capital/${encodeURIComponent(id)}`);
}
export function saveTerms(fundId, terms) {
  if (DEMO) return local((s) => { s.settings = s.settings || {}; s.settings[`fund_terms:${fundId}`] = JSON.stringify(terms); });
  return call("PUT", `/api/funds/${encodeURIComponent(fundId)}/terms`, { terms });
}
export function syncKeepsHouse() {
  if (DEMO) return Promise.resolve({ ok: true, demo: true });
  return call("POST", "/api/sync/keeps-house", {});
}
export function syncRepairs() {
  if (DEMO) return Promise.resolve({ ok: true, demo: true });
  return call("POST", "/api/sync/repairs", {});
}

// Phase 3: portal access, documents, emails. Demo: nothing leaves this screen.
export function setPortal(investorId, on) {
  if (DEMO) return local((s) => { const i = s.investors.find((x) => x.id === investorId); if (on && !i.email) throw new Error("Add the investor's email first."); i.portal_on = on ? 1 : 0; });
  return call("PUT", `/api/investors/${encodeURIComponent(investorId)}/portal`, { on });
}
export function portalLog(investorId) {
  if (DEMO) return Promise.resolve({ log: [{ event: "signed_in", detail: "", at: "2026-12-20T15:02:00Z" }, { event: "viewed", detail: "statements", at: "2026-12-20T15:03:00Z" }] });
  return call("GET", `/api/investors/${encodeURIComponent(investorId)}/portal-log`);
}
export async function uploadDocument(fd) {
  if (DEMO) { const f = fd.get("file"); return local((s) => { s.documents = s.documents || []; s.documents.unshift({ id: uid(), fund_id: fd.get("fund_id"), investor_id: fd.get("investor_id") || null, title: fd.get("title") || f.name, file_name: f.name, mime: f.type, size: f.size, shared: 0, uploaded_at: new Date().toISOString() }); }); }
  const res = await fetch("/api/documents", { method: "POST", body: fd, credentials: "same-origin" });
  const out = await res.json().catch(() => ({})); if (!res.ok) throw new Error(out.error || `Upload failed (${res.status}).`); return out;
}
// K-1 import: one file per request, after the Owner confirmed the investor. No email or notice is sent.
export async function uploadK1(fd) {
  if (DEMO) { const f = fd.get("file"), y = Number(fd.get("tax_year")); return local((s) => { s.documents = s.documents || []; s.documents.unshift({ id: uid(), fund_id: fd.get("fund_id"), investor_id: fd.get("investor_id"), title: `K-1, tax year ${y}`, file_name: `k1-${y}.pdf`, mime: "application/pdf", size: f.size, shared: 0, uploaded_at: new Date().toISOString(), doc_type: "k1", tax_year: y }); const k = (spOf(s).k1 = spOf(s).k1 || { allowed: false, on: false, count: 0 }); k.count++; }); }
  const res = await fetch("/api/k1", { method: "POST", body: fd, credentials: "same-origin" });
  const out = await res.json().catch(() => ({})); if (!res.ok) throw new Error(out.error || `Upload failed (${res.status}).`); return out;
}
export function setK1Portal(on) {
  if (DEMO) return Promise.reject(new Error("K-1s stay private for now. This opens after your CPA or lawyer confirms the electronic consent rules."));
  return call("PUT", "/api/settings/k1-portal", { on: !!on });
}
export function updateDocument(id, patch) {
  if (DEMO) { const d = store?.documents?.find((x) => x.id === id); if (patch.shared && d?.doc_type === "k1") return Promise.reject(new Error("K-1s can't be shown to investors yet. They stay private until your CPA or lawyer confirms the electronic consent rules.")); return local((s) => Object.assign(s.documents.find((x) => x.id === id), patch, { shared: patch.shared ? 1 : 0 })); }
  return call("PUT", `/api/documents/${encodeURIComponent(id)}`, patch);
}
export function setDocSign(id, status) {
  if (DEMO) return local((s) => { const d = s.documents.find((x) => x.id === id); if (d.sign_status === "signed") throw new Error("It's signed. Delete the signed copy first to change this."); d.sign_status = status || null; d.sign_sent_at = status === "sent" ? localDay() : null; });
  return call("PUT", `/api/documents/${encodeURIComponent(id)}/sign`, { status });
}
export async function uploadSigned(id, fd) {
  if (DEMO) { const f = fd.get("file"); return local((s) => { const o = s.documents.find((x) => x.id === id); const nid = uid(); s.documents.unshift({ id: nid, fund_id: o.fund_id, investor_id: o.investor_id || fd.get("investor_id") || null, title: `${o.title} (signed)`, file_name: f.name, mime: f.type, size: f.size, shared: 0, uploaded_at: new Date().toISOString(), signed_from: o.id }); Object.assign(o, { sign_status: "signed", signed_at: fd.get("signed_on") || localDay(), signed_doc_id: nid }); }); }
  const res = await fetch(`/api/documents/${encodeURIComponent(id)}/signed`, { method: "POST", body: fd, credentials: "same-origin" });
  const out = await res.json().catch(() => ({})); if (!res.ok) throw new Error(out.error || `Upload failed (${res.status}).`); return out;
}
export function deleteDocument(id) {
  if (DEMO) return local((s) => { const d = s.documents.find((x) => x.id === id); s.documents = s.documents.filter((x) => x.id !== id); const o = d && d.signed_from && s.documents.find((x) => x.id === d.signed_from); if (o) Object.assign(o, { sign_status: "sent", signed_at: null, signed_doc_id: null }); });
  return call("DELETE", `/api/documents/${encodeURIComponent(id)}`);
}
export function createEmails(e) {
  if (DEMO) return local((s) => { s.emails = s.emails || []; for (const id of e.investor_ids) { const i = s.investors.find((x) => x.id === id); if (i?.email) s.emails.unshift({ id: uid(), fund_id: e.fund_id, investor_id: id, to_email: i.email, subject: e.subject, body: e.body.replace(/\{name\}/g, i.name.split(" ")[0]), status: "draft", created_at: new Date().toISOString() }); } }).then(() => ({ ok: true }));
  return call("POST", "/api/emails", e);
}
export function deleteEmail(id) {
  if (DEMO) return local((s) => { s.emails = s.emails.filter((x) => x.id !== id); });
  return call("DELETE", `/api/emails/${encodeURIComponent(id)}`);
}
// Capital calls: one notice drafted per investor; each goes only when sent by hand. Demo: drafts stay on this screen.
export function createCall(fundId, c) {
  let counts = {};
  if (DEMO) return local((s) => {
    s.emails = s.emails || []; s.capital_calls = s.capital_calls || [];
    const id = uid(), f = s.funds.find((x) => x.id === fundId), lines = [];
    for (const l of c.lines.filter((x) => +x.amount > 0)) {
      const p = s.positions.find((x) => x.id === l.position_id), i = s.investors.find((x) => x.id === p.investor_id); let eid = null;
      if (i?.email) { eid = uid(); const n = callNotice({ fund: f.name, first: i.name.split(" ")[0], amount: +l.amount, due: c.due_date, purpose: c.purpose, basis: c.basis, signer: c.signer || "the fund manager" }); s.emails.unshift({ id: eid, fund_id: fundId, investor_id: i.id, to_email: i.email, subject: n.subject, body: n.body, status: "draft", created_at: new Date().toISOString() }); }
      lines.push({ call_id: id, position_id: p.id, investor_id: p.investor_id, amount: +l.amount, email_id: eid });
    }
    s.capital_calls.unshift({ id, fund_id: fundId, call_date: c.call_date, due_date: c.due_date, purpose: c.purpose || "", total: lines.reduce((t, l) => t + l.amount, 0), created_at: new Date().toISOString(), lines });
    counts = { drafts: lines.filter((l) => l.email_id).length, skipped: lines.filter((l) => !l.email_id).map((l) => l.investor_id) };
  }).then((r) => ({ ...r, ...counts }));
  return call("POST", `/api/funds/${encodeURIComponent(fundId)}/calls`, c);
}
export function addLog(investorId, e) {
  if (DEMO) return local((s) => { s.investor_log = s.investor_log || []; s.investor_log.unshift({ id: uid(), investor_id: investorId, ...e, due_date: e.kind === "task" ? e.due_date || null : null, done_at: null, created_at: new Date().toISOString(), created_by: "avery@example.com" }); });
  return call("POST", `/api/investors/${encodeURIComponent(investorId)}/log`, e);
}
export function setLogDone(id, done) {
  if (DEMO) return local((s) => { const x = s.investor_log.find((y) => y.id === id); x.done_at = done ? new Date().toISOString() : null; });
  return call("PUT", `/api/log/${encodeURIComponent(id)}`, { done });
}
export function deleteLog(id) {
  if (DEMO) return local((s) => { s.investor_log = s.investor_log.filter((y) => y.id !== id); });
  return call("DELETE", `/api/log/${encodeURIComponent(id)}`);
}
export function saveProfile(id, p) {
  if (DEMO) return local((s) => { const i = s.investors.find((x) => x.id === id); Object.assign(i, p, { profile_at: new Date().toISOString(), profile_by: "avery@example.com" }); });
  return call("PUT", `/api/investors/${encodeURIComponent(id)}/profile`, p);
}
export function closeAccount(confirm) {
  if (DEMO) return Promise.reject(new Error("Demo: nothing is closed. This is made-up SAMPLE data."));   // no demo call reaches the server, ever
  return call("POST", "/api/account/close", { confirm });
}
export function setFirstRun(v) {
  if (DEMO) return local((s) => { s.settings = s.settings || {}; s.settings.first_run = JSON.stringify({ skip: v.skip || [], hidden: !!v.hidden }); });
  return call("PUT", "/api/settings/first-run", v);
}
export function setNoticesApproved(approved) {
  if (DEMO) return local((s) => { s.settings = s.settings || {}; s.settings.call_notices_approved = JSON.stringify({ approved, by: "avery@example.com", at: new Date().toISOString() }); });
  return call("PUT", "/api/settings/call-notices", { approved });
}
export function deleteCall(id) {
  if (DEMO) return local((s) => { const c = s.capital_calls.find((x) => x.id === id); const ids = new Set(c.lines.map((l) => l.email_id)); s.emails = s.emails.filter((e) => !ids.has(e.id) || e.status === "sent"); s.capital_calls = s.capital_calls.filter((x) => x.id !== id); });
  return call("DELETE", `/api/calls/${encodeURIComponent(id)}`);
}
export function sendEmail(id) {
  if (DEMO) return Promise.reject(new Error("Demo: nothing is sent."));
  return call("POST", `/api/emails/${encodeURIComponent(id)}/send`, {});
}

// ---------- people (hosted accounts) ----------
export function invitePerson(p) {
  if (DEMO) return local((s) => { s.people.invites.push({ id: `sample-inv-${Date.now()}`, name: p.name, email: p.email, role: p.role, sent_at: null }); });
  return call("POST", "/api/people/invites", p);
}
export function sendInvite(id) {
  if (DEMO) return local((s) => { const v = s.people.invites.find((x) => x.id === id); v.sent_at = localDay(); });
  return call("POST", `/api/people/invites/${encodeURIComponent(id)}/send`, {});
}
export function cancelInvite(id) {
  if (DEMO) return local((s) => { s.people.invites = s.people.invites.filter((x) => x.id !== id); });
  return call("DELETE", `/api/people/invites/${encodeURIComponent(id)}`);
}
export function setPerm(userId, on) {
  if (DEMO) return local((s) => { const m = s.people.members.find((x) => x.user_id === userId); if (on && m.role !== "viewer") throw new Error("Owners can already update loan balances."); if (on) s.people.members.forEach((x) => (x.perms = [])); m.perms = on ? ["loan_balances"] : []; });
  return call("PUT", `/api/people/${encodeURIComponent(userId)}/perms`, { loan_balances: on });
}
export function setRole(userId, role) {
  if (DEMO) return local((s) => { const m = s.people.members.find((x) => x.user_id === userId); if (role === "viewer" && m.role === "owner" && s.people.members.filter((x) => x.role === "owner").length <= 1) throw new Error("The only Owner can't be made a Viewer."); m.role = role; });
  return call("PUT", `/api/people/${encodeURIComponent(userId)}`, { role });
}
export function removePerson(userId) {
  if (DEMO) return local((s) => { const m = s.people.members.find((x) => x.user_id === userId); if (m.role === "owner" && s.people.members.filter((x) => x.role === "owner").length <= 1) throw new Error("The only Owner can't be removed."); s.people.members = s.people.members.filter((x) => x.user_id !== userId); });
  return call("DELETE", `/api/people/${encodeURIComponent(userId)}`);
}

// ---------- new accounts (the owner only) ----------
export function createAccount(a) {
  if (DEMO) return local((s) => { s.admin.accounts.push({ id: s.admin.accounts.length + 2, name: a.name, created_at: new Date().toISOString(), members: 0, invites: [{ id: `sample-ainv-${Date.now()}`, name: a.owner_name, email: a.owner_email, role: "owner", sent_at: null }] }); });
  return call("POST", "/api/admin/accounts", a);
}
export function sendAccountInvite(id) {
  if (DEMO) return local((s) => { for (const a of s.admin.accounts) for (const v of a.invites) if (v.id === id) v.sent_at = localDay(); });
  return call("POST", `/api/admin/invites/${encodeURIComponent(id)}/send`, {});
}
export function cancelAccountInvite(id) {
  if (DEMO) return local((s) => { for (const a of s.admin.accounts) a.invites = a.invites.filter((v) => v.id !== id); });
  return call("DELETE", `/api/admin/invites/${encodeURIComponent(id)}`);
}
