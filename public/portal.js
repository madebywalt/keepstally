// Investor portal: read only. On the portal host it signs in with a one-time email code; in the owner's app,
// portal.html?preview=<investor id> shows exactly what that investor would see (behind Access, nothing logged as theirs).
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fin = (v) => v !== null && v !== undefined && Number.isFinite(+v);
const money = (v) => (fin(v) ? (v < 0 ? "−" : "") + "$" + Math.round(Math.abs(+v)).toLocaleString("en-US") : "—");
const pct = (v) => (fin(v) ? (v * 100).toFixed(1).replace(/\.0$/, "") + "%" : "—");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d) => { const [y, m, dd] = String(d).slice(0, 10).split("-").map(Number); return dd ? `${MONTHS[m - 1]} ${dd}, ${y}` : String(d); };
const CLASS = { A: "Class A", "A+": "Class A+", B: "Class B", GP: "GP" };
const BUCKET = { pref: "Preferred return", capital: "Capital back", profit: "Profit" };
const params = new URLSearchParams(location.search);
const preview = params.get("preview"), demo = params.get("demo");   // demo: SAMPLE data only, for screenshots and design review
let DATA = null, VIEW = "overview", Q = null, EMAIL = "";

async function call(method, path, body) {
  if (demo) throw new Error("Demo: nothing is sent. This is made-up SAMPLE data.");   // no demo request leaves the browser
  const r = await fetch(path, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(out.error || `Couldn't load (${r.status}).`); e.status = r.status; throw e; }
  return out;
}
const shell = (inner) => `<main class="wrap kf-pwrap">${demo ? `<div class="demo-bar">Demo with made-up SAMPLE data.</div>` : ""}${preview ? `<div class="demo-bar">Preview: this is what this investor sees. Nothing here is logged as their visit.</div>` : ""}<div class="kf-ptop"><span class="kh-mark" role="img" aria-label="Keeps Tally">keeps<span class="kt-word" aria-hidden="true">tally</span><svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M12 2 2 10.5V22h20V10.5z"/></svg></span>${DATA && !preview ? `<button class="t-btn" type="button" data-out>Sign out</button>` : ""}</div>${inner}</main>`;

function signIn(step = "email", msg = "") {
  $("#app").innerHTML = shell(`<section class="tile form kf-psign"><h1 style="margin:0 0 6px">Your investment</h1>
    ${step === "email" ? `<p class="help" style="margin:0 0 14px">Enter the email your fund has on file. We'll send a one-time code. There's no password.</p>
      <form data-email><div class="field"><label for="p-email">Email</label><div class="inp"><input id="p-email" name="email" type="email" autocomplete="email" required value="${esc(EMAIL)}"></div></div>
      <div class="err" role="alert">${esc(msg)}</div><div class="actions"><button class="kf-btn" type="submit">Send me a code</button></div></form>`
    : `<p class="help" style="margin:0 0 14px">${esc(msg)}</p>
      <form data-code><div class="field"><label for="p-code">6-digit code</label><div class="inp"><input id="p-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></div></div>
      <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Sign in</button><button class="t-btn" type="button" data-back>Use another email</button></div></form>`}</section>`);
  $("form[data-email]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); EMAIL = new FormData(e.target).get("email").trim();
    try { const r = await call("POST", "/portal/api/code", { email: EMAIL }); signIn("code", r.message); } catch (x) { $(".err").textContent = x.message; }
  });
  $("form[data-code]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await call("POST", "/portal/api/verify", { email: EMAIL, code: new FormData(e.target).get("code") }); await load(); } catch (x) { $(".err").textContent = x.message; }
  });
  $("[data-back]")?.addEventListener("click", () => signIn("email"));
}

const kv = (rows) => `<table class="kf-kv"><tbody>${rows.map(([l, v, b]) => `<tr${b ? ' class="kf-kv-t"' : ""}><td>${b ? `<b>${l}</b>` : l}</td><td class="num">${b ? `<b>${v}</b>` : v}</td></tr>`).join("")}</tbody></table>`;
const draft = (f) => (f.draft ? `<div class="tile kf-draft" style="margin-bottom:14px"><b>Draft.</b> <span class="help">These figures are not final yet. Your fund manager will tell you when they are.</span></div>` : "");
const prefLine = (p) => (p.class === "A" || p.class === "A+") ? `${money(p.pref_owed)} owed · ${p.schedule === "quarterly" ? (p.next_pref_on ? `paid quarterly, next ${fmtDate(p.next_pref_on)}` : "paid quarterly") : "paid when the fund distributes"}` : "";

// Returns from recorded money only (positionReturns in capital.js). A dash means it can't be stated honestly yet.
const x2 = (v) => (v == null ? "—" : `${v.toFixed(2)}x`);
const ret = (p) => { const r = p.returns; if (!r || !(r.contributed > 0)) return ""; return `<div class="td-figs kf-pret" style="margin-bottom:0">
      <div class="td-fig"><span>Equity multiple${r.closed ? "" : ", paid so far"}</span><b>${x2(r.multiple)}</b><small>${r.paid_out > 0 ? "Paid to you for each $1 put in, so far." : "No payouts yet."}</small></div>
      <div class="td-fig"><span>Cash-on-cash, last 12 months</span><b>${r.coc == null ? "—" : pct(r.coc)}</b><small>${r.coc == null ? "Shown after 12 months invested." : r.coc > 0 ? "Income paid in the last 12 months, as a share of your capital still in." : "No income paid in the last 12 months."}</small></div>
      <div class="td-fig"><span>IRR</span><b>${r.irr == null ? "—" : pct(r.irr)}</b><small>${r.irr_waits || r.irr == null ? "Shown once all your capital is paid back." : "Yearly, from money paid in and out."}</small></div></div>
      <p class="help" style="margin:12px 0">These count only money paid in and out. They don't include what the buildings are worth.</p>`; };
function overview() {
  return DATA.funds.map((f) => `<section class="kf-psec"><p class="kf-eyebrow">${esc(f.entity || f.name)}</p><h2 style="margin:2px 0 12px">${esc(f.name)}</h2>${draft(f)}
    ${f.positions.map((p) => `<div class="td-figs" style="margin-bottom:12px${Math.abs((p.unreturned || 0) - (p.contributed || 0)) < 0.005 ? ";grid-template-columns:repeat(2,minmax(0,1fr))" : ""}">
      <div class="td-fig"><span>${CLASS[p.class]}</span><b>${money(p.contributed)}</b><small>${p.committed ? `contributed of ${money(p.committed)} committed` : "contributed"}${Math.abs((p.unreturned || 0) - (p.contributed || 0)) < 0.005 ? ` · ${pct(p.share)} of the fund's capital` : ""}</small></div>
      ${Math.abs((p.unreturned || 0) - (p.contributed || 0)) < 0.005 ? "" : `<div class="td-fig"><span>Capital in</span><b>${money(p.unreturned)}</b><small>${pct(p.share)} of the fund's capital</small></div>`}
      <div class="td-fig"><span>${p.class === "A" || p.class === "A+" ? "Preferred return owed" : "Paid to you"}</span><b>${money(p.class === "A" || p.class === "A+" ? p.pref_owed : p.distributed)}</b><small>${p.class === "A" || p.class === "A+" ? "Owed to you so far, not yet paid." : "&nbsp;"}</small></div></div>
      ${ret(p)}
      ${p.txns.length ? `<div class="card ut-card"><div class="rp-head"><h2 class="ut-title">Money in and out</h2></div><ul class="kf-ptx">
        ${p.txns.slice().reverse().map((t) => `<li><span class="kf-ptx-l"><span>${esc(fmtDate(t.on_date))}</span><span>${t.kind === "contribution" ? "Money in" : `Paid to you · ${BUCKET[t.bucket] || ""}`}</span></span><span class="num">${money(t.amount)}</span></li>`).join("")}</ul></div>` : ""}`).join("")}
  </section>`).join("") || `<p class="help">No investments on file yet.</p>`;
}
function statements() {
  const all = DATA.funds.flatMap((f) => f.statements.map((s) => ({ ...s, f })));
  if (!all.length) return `<p class="help">No statements yet. The first appears after your first full quarter.</p>`;
  const cur = all.find((s) => `${s.f.id}:${s.quarter}` === Q) || all[0];
  return `<div class="kf-noprint" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px"><div class="inp" style="max-width:280px"><select data-q>${all.map((s) => `<option value="${esc(s.f.id)}:${s.quarter}"${s === cur ? " selected" : ""}>${esc(s.f.name)} · ${s.quarter.replace("-", " ")}</option>`).join("")}</select></div><button class="kf-btn" type="button" data-print>Print or save as PDF</button></div>
    ${cur.f.draft ? '<div class="kf-wm" aria-hidden="true">DRAFT</div>' : ""}
    <article class="kf-report kf-one"><section class="kf-stmt"><p class="kf-eyebrow">${esc(cur.f.entity || cur.f.name)} · ${cur.quarter.replace("-", " ")} · Investor statement</p>
      <div class="kf-stmt-h"><h2>${esc(DATA.investor.name)}</h2>${cur.f.draft ? '<span class="kc due">Draft</span>' : ""}</div>
      <p class="help" style="margin:0 0 10px">${esc(fmtDate(cur.start))} to ${esc(fmtDate(cur.end))}</p>
      ${cur.positions.map((p) => `<h3 style="margin:14px 0 4px">${CLASS[p.class]}</h3>${kv([[`Capital in at the start`, money(p.opening)], ["Contributions this quarter", money(p.contributed)], ["Capital returned this quarter", money(p.capital_back)], ["Capital in at the end", money(p.closing), 1],
        ...((p.class === "A" || p.class === "A+") ? [["Preferred return accrued", money(p.pref_accrued)], ["Preferred return paid, all time", money(p.pref_paid)], ["Preferred return owed", money(p.pref_owed), 1]] : []),
        ["Paid to you this quarter", money(p.paid_quarter)], ["Paid to you since you invested", money(p.paid_total)], ["Share of the fund's capital", pct(p.share)]])}`).join("")}
      <p class="help kf-rnote">Pre-tax and unaudited. Tax documents come from the fund's CPA. This is not an offer to sell or a solicitation to buy any security, and it is not investment advice.</p></section></article>`;
}
function documents() {
  return DATA.documents.length ? `<div class="card ut-card"><div class="rp-wrap"><table class="ut"><thead><tr><th>Document</th><th>Added</th><th class="num"></th></tr></thead><tbody>${DATA.documents.map((d) => `<tr><td><span class="ut-main">${esc(d.title)}</span><span class="ut-sub">${esc(d.file_name)}</span></td><td>${esc(fmtDate(d.uploaded_at))}</td><td class="num">${preview || demo ? `<span class="help">${demo ? "Demo: no file" : "Download in the portal"}</span>` : `<a class="t-btn" href="/portal/api/doc/${esc(d.id)}">Download</a>`}</td></tr>`).join("")}</tbody></table></div></div>` : `<p class="help">No documents shared with you yet.</p>`;
}
function render() {
  const tabs = [["overview", "Overview"], ["statements", "Statements"], ["documents", "Documents"]];
  $("#app").innerHTML = shell(`<header class="head kf-noprint"><h1>${esc(DATA.investor.name)}</h1><p class="sub">As of ${esc(fmtDate(DATA.as_of))}</p></header>
    <nav class="kd-seg kf-segs kf-noprint" aria-label="Sections">${tabs.map(([k, l]) => `<button type="button" data-view="${k}" aria-current="${VIEW === k ? "page" : "false"}"${VIEW === k ? ' aria-pressed="true"' : ""}>${l}</button>`).join("")}</nav>
    ${VIEW === "statements" ? statements() : VIEW === "documents" ? documents() : overview()}
    <p class="help kf-noprint" style="margin-top:22px">Questions? Write to <a class="kf-ink" href="mailto:hello@keepstally.com">hello@keepstally.com</a>.</p>`);
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { VIEW = b.dataset.view; if (!preview) call("GET", `/portal/api/me?view=${VIEW}`).catch(() => {}); render(); }));
  $("[data-q]")?.addEventListener("change", (e) => { Q = e.target.value; render(); });
  $("[data-print]")?.addEventListener("click", () => window.print());
  $("[data-out]")?.addEventListener("click", async () => { await call("POST", "/portal/api/signout", {}).catch(() => {}); DATA = null; signIn(); });
  window.kdGlide?.();
}
// Demo: build the same payload from the SAMPLE data in the browser. Made-up people and amounts only.
async function demoPayload() {
  const { SAMPLE } = await import("./sample.js");
  const { fundAccounts, terms, quarterRange, quarterOf, lastFullQuarter, positionReturns } = await import("./capital.js");
  const f = SAMPLE.funds[0], T = terms(SAMPLE.settings, f.id), id = demo === "1" ? "sample-inv-2" : demo;
  const own = (d) => fundAccounts(f.id, SAMPLE, T, d).rows.filter((r) => r.pos.investor_id === id);
  const cur = own(undefined), first = cur.map((r) => r.first_on).filter(Boolean).sort()[0];
  const qs = []; if (first) { let q = quarterOf(first); while (q <= lastFullQuarter()) { qs.push(q); const y = +q.slice(0, 4), k = +q.slice(-1); q = k === 4 ? `${y + 1}-Q1` : `${y}-Q${k + 1}`; } }
  const map = (r) => ({ id: r.pos.id, class: r.pos.class, committed: r.committed || null, contributed: r.contributed, distributed: r.distributed, unreturned: r.unreturned, pref_accrued: r.pref_accrued, pref_paid: r.pref_paid, pref_owed: r.pref_owed, pref_due: r.pref_due, next_pref_on: r.next_pref_on, schedule: r.pref_schedule, share: r.share, returns: positionReturns(r.txns, undefined, { closed: r.pos.status === "closed" }), txns: r.txns.filter((t) => t.bucket !== "compensation").map((t) => ({ on_date: t.on_date, kind: t.kind, bucket: t.bucket, amount: t.amount })) });
  const statements = qs.reverse().map((q) => { const { start, end } = quarterRange(q); const before = new Date(Date.parse(start) - 864e5).toISOString().slice(0, 10); const a0 = own(before);
    return { quarter: q, start, end, positions: own(end).map((r) => { const r0 = a0.find((x) => x.pos.id === r.pos.id), tq = r.txns.filter((t) => t.on_date >= start), s2 = (k, b) => tq.filter((t) => t.kind === k && (!b || t.bucket === b)).reduce((s, t) => s + t.amount, 0);
      return { class: r.pos.class, opening: r0?.unreturned || 0, contributed: s2("contribution"), capital_back: s2("distribution", "capital"), closing: r.unreturned, pref_accrued: r.pref_accrued, pref_paid: r.pref_paid, pref_owed: r.pref_owed, paid_quarter: s2("distribution"), paid_total: r.distributed, share: r.share }; }) }; });
  return { investor: { name: SAMPLE.investors.find((i) => i.id === id).name }, funds: [{ id: f.id, name: f.name, entity: f.entity, draft: true, positions: cur.map(map), statements }], documents: SAMPLE.documents || [], as_of: new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()) };
}
async function load() {
  if (demo === "signin") return signIn();
  if (demo) { DATA = await demoPayload(); return render(); }
  try { DATA = await call("GET", preview ? `/api/portal-preview/${encodeURIComponent(preview)}` : "/portal/api/me"); render(); }
  catch (e) { if (e.status === 401 && !preview) signIn(); else $("#app").innerHTML = shell(`<p class="err">${esc(e.message)}</p>`); }
}
load();
