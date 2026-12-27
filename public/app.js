// Keeps Tally — the app. Fund > Building > that building's pro forma and actuals.
import { proForma, planVsActual, actualYears, unitMix, normalize, emptyPlan, monthlyPayment, buildingKpis, fundDashboard, last12, planMonth, planProblems,
  EXPENSE_KEYS, EXPENSE_LABELS, ACTUAL_EXPENSES, ACTUAL_LABELS, STATUSES, statusLabel, inFundTotals, OUTSIDE, fundSeries, monthsBetween, addMonths, FUND_DEFAULT_KEYS, DEFAULT_ASSUMPTIONS, loanMonthly, loanActive, LOAN_FREQ } from "./calc.js";
import * as api from "./api.js";
import { account, fundAccounts, waterfall, terms as capTerms, quarterRange, quarterOf, lastFullQuarter, toV2, problemsV2, prefOwedLabel, localDay } from "./capital.js";
import { TEMPLATES } from "./templates.js";
import { fieldError, formatPhone, PHONE_MSG } from "./profile-rules.js";
import { readPlanFile } from "./import-sheet.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fin = (v) => v !== null && v !== undefined && Number.isFinite(+v);
const money = (v, dash = "—") => {
  if (!fin(v)) return dash;
  if (S.private) return "$•••";
  const r = Math.round(+v); const s = "$" + Math.abs(r).toLocaleString("en-US");
  return r < 0 ? "−" + s : s;
};
// Short money for small tiles: $1.61M, $480k.
const moneyShort = (v) => { if (!fin(v)) return "—"; if (S.private) return "$•••"; const a = Math.abs(+v), sg = v < 0 ? "−" : ""; return a >= 1e6 ? `${sg}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `${sg}$${Math.round(a / 1e3)}k` : money(v); };
const money2 = (v) => (S.private && fin(v) ? "$•••" : fin(v) ? (v < 0 ? "−" : "") + "$" + Math.abs(+v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");
const pct = (v, d = 1) => (fin(v) ? (+v < 0 ? "−" : "") + (Math.abs(+v) * 100).toFixed(d).replace(/\.0+$/, "") + "%" : "—");
const mult = (v) => (fin(v) ? (+v).toFixed(2) + "×" : "—");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (ym) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const thisYear = new Date().getFullYear();
// The public demo (keepstally.com/demo/) shows no return or value figure: no IRR, yield, multiple, profit or estimated value.
const PUB = !!globalThis.KF_PUBLIC;
const today = localDay();   // the user's local day: every date field defaults to it (not UTC)
const fmtDate = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return d ? `${MONTHS[m - 1]} ${d}, ${y}` : String(iso); };
const lastMonth = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();

const ICON = {
  home: '<path d="M3 10.5 12 4l9 6.5V20H3z"/><path d="M9.5 20v-6h5v6"/>',
  funds: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 10h18M8 5V3.5M16 5V3.5"/>',
  buildings: '<path d="M4 20V6l7-3v17M11 20V9l9 3v8M2 20h20M7 8v.01M7 11v.01M7 14v.01M15 14v.01M15 17v.01"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  chev: '<path d="m9 6 6 6-6 6"/>', back: '<path d="m15 6-6 6 6 6"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>'
};
const ico = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
let D = null;              // loaded data
let S = { private: (() => { try { return !!localStorage.getItem("keepsfunds.private"); } catch { return false; } })(), heroView: "t12", expYear: thisYear, expShown: null, year: thisYear, view: "both", q: "", draft: null, draftFor: null, editMonth: null, csv: null, loanEdit: null, loanBal: null };

// ---------- data helpers ----------
const fundOf = (id) => D.funds.find((f) => f.id === id);
const bOf = (id) => D.buildings.find((b) => b.id === id);
const actualsOf = (id) => D.actuals.filter((a) => a.building_id === id).sort((a, b) => (a.month < b.month ? -1 : 1));
const loansOf = (bid) => (D.loans || []).filter((l) => l.building_id === bid);
const fundLoansOf = (fid) => (D.loans || []).filter((l) => l.fund_id === fid);
const fundDefaults = (fid) => { try { return JSON.parse((D.settings || {})[`fund_defaults:${fid}`] || "{}"); } catch { return {}; } };
const withActuals = (b) => ({ ...b, actuals: actualsOf(b.id), loans: loansOf(b.id), defaults: fundDefaults(b.fund_id) });
const buildingsOf = (fid) => D.buildings.filter((b) => b.fund_id === fid).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
const monthSpan = (rows, yr) => {
  const ms = rows.filter((r) => r.month.startsWith(String(yr))).map((r) => r.month).sort();
  if (!ms.length) return "";
  return ms.length === 12 ? "Full year" : `${MONTHS[+ms[0].slice(5) - 1]}–${MONTHS[+ms[ms.length - 1].slice(5) - 1]}`;
};
// ---------- shell: the Keeps House sidebar, phone tabs, search and privacy, same markup and classes ----------
const NI = {
  dash: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z"/>',
  funds: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
  bldg: '<path d="M4 20V6l7-3v17M11 20h9V10l-9-3M7 9h1M7 13h1M7 17h1M15 13h1M15 17h1"/>',
  import: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4 20h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  source: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  signout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
  accounts: '<rect x="3.5" y="4" width="7" height="7" rx="1.5"/><rect x="13.5" y="4" width="7" height="7" rx="1.5"/><rect x="3.5" y="14" width="7" height="7" rx="1.5"/><path d="M17 14v7M13.5 17.5h7"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  key: '<circle cx="8" cy="15" r="3.5"/><path d="M10.5 12.5 19 4M15.5 7.5l2.5 2.5M13.5 9.5l2 2"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 6M17.5 19a5 5 0 0 0-2-4"/>'
};
const nsvg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${NI[k]}</svg>`;
const HOUSE = '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 2 2 10.5V22h20V10.5z"/></svg>';
// Wordmark: "keeps" in Bricolage 800, "tally" in Bricolage 500, then the house like a full stop.
// "tally" drops only when the bar runs out of room (wordmark.js); the house then follows "keeps".
const MARK = `<span class="kh-mark" aria-hidden="true">keeps<span class="kt-word">tally</span>${HOUSE}</span>`;
const EYE = '<svg class="eye-on" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const NAV = { home: ["#/", "Home", "dash"], funds: ["#/funds", "Funds", "funds"], buildings: ["#/buildings", "Buildings", "bldg"], import: ["#/import", "Import actuals", "import"], settings: ["#/settings", "Settings", "gear"], more: ["#/more", "More", "more"] };
const GROUPS = [[null, ["home", "funds", "buildings"]]];

// Sidebar and tab counts (Keeps Design): only what needs action now. Funds: loans past maturity, red because overdue.
function navCount(k) { const W = window.kdWords; if (!W || k !== "funds") return ""; const n = (D.loans || []).filter((l) => l.status !== "paid_off" && l.maturity && l.maturity < today).length;
  const b = W.count(n, n > 0, `${n} loan${n === 1 ? "" : "s"} past maturity`); return b ? b.outerHTML : ""; }
function sidebar(cur) {
  const link = (k) => { const [href, label, icon] = NAV[k]; const on = cur === k;
    return `<a class="side-link${on ? " on" : ""}" href="${href}"${on ? ' aria-current="page"' : ""} data-k="${icon}">${nsvg(icon)}<span>${label}</span>${navCount(k)}</a>`; };
  return `<nav class="side" aria-label="Keeps Tally"><a class="side-brand" href="#/" aria-label="Keeps Tally, home">${MARK}</a>
    <button type="button" class="side-search" data-search>${nsvg("search")}<span>Search</span><kbd>/</kbd></button>
    <div class="side-links">${GROUPS.map(([label, ks]) => `${label ? `<p class="side-sec">${label}</p>` : ""}${ks.map(link).join("")}`).join("")}</div>
    <div class="side-foot"><button type="button" class="side-link side-eye" data-kh-eye aria-pressed="${S.private}">${EYE}<span>Privacy</span></button>${link("settings")}${signedInByCode() ? `<button type="button" class="side-link" data-signout>${nsvg("signout")}<span>Sign out</span></button>` : ""}</div></nav>`;
}
function tabbar(cur) {
  const tab = (k, label) => { const [href, , icon] = NAV[k]; const on = cur === k || (k === "more" && cur === "settings");
    return `<a class="tab${on ? " on" : ""}" href="${href}"${on ? ' aria-current="page"' : ""} data-k="${icon}">${nsvg(icon)}<span>${label || NAV[k][1]}</span>${navCount(k)}</a>`; };
  return `<nav class="tabs" aria-label="Keeps Tally">${tab("home")}${tab("funds")}${tab("buildings")}${tab("more")}</nav>`;
}
// bodyCls: the Keeps House page classes (home-page for Home, bl-page for buildings), plus kh2 and has-nav everywhere.
function frame(cur, body, { bodyCls = "", home = false, wide = false } = {}) {
  document.body.className = `kh2 has-nav kf-page ${bodyCls}${wide ? " kf-wide" : ""}${viewOnly() ? " kt-viewer" : ""}`.trim();
  document.documentElement.classList.toggle("kh-private", !!S.private);
  const demo = (api.DEMO ? `<div class="demo-bar">Demo with made-up SAMPLE data. Changes stay on this screen and aren't saved.</div>` : "")
    + (viewOnly() ? `<div class="tile kf-notice kt-viewnote"><b>View only.</b> You're a Viewer in this account. Ask an Owner to make changes.</div>` : "");
  $("#app").innerHTML = `${sidebar(cur)}<main class="wrap${home ? " home" : ""}"><div class="kf-phonebar"><a href="#/" aria-label="Keeps Tally, home">${MARK}</a><button type="button" class="icon-btn" data-search aria-label="Search">${nsvg("search")}</button></div>${demo}${body}</main>${tabbar(cur)}`;
  wireShell();
}
const head = (title, sub, back, acts) => `<header class="head${acts ? " kf-head-wrap" : ""}">${back || acts ? `<div class="kf-head">${back ? `<a class="bl-back" href="${back[0]}"><svg viewBox="0 0 13 22" aria-hidden="true"><path d="M11 2 2 11l9 9"/></svg><span>${esc(back[1])}</span></a>` : "<span></span>"}${acts ? `<div class="kf-acts">${acts}</div>` : ""}</div>` : ""}${title ? `<h1 data-large-title>${esc(title)}</h1>` : ""}${sub ? `<p class="sub">${sub}</p>` : ""}</header>`;
function toast(msg) { const t = document.createElement("div"); t.className = "kf-toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }

// Search: the Keeps House dialog, over funds and buildings.
function openSearch() {
  let dlg = $("dialog.srch");
  if (!dlg) {
    dlg = document.createElement("dialog"); dlg.className = "srch";
    dlg.innerHTML = `<form method="dialog" class="srch-box"><label class="sr" for="srch-q">Search</label>${nsvg("search")}<input id="srch-q" type="text" placeholder="Building or fund" autocomplete="off" enterkeyhint="go"><button type="submit" class="srch-x" aria-label="Close">Close</button></form><ul class="srch-res" id="srch-res"></ul>`;
    document.body.append(dlg);
    const q = $("#srch-q", dlg), res = $("#srch-res", dlg);
    const run = () => {
      const t = q.value.trim().toLowerCase(); res.textContent = "";
      const items = [...D.funds.map((f) => ["Fund", f.name, `${buildingsOf(f.id).length} buildings`, `#/fund/${f.id}`]),
        ...D.buildings.map((b) => ["Building", b.name, `${b.address ? `${esc(b.address)} · ` : ""}${statusLabel(b.status)}${fundOf(b.fund_id) ? ` · ${fundOf(b.fund_id).name}` : ""}`, `#/b/${b.id}`])].filter((x) => !t || x[1].toLowerCase().includes(t) || x[2].toLowerCase().includes(t));
      if (!items.length) { const li = document.createElement("li"); li.className = "srch-none"; li.textContent = "Nothing matches."; res.append(li); return; }
      for (const [k, title, sub, href] of items.slice(0, 12)) {
        const li = document.createElement("li"), a = document.createElement("a"); a.href = href; a.className = "srch-item";
        a.innerHTML = `<span class="srch-k"></span><span class="srch-t"></span><span class="srch-s"></span>`;
        a.children[0].textContent = k; a.children[1].textContent = title; a.children[2].textContent = sub;
        a.addEventListener("click", () => dlg.close()); li.append(a); res.append(li);
      }
    };
    q.addEventListener("input", run);
    dlg.addEventListener("submit", () => { const first = $(".srch-item", dlg); if (first && q.value.trim()) location.hash = first.getAttribute("href"); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg._run = run;
  }
  $("#srch-q", dlg).value = ""; dlg._run(); dlg.showModal(); $("#srch-q", dlg).focus();
}
// Sign-out is for email-code sessions; the owner's Cloudflare Access session signs out through Access.
const signedInByCode = () => D?.session?.via === "code";
const viewOnly = () => (D?.session?.role || "owner") === "viewer";
async function signOut() {
  if (api.DEMO) return toast("Demo: you'd be signed out");
  await fetch("/auth/api/signout", { method: "POST", credentials: "same-origin" }).catch(() => {});
  location.replace("/signin.html");
}
function wireShell() {
  document.querySelectorAll("[data-search]").forEach((b) => b.addEventListener("click", openSearch));
  document.querySelectorAll("[data-signout]").forEach((b) => b.addEventListener("click", signOut));
  document.querySelectorAll("[data-kh-eye]").forEach((b) => b.addEventListener("click", () => {
    S.private = !S.private; try { localStorage.setItem("keepsfunds.private", S.private ? "1" : ""); } catch {}
    toast(S.private ? "Privacy on: money is hidden on this device" : "Privacy off"); render(true);
  }));
}
addEventListener("keydown", (e) => {
  if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") && !$("dialog.srch[open]")) { e.preventDefault(); openSearch(); }
});

// Sortable Keeps House tables: tap a heading to sort, again to reverse; remembered per table on this device.
function sortable(root = document) {
  // Phone: each row becomes a card and each value shows its column name on the left (data-label), as in Keeps House.
  root.querySelectorAll("table.ut").forEach((t) => {
    const hs = [...t.querySelectorAll("tr:first-child > th")].map((h) => h.textContent.trim());
    t.querySelectorAll("tr").forEach((r) => { if (r.querySelector("th")) return; [...r.children].forEach((c, i) => { if (c.dataset.label === undefined) c.dataset.label = r.classList.contains("kf-total") && i === 0 ? "" : hs[i] || ""; }); });
  });
  root.querySelectorAll("table.ut[data-sort]").forEach((t) => {
    const key = `keepsfunds.sort.${t.dataset.sort}`; let pref = {}; try { pref = JSON.parse(localStorage.getItem(key) || "{}"); } catch {}
    const head = t.querySelector("tr"); const body = t.tBodies[0] || t;
    // data-v holds the sort value: a number, a date (YYYY-MM-DD) or text. Empty sorts last either way.
    const val = (td) => { if (!td) return null; const raw = td.dataset.v !== undefined ? td.dataset.v : (td.textContent || "").trim(); if (raw === "" || raw === "–" || raw === "—") return null; const n = Number(raw); return Number.isFinite(n) ? n : String(raw).toLowerCase(); };
    const cmp = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true }));
    const sortBy = (i, dir) => {
      const rows = [...body.querySelectorAll("tr.kf-row")];
      rows.sort((x, y) => { const a = val(x.children[i]), b = val(y.children[i]); if (a === null || b === null) return (a === null) - (b === null); return cmp(a, b) * dir; }).forEach((r) => body.insertBefore(r, body.querySelector("tr.kf-total")));
      [...head.children].forEach((th, j) => th.setAttribute("aria-sort", j === i ? (dir > 0 ? "ascending" : "descending") : "none"));
    };
    [...head.children].forEach((th, i) => {
      if (!th.textContent.trim() || th.querySelector(".ut-sort")) return;
      const label = th.innerHTML; th.textContent = "";
      const b = document.createElement("button"); b.type = "button"; b.className = "ut-sort"; b.innerHTML = label;
      b.addEventListener("click", () => { const dir = pref.col === i ? -pref.dir : 1; pref = { col: i, dir }; try { localStorage.setItem(key, JSON.stringify(pref)); } catch {} sortBy(i, dir); });
      th.append(b); th.setAttribute("aria-sort", "none");
    });
    if (pref.col != null) sortBy(pref.col, pref.dir || 1);
    t.querySelectorAll("tr.kf-row[data-href]").forEach((r) => r.addEventListener("click", (e) => { if (!e.target.closest("a,button")) location.hash = r.dataset.href; }));
  });
}
// A Keeps House table card: title, a note at the right, then the table. Rows open what they name.
// opts (Keeps Design list head): { list, noun: "unit|units", views } adds the facts line, row height and, with views, the Table / Cards switch.
const utCard = (title, note, inner, o) => `<div class="card ut-card"${o ? ` data-kd-list="${o.list}" data-kd-noun="${o.noun}"${o.views ? " data-kd-views" : ""}` : ""}><div class="rp-head"><h2 class="ut-title">${title}</h2>${note ? `<span class="rp-sum">${note}</span>` : ""}</div><div class="rp-wrap">${inner}</div></div>`;
// Keeps House stat tiles: label, a tinted icon square, the figure and a grey line.
const KSI = {
  noi: '<path d="M3.5 14.5 8 10l3 3 5.5-6.5"/><path d="M12.5 6.5h4v4"/>',
  yield: '<circle cx="6.5" cy="6.5" r="2"/><circle cx="13.5" cy="13.5" r="2"/><path d="M15 5 5 15"/>',
  value: '<path d="M3.5 9 10 3.8 16.5 9"/><path d="M5.5 7.6V16h9V7.6"/><path d="M8.5 16v-4h3v4"/>',
  cost: '<rect x="3" y="5.5" width="14" height="10" rx="2"/><circle cx="10" cy="10.5" r="2.2"/>',
  need: '<path d="M12.6 3.6a3.6 3.6 0 0 0-4.4 4.6L3.6 12.8a1.6 1.6 0 0 0 2.3 2.3l4.6-4.6a3.6 3.6 0 0 0 4.6-4.4l-2.2 2.2-2-.4-.4-2z"/>'
};
// reason (Keeps Design): { text, tone: "due" | "bad", href } — one chip on the figure's baseline that opens the list.
const ksTile = ({ label, value, sub, icon, tone = "mute", valCls = "", chip = "", reason = null }) => `<div class="ks-tile"><div class="ks-top"><span class="ks-label">${label}${chip}</span>${icon ? `<span class="ks-i ${tone}" aria-hidden="true"><svg viewBox="0 0 20 20">${KSI[icon]}</svg></span>` : ""}</div>${reason ? `<div class="ks-row">` : ""}<span class="ks-val${valCls ? " " + valCls : ""}">${value}</span>${reason ? `${reason.href ? `<a class="ks-reason ${reason.tone === "bad" ? "bad" : "due"}" href="${reason.href}">` : `<span class="ks-reason ${reason.tone === "bad" ? "bad" : "due"}">`}${esc(reason.text)}${reason.href ? "</a>" : "</span>"}</div>` : ""}<span class="ks-sub">${sub || ""}</span></div>`;
const EST = '<span class="chip-est">Estimate</span>';
const kc = (text, cls = "mute") => `<span class="kc ${cls}">${esc(text)}</span>`;
// Loan status plus one fact: Matured · Dec 1 (bad), Matures · in 90 days (from 180 days out), Paid off, Current.
const loanChip = (l) => { const W = window.kdWords; if (l.status === "paid_off") return kc("Paid off", "mute");
  if (l.maturity && l.maturity < today) return kc(W ? W.status("Matured", W.date(l.maturity)) : "Past maturity", "bad");
  const d = l.maturity ? Math.round((new Date(l.maturity + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5) : null;
  if (d !== null && d <= 180) return kc(W ? W.status("Matures", W.ahead(d)) : "Matures soon", "due");
  return kc("Current", "ok"); };
// Data age (Keeps Design): the oldest of the Keeps House and repairs syncs; "Sync failed · Last good Dec 3" if one failed.
const dataAge = () => { const W = window.kdWords; if (!W || api.DEMO) return ""; const xs = [D.last_sync, D.repairs_last].filter(Boolean); if (!xs.length) return "";
  const bad = xs.find((x) => !x.ok), at = xs.map((x) => x.ran_at).sort()[0]; const e = W.age({ kind: "synced", at, failed: !!bad, href: "#/settings/keeps-house" }); return e ? ` · ${e.outerHTML}` : ""; };
const NONE = '<span class="kd-none"><span aria-hidden="true">–</span><span class="sr">none</span></span>';
const statusChip = (s) => kc(statusLabel(s), "mute");
// A plan with no units and no price is an empty draft, shown as "No pro forma".
const hasPlan = (pf) => !!pf && (pf.mix.totals.units > 0 || +pf.plan.purchase.price > 0);
const gap = (v, goodUp = true) => (fin(v) ? `<span class="${(v >= 0) === goodUp ? "pos" : "neg"}">${v >= 0 ? "+" : ""}${money(v)}</span>` : `<span class="mute">—</span>`);
// Vs-plan tone, Keeps House colours: ahead or on plan green, a little behind amber, more than 10% behind red.
const vsTone = (r) => (!fin(r) ? "none" : r >= 0 ? "paid" : r < -0.1 ? "late" : "due");
const vsKc = (r) => ({ paid: "ok", due: "due", late: "bad", none: "mute" }[vsTone(r)]);
const vsText = (r) => (fin(r) ? `${r >= 0 ? "+" : ""}${pct(r)} vs plan` : "No actuals yet");

// ---------- NOI chart: actual as green bars, plan as a dashed line ----------
// points: [{ label, sub?, plan, actual, note? }]. Drawn at the container's real width.
function noiChart(points, W = 520, { small = false } = {}) {
  const H = small ? 150 : W < 500 ? 190 : 220, L = 46, R = 6, T = 10, B = 24;
  const vals = points.flatMap((m) => [m.plan, m.actual]).filter(fin);
  if (!vals.length) return `<p class="td-note">The chart fills in as months are entered.</p>`;
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const step = (() => { const r = (hi - lo) / 4 || 1, p = Math.pow(10, Math.floor(Math.log10(r))); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= r); })();
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step || step;
  const n = points.length, slot = (W - L - R) / n;
  const x = (i) => L + slot * (i + 0.5), bw = Math.max(5, Math.min(16, slot * 0.46));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const ticks = []; for (let v = lo; v <= hi + 1e-6; v += step) ticks.push(v);
  const short = (v) => (S.private ? "" : Math.abs(v) >= 1000 ? `${v < 0 ? "−" : ""}$${(Math.abs(v) / 1000).toFixed(Math.abs(v) % 1000 ? 1 : 0)}k` : money(v));
  const pts = points.map((m, i) => (fin(m.plan) ? [x(i), y(m.plan)] : null));
  let path = "", pen = false; pts.forEach((p) => { if (!p) { pen = false; return; } path += `${pen ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`; pen = true; });
  const bars = points.map((m, i) => { if (!fin(m.actual)) return ""; const y0 = y(0), y1 = y(m.actual), top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0)), r = Math.min(3, bw / 2);
    return m.actual >= 0 ? `<path d="M${x(i) - bw / 2},${y0}V${top + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${y0}Z" fill="var(--c-in)"/>`
      : `<path d="M${x(i) - bw / 2},${y0}V${top + h - r}q0,${r} ${r},${r}h${bw - 2 * r}q${r},0 ${r},-${r}V${y0}Z" fill="var(--c-bad)"/>`; }).join("");
  const every = W / n < 34 ? 2 : 1;
  return `<div class="kf-chart"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="NOI, plan as a dashed line and actual as bars" style="display:block;overflow:visible">
    ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink-2)">${short(v)}</text>`).join("")}
    ${bars}<path d="${path}" fill="none" stroke="var(--ink-2)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>
    ${pts.map((p) => (p ? `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="var(--tile)" stroke="var(--ink-2)" stroke-width="1.8"/>` : "")).join("")}
    ${points.map((m, i) => (i % every ? "" : `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--ink-2)">${esc(m.label)}</text>`)).join("")}
    <line class="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--ink-3)" stroke-width="1" visibility="hidden"/>
    ${points.map((m, i) => `<rect x="${x(i) - slot / 2}" y="${T}" width="${slot}" height="${H - T - B}" fill="transparent" data-tip="${i}"/>`).join("")}
  </svg><div class="kf-tip" hidden></div></div>
  <div class="kf-legend"><span><i style="width:9px;height:9px;border-radius:2px;background:var(--c-in)"></i>Actual</span><span><i style="width:16px;border-top:2px dashed var(--ink-2)"></i>Plan</span></div>`;
}
function drawChart(host, points, opts) {
  const draw = () => {
    const w = Math.floor(host.clientWidth); if (!w || w === host._w) return; host._w = w; host.innerHTML = noiChart(points, w, opts);
    const svg = $("svg", host); if (!svg) return; const tip = $(".kf-tip", host), xh = $(".xh", svg);
    svg.querySelectorAll("[data-tip]").forEach((el) => {
      const show = () => { const m = points[+el.dataset.tip], r = el.getBBox(), cx = r.x + r.width / 2;
        xh.setAttribute("x1", cx); xh.setAttribute("x2", cx); xh.setAttribute("visibility", "visible");
        tip.innerHTML = `<b>${esc(m.sub || m.label)}</b><div>Actual <span class="num">${money(m.actual)}</span></div><div>Plan <span class="num">${money(m.plan)}</span></div>${m.note ? `<div class="mute">${esc(m.note)}</div>` : ""}`;
        tip.hidden = false; let left = cx + 12; if (left + 180 > host.clientWidth) left = cx - 192; tip.style.left = Math.max(0, left) + "px"; tip.style.top = "4px"; };
      el.addEventListener("pointerenter", show); el.addEventListener("pointerdown", show);
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; xh.setAttribute("visibility", "hidden"); });
  };
  draw(); new ResizeObserver(draw).observe(host);
}
// ---------- growth charts (fund page) ----------
// Line chart over months. Series: { key, label, kind: "actual" | "plan" | "est", only: "past" | "future" }.
// Solid green = recorded, dashed = planned, dotted = estimate. A "Today" rule splits past from future.
function lineChart(host, pts, series, fmt, nowYm) {
  const draw = () => {
    const w = Math.floor(host.clientWidth); if (!w || w === host._w) return; host._w = w;
    const H = 190, L = 52, R = 10, T = 10, B = 26, iw = w - L - R, ih = H - T - B, N = pts.length;
    const val = (p, s) => { const v = p[s.key]; if (v === null || v === undefined || !Number.isFinite(v)) return null; if (s.only === "past" && !p.past) return null; if (s.only === "future" && p.past) return null; return v; };
    const all = pts.flatMap((p) => series.map((s) => val(p, s))).filter((v) => v !== null);
    let lo = Math.min(0, ...all), hi = Math.max(0, ...all); if (hi === lo) hi = lo + 1; hi += (hi - lo) * 0.08;
    const x = (i) => L + (N <= 1 ? iw / 2 : (i * iw) / (N - 1)), y = (v) => T + ih - ((v - lo) / (hi - lo)) * ih;
    const ticks = 4, yt = Array.from({ length: ticks + 1 }, (_, i) => lo + ((hi - lo) * i) / ticks);
    const step = Math.max(1, Math.ceil(N / Math.max(2, Math.floor(iw / 70))));
    const xl = pts.map((p, i) => (i % step === 0 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="ax">${MONTHS[+p.ym.slice(5) - 1]} ${p.ym.slice(2, 4)}</text>` : "")).join("");
    const path = (s) => { let d = "", open = false; pts.forEach((p, i) => { const v = val(p, s); if (v === null) { open = false; return; } d += `${open ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; open = true; }); return d; };
    const ti = pts.findIndex((p) => p.ym === nowYm);
    host.innerHTML = `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img" aria-label="${esc(series.map((s) => s.label).join(", "))}">
      ${yt.map((v) => `<line x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="ax">${fmt(v, true)}</text>`).join("")}
      ${ti >= 0 ? `<line x1="${x(ti)}" x2="${x(ti)}" y1="${T}" y2="${T + ih}" class="today"/><text x="${x(ti) + 4}" y="${T + 10}" class="ax">Today</text>` : ""}
      ${series.map((s) => `<path d="${path(s)}" class="ln ln-${s.kind}"/>`).join("")}
      <line class="xh" y1="${T}" y2="${T + ih}" visibility="hidden"/>${xl}
      <rect x="${L}" y="${T}" width="${iw}" height="${ih}" fill="transparent" class="hit"/></svg><div class="kf-tip" hidden></div>`;
    const svg = $("svg", host), tip = $(".kf-tip", host), xh = $(".xh", svg), hit = $(".hit", svg);
    const show = (e) => { const r = svg.getBoundingClientRect(), px = e.clientX - r.left, i = Math.max(0, Math.min(N - 1, Math.round(((px - L) / iw) * (N - 1)))), p = pts[i];
      xh.setAttribute("x1", x(i)); xh.setAttribute("x2", x(i)); xh.setAttribute("visibility", "visible");
      const rows = series.map((s) => [s, val(p, s)]).filter(([, v]) => v !== null);
      tip.innerHTML = `<b>${monthName(p.ym)}</b>${rows.map(([s, v]) => `<div><i class="sw sw-${s.kind}"></i>${esc(s.label)} <span class="num">${fmt(v)}</span></div>`).join("") || '<div class="mute">Nothing recorded</div>'}`;
      tip.hidden = false; let left = x(i) + 12; if (left + 200 > w) left = x(i) - 212; tip.style.left = Math.max(0, left) + "px"; tip.style.top = "4px"; };
    hit.addEventListener("pointermove", show); hit.addEventListener("pointerdown", show);
    svg.addEventListener("pointerleave", () => { tip.hidden = true; xh.setAttribute("visibility", "hidden"); });
  };
  host._w = 0; draw(); if (!host._ro) { host._ro = new ResizeObserver(draw); host._ro.observe(host); }
}
const GROWTH_RANGES = [["1", "1Y"], ["3", "3Y"], ["5", "5Y"], ["10", "10Y"]];
const growthRange = () => { try { return localStorage.getItem("keepsfunds.growthRange") || "3"; } catch { return "3"; } };
function growthSec() {
  const r = growthRange();
  const card = (id, title) => `<div class="td-card kf-gcard"><div class="kf-g-top"><span class="td-k">${title}</span></div><div class="kf-g-big" data-gbig="${id}"></div><div class="kf-chart" data-gchart="${id}"></div><div class="kf-legend" data-gleg="${id}"></div></div>`;
  return `<section class="td-sec kf-growth"><div class="kf-g-head"><h2>Growth</h2><div class="kd-seg kd-sm" role="group" aria-label="Range">${GROWTH_RANGES.map(([v, l]) => `<button type="button" data-grange="${v}" aria-pressed="${r === v}">${l}</button>`).join("")}</div></div>
    <div class="kf-gcharts">${card("aum", "Assets under management")}${card("rev", "Revenue, monthly")}${PUB ? "" : card("ret", "Return: yield on cost")}</div>
    <p class="help kf-g-note">Solid lines are recorded. Dashed lines are the plan. Dotted is an estimate. Half the range is behind today, half ahead.</p></section>`;
}
function wireGrowth(all) {
  document.querySelectorAll("[data-grange]").forEach((x) => x.addEventListener("click", () => { try { localStorage.setItem("keepsfunds.growthRange", x.dataset.grange); } catch {} render(true); }));
  const yrs = +growthRange(), half = Math.round((yrs * 12) / 2);
  const pts = fundSeries(all, monthsBetween(addMonths(lastMonth, -half), addMonths(lastMonth, half)), lastMonth);
  const at = (k) => { const p = pts.find((q) => q.ym === lastMonth); return p ? p[k] : null; };
  const lastOf = (k) => { for (let i = pts.length - 1; i >= 0; i--) if (pts[i][k] !== null && pts[i].past) return pts[i][k]; return null; };
  const endOf = (k) => { for (let i = pts.length - 1; i >= 0; i--) if (pts[i][k] !== null) return pts[i]; return null; };
  const pctF = (v, axis) => pct(v, axis ? 0 : 1), moneyF = (v, axis) => (axis ? moneyShort(v) : money(v));
  const legend = (series) => series.map((s) => `<span><i class="sw sw-${s.kind}"></i>${esc(s.label)}</span>`).join("");
  const charts = {
    aum: { series: [{ key: "cost", label: "Cost basis", kind: "actual", only: "past" }, { key: "cost", label: "Cost basis, planned", kind: "plan", only: "future" }, ...(PUB ? [] : [{ key: "value", label: "Estimated value", kind: "est" }])], fmt: moneyF,
      big: () => { const e = endOf("value"); return `<b>${money(at("cost"))}</b><span>cost basis today${e && !PUB ? ` · estimate ${moneyShort(e.value)} by ${monthName(e.ym)}` : ""}</span>`; } },
    rev: { series: [{ key: "rev_actual", label: "Collected", kind: "actual", only: "past" }, { key: "rev_plan", label: "Planned", kind: "plan" }], fmt: moneyF,
      big: () => { const v = lastOf("rev_actual"); return `<b>${money(v)}</b><span>${v !== null ? "last month recorded" : "nothing recorded yet"} · planned ${money(at("rev_plan"))} this month</span>`; } },
    ret: { series: [{ key: "yoc_plan", label: "Planned", kind: "plan" }], fmt: pctF,
      big: () => { const e = endOf("yoc_plan"); return `<b>${pct(at("yoc_plan"))}</b><span>planned now${e ? ` · ${pct(e.yoc_plan)} by ${monthName(e.ym)}` : ""}</span>`; } }
  };
  for (const [id, c] of Object.entries(charts)) {
    const host = $(`[data-gchart="${id}"]`); if (!host) continue;
    $(`[data-gbig="${id}"]`).innerHTML = c.big(); $(`[data-gleg="${id}"]`).innerHTML = legend(c.series.filter((s, i, a) => a.findIndex((t) => t.label === s.label) === i));
    lineChart(host, pts, c.series, c.fmt, lastMonth);
  }
}
const tableView = (points) => `<details class="kf-tv"><summary>Show as table</summary><div class="tscroll"><table class="t"><thead><tr><th>Month</th><th>Plan</th><th>Actual</th><th>Counted</th></tr></thead><tbody>${points.map((m) => `<tr><td class="l">${esc(m.sub || m.label)}</td><td>${money(m.plan)}</td><td>${money(m.actual)}</td><td>${esc(m.note || "")}</td></tr>`).join("")}</tbody></table></div></details>`;

// ---------- Home: the fund dashboard, in Keeps House's Today layout ----------
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const tdRow = (href, n, tone, title, sub) => `<a class="td-row" href="${href}"><span class="td-n${tone ? " " + tone : ""}">${n}</span><span class="td-tx"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</span><span class="td-ar">${ARROW}</span></a>`;

const FUND_TABS = [["summary", "Summary"], ["buildings", "Buildings"], ["loans", "Loans"], ["investors", "Investors"], ["waterfall", "Waterfall"], ["assumptions", "Assumptions"]];
// An empty fund (no buildings yet): one calm card, not charts of zeros.
function emptyFund(fund) {
  const inv = (D.positions || []).filter((p) => p.fund_id === fund.id).length;
  return `<section class="tile kf-empty-fund"><h2>No buildings yet.</h2><p class="sub">Add the fund's first building and its plan. Each building's plan sits next to what it really does, and the charts fill in as months are recorded.</p>
    <div class="actions"><a class="kf-btn" href="#/new?fund=${esc(fund.id)}">Add a building</a><a class="t-btn kf-natural" href="#/fund/${esc(fund.id)}/investors${inv ? "" : "?add=1"}">${inv ? `Investors (${inv})` : "Add an investor"}</a><a class="t-btn kf-natural" href="#/fund/${esc(fund.id)}/waterfall">Set the fund's terms</a></div></section>`;
}
function fundPage(fund, isHome, tab = "summary") {
  if (!FUND_TABS.some(([k]) => k === tab)) tab = "summary";
  const all = buildingsOf(fund.id).map(withActuals);
  const research = all.filter((b) => !inFundTotals(b));
  const F = fundDashboard(all, lastMonth);
  const span = `${monthName(last12(lastMonth)[0])} – ${monthName(lastMonth)}`;
  const anyAct = F.kpis.some((k) => k.t12.matched);
  const vs = anyAct && F.noi_plan_matched ? (F.noi_actual - F.noi_plan_matched) / Math.abs(F.noi_plan_matched) : null;
  const byBought = F.kpis.slice().sort((a, b) => ((a.b.acquired_on || "9999") < (b.b.acquired_on || "9999") ? -1 : 1));

  // Hero: NOI over the last 12 months with the vs-plan chip, the one filled button, the watch list as its rows.
  const who = F.watch.slice().sort((a, b) => a.behind - b.behind);
  const lead = `<section class="td-card td-lead" aria-label="NOI">
    <div class="td-lead-top"><span class="td-k">NOI, last 12 months</span><span class="td-chip ${vsTone(vs)}">${vsText(vs)}</span></div>
    <div class="td-amt"><b>${anyAct ? money(F.noi_actual) : money(F.noi_plan)}</b><span>${anyAct ? `of ${money(F.noi_plan_matched)} planned for the same months` : "planned · no complete months yet"}</span></div>
    ${viewOnly() ? "" : `<a class="td-btn" href="#/import">Add this month's actuals</a>`}
    ${who.length ? `<div class="td-who">${who.slice(0, 3).map((k) => `<a class="td-who-r" href="#/b/${esc(k.b.id)}"><span class="td-tx"><b>${esc(k.b.name)}</b><span>${pct(-k.behind, 0)} behind plan over ${k.t12.matched} month${k.t12.matched === 1 ? "" : "s"}</span></span><b class="td-who-amt">${money(k.t12.matched_actual - k.t12.matched_plan)}</b></a>`).join("")}${who.length > 3 ? `<a class="td-who-more" href="#/buildings">See all ${who.length}</a>` : ""}</div>`
      : `<p class="td-empty ok">No building is more than 10% behind plan on NOI.</p>`}
  </section>`;

  const needs = [];
  for (const k of byBought) {
    const b = k.b;
    if (!b.plan) needs.push(tdRow(`#/b/${b.id}/assumptions`, "!", "amber", `${esc(b.name)} has no pro forma`, "Enter its assumptions or choose its sheet"));
    else if (b.acquired_on && b.acquired_on.slice(0, 7) <= lastMonth && !actualsOf(b.id).some((a) => a.month === lastMonth)) needs.push(tdRow(`#/b/${b.id}/expenses`, MONTHS[+lastMonth.slice(5) - 1], "amber", `${esc(b.name)}: ${monthName(lastMonth)} actuals missing`, "Add the month or import a CSV"));
  }

  const counted = F.building_months, possible = F.plan_building_months;
  const done = Math.max(0, Math.min(F.noi_actual, F.noi_plan_matched)), rest = Math.max(0, F.noi_plan_matched - Math.max(0, F.noi_actual));
  const pva = `<div class="td-card"><div class="td-lead-top"><span class="td-k">NOI, actual against plan</span><span class="td-k">${counted} of ${possible} building-months</span></div>
    <div class="td-amt sm"><b>${anyAct ? money(F.noi_actual) : "—"}</b><span>of ${money(anyAct ? F.noi_plan_matched : F.noi_plan)}</span></div>
    ${anyAct && F.noi_plan_matched > 0 ? `<div class="td-bar" role="img" aria-label="${pct(F.noi_actual / F.noi_plan_matched, 0)} of plan"><i class="paid" style="flex-grow:${done}"></i>${F.noi_actual < F.noi_plan_matched ? `<i class="late" style="flex-grow:${rest}"></i>` : ""}</div>
      <div class="td-legend"><span class="paid"><i></i>Actual</span>${F.noi_actual < F.noi_plan_matched ? `<span class="late"><i></i>Behind plan</span>` : ""}</div>` : ""}</div>`;

  const points = F.months.map((m) => ({ label: MONTHS[+m.ym.slice(5) - 1], sub: monthName(m.ym), plan: m.plan, actual: m.actual, note: `${m.actual_buildings} of ${m.buildings} buildings counted` }));
  const chart = `<div class="td-card"><div data-chart></div>${tableView(points)}</div>`;

  const figs = `<div class="td-figs${PUB ? " kf-figs-one" : ""}">
    ${PUB ? "" : `<a class="td-fig" href="#/buildings"><span>Yield on cost</span><b>${pct(F.yoc_actual)}</b><small>Target ${pct(F.yoc_target)}</small></a>`}
    <a class="td-fig" href="#/buildings"><span>Cost basis</span><b title="${money(F.cost_basis)}">${moneyShort(F.cost_basis)}</b><small>Contributed value plus renovation</small></a>
    ${PUB ? "" : `<a class="td-fig" href="#/buildings"><span>Estimated value ${EST}</span><b title="${money(F.est_value)}">${moneyShort(F.est_value)}</b><small>At 8% cap · ${fin(F.value_created) ? `${F.value_created >= 0 ? "+" : ""}${moneyShort(F.value_created)} over cost` : "—"}</small></a>`}</div>`;

  const rows = byBought.map((k) => `<tr class="ut-row kf-row" data-href="#/b/${esc(k.b.id)}">
      <td data-v=""><a class="ut-main ut-link" href="#/b/${esc(k.b.id)}">${esc(k.b.name)}</a><span class="ut-sub">${k.b.address && k.b.address !== k.b.name ? `${esc(k.b.address)} · ` : ""}${k.b.acquired_on ? `Bought ${esc(fmtDate(k.b.acquired_on))}` : "Not bought yet"}</span></td>
      <td>${statusChip(k.b.status)}</td><td class="num" data-v="${k.pf ? k.pf.mix.totals.units : ""}">${k.pf ? k.pf.mix.totals.units : NONE}</td>
      <td class="num" data-v="${k.t12.matched ? k.t12.matched_plan : k.t12.plan ?? ""}"><span class="ut-main">${money(k.t12.matched ? k.t12.matched_plan : k.t12.plan)}</span>${k.t12.matched && k.t12.matched < 12 ? `<span class="ut-sub">${k.t12.matched} months</span>` : ""}</td>
      <td class="num" data-v="${k.t12.matched ? k.t12.matched_actual : ""}"><span class="ut-main">${k.t12.matched ? money(k.t12.matched_actual) : NONE}</span>${fin(k.behind) ? `<span class="ut-sub"><span class="kc ${vsKc(k.behind)}">${k.behind >= 0 ? "+" : ""}${pct(k.behind, 0)}</span></span>` : ""}</td>
      ${PUB ? "" : `<td class="num" data-v="${k.yoc_actual ?? ""}"><span class="ut-main">${pct(k.yoc_actual)}</span><span class="ut-sub">target ${pct(k.yoc_target)}</span></td>`}
      ${PUB ? "" : `<td class="num" data-v="${k.est_value ?? ""}"><span class="ut-main">${money(k.est_value)}</span>${k.est_from === "plan" ? '<span class="ut-sub">from plan</span>' : ""}</td>`}</tr>`).join("");
  const table = utCard("Buildings", "oldest purchase first", `<table class="ut" data-sort="fund-buildings"><thead><tr><th>Building</th><th>Status</th><th class="num">Units</th><th class="num">NOI, plan</th><th class="num">NOI, actual</th>${PUB ? "" : `<th class="num">Yield on cost</th><th class="num">Est. value</th>`}</tr></thead><tbody>${rows}
    <tr class="kf-total"><td><span class="ut-main"><b>Fund</b></span></td><td></td><td class="num"><b>${F.units}</b></td><td class="num"><b>${money(anyAct ? F.noi_plan_matched : F.noi_plan)}</b></td><td class="num"><b>${anyAct ? money(F.noi_actual) : NONE}</b></td>${PUB ? "" : `<td class="num"><b>${pct(F.yoc_actual)}</b></td><td class="num"><b>${money(F.est_value)}</b></td>`}</tr></tbody></table>`, { list: "fund-buildings", noun: "building|buildings", views: true });

  const summaryHtml = `    ${growthSec()}
    <div class="td-grid">
      <div class="td-col">${lead}
        <section class="td-sec"><h2>Needs you</h2><div class="td-card td-list">${needs.join("") || `<p class="td-empty ok">Nothing needs you right now.</p>`}</div></section>
        ${OUTSIDE.map((st) => [st, research.filter((b) => b.status === st)]).filter(([, bs]) => bs.length).map(([st, bs]) => `<section class="td-sec"><h2>${esc(statusLabel(st))}</h2><div class="td-card td-list">${bs.map((b) => { const pf = b.plan ? proForma(b.plan, { defaults: fundDefaults(b.fund_id) }) : null;
          return `<a class="td-row" href="#/b/${esc(b.id)}"><span class="td-tx"><b>${esc(b.name)}</b><span>${pf ? `${pf.mix.totals.units} units${PUB ? "" : ` · ${pct(pf.metrics.yield_on_cost)} target yield`}` : "No pro forma yet"}</span></span><span class="td-ar">${ARROW}</span></a>`; }).join("")}</div></section>`).join("")}
      </div>
      <div class="td-col">
        <section class="td-sec"><h2>Plan against actual</h2>${pva}</section>
        <section class="td-sec"><h2>NOI by month</h2>${chart}</section>
        ${figs}
      </div>
    </div>`;
  const buildingsHtml = `<section class="td-sec" style="margin-top:8px">${byBought.length ? table : `<div class="td-card"><p class="td-empty">No buildings in this fund yet.</p><a class="t-btn" style="width:auto;padding:0 16px;display:inline-flex;align-items:center;text-decoration:none" href="#/new?fund=${esc(fund.id)}">Add a building</a></div>`}
</section>`;
  frame(isHome ? "home" : "funds", `
    ${isHome || (tab === "summary" && fund === D.funds[0]) ? firstRun() : ""}<header class="head td-head"><h1>${esc(fund.name)}</h1><p>${F.kpis.length} buildings · ${F.units} units · last 12 months, ${span}${research.length ? ` · ${research.length} pending or in research, not counted` : ""}</p></header>
    <nav class="kd-seg kf-segs" aria-label="Fund sections">${FUND_TABS.map(([kk, l]) => `<a href="#/fund/${esc(fund.id)}/${kk}"${kk === tab ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>
    ${tab === "summary" ? (all.length ? summaryHtml : emptyFund(fund)) : tab === "buildings" ? buildingsHtml : tab === "loans" ? fundLoansSec(fund, all) : tab === "investors" ? investorsTab(fund) : tab === "waterfall" ? waterfallTab(fund) : fundDefaultsBody(fund)}`, { bodyCls: "home-page", home: true });
  if (tab === "summary" && all.length) { const host = $("[data-chart]"); if (host) drawChart(host, points, { small: true }); wireGrowth(all); }
  wireFirstRun();
  if (tab === "loans") { wireLoans({ fund_id: fund.id }); sortable(); }
  if (tab === "buildings") sortable();
  if (tab === "assumptions") wireFundDefaults(fund);
  if (tab === "investors") { wireInvestors(fund); sortable(); }
  if (tab === "waterfall") wireWaterfall(fund);
}

// ---------- First-run guide ----------
// For a new company's Owner, never account 1. Three steps; each can be skipped, and Settings > Account brings them back.
// It goes away when every step is done or skipped, or when the Owner hides it.
function frState() { let v = {}; try { v = JSON.parse((D.settings || {}).first_run || "{}"); } catch {} return { skip: Array.isArray(v.skip) ? v.skip : [], hidden: !!v.hidden }; }
const frOn = () => !!D.first_run_on && canOwn() && !viewOnly();
function frSteps() {
  const f = D.funds[0], fid = f ? esc(f.id) : "";
  const team = (D.people?.members || []).length > 1 || (D.people?.invites || []).length > 0;
  return [
    { n: 1, text: "Add your fund and its buildings.", done: !!f && (D.buildings || []).some((b) => b.fund_id === f.id), href: f ? `#/new?fund=${fid}` : "#/funds/new", go: f ? "Add a building" : "Add your fund" },
    { n: 2, text: "Add your first investor, then record their contribution.", done: (D.capital_txns || []).some((t) => t.kind === "contribution"), href: f ? `#/fund/${fid}/investors?add=1` : "#/funds/new", go: "Add your first investor" },
    { n: 3, text: "Add your team. There's no charge for each person.", done: team, href: "#/settings/team", go: "Add your team" },
  ];
}
function firstRun(inline = false) {
  if (!frOn()) return "";
  const st = frState(), steps = frSteps(), open = steps.filter((x) => !x.done && !st.skip.includes(x.n));
  if (st.hidden || !open.length) return "";
  const next = open[0];
  const row = (x) => { const skipped = !x.done && st.skip.includes(x.n);
    return `<li class="kf-fr-step${x.done ? " done" : ""}${skipped ? " skipped" : ""}"><span class="kf-fr-n" aria-hidden="true">${x.done ? '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10"/></svg>' : x.n}</span>
      <span class="kf-fr-t">${x.done ? `<s>${esc(x.text)}</s><span class="sr"> Done.</span>` : x === next ? `<b>${esc(x.text)}</b>` : esc(x.text)}${skipped ? ` <span class="kc mute">Skipped</span>` : ""}</span>
      <span class="kf-fr-a">${x.done ? "" : skipped ? `<button type="button" class="kf-tlink" data-fr-unskip="${x.n}">Bring back</button>` : `${x === next ? "" : `<a class="kf-tlink" href="${x.href}">Open</a>`}<button type="button" class="kf-tlink" data-fr-skip="${x.n}">Skip</button>`}</span></li>`; };
  return `<section class="tile kf-fr" aria-labelledby="fr-h">${inline ? "" : `<h2 id="fr-h" class="kf-fr-h">Welcome to Keeps Tally.</h2><p class="sub kf-fr-sub">Three things, and you're running.</p>`}
    <ol class="kf-fr-list"${inline ? ' aria-labelledby="fr-h"' : ""}>${steps.map(row).join("")}</ol>
    <div class="actions kf-fr-act">${inline && next.n === 1 ? "" : `<a class="kf-btn" href="${next.href}">${esc(next.go)}</a>`}<button type="button" class="kf-tlink" data-fr-hide>Hide these steps</button></div></section>`;
}
function wireFirstRun() {
  const save = async (v) => { try { await api.setFirstRun(v); if (!api.DEMO) await reload(); render(true); } catch (x) { toast(x.message); } };
  document.querySelectorAll("[data-fr-skip]").forEach((b) => b.addEventListener("click", () => { const st = frState(); save({ ...st, skip: [...st.skip, +b.dataset.frSkip] }); }));
  document.querySelectorAll("[data-fr-unskip]").forEach((b) => b.addEventListener("click", () => { const st = frState(); save({ ...st, skip: st.skip.filter((n) => n !== +b.dataset.frUnskip) }); }));
  document.querySelectorAll("[data-fr-hide]").forEach((b) => b.addEventListener("click", () => { save({ ...frState(), hidden: true }); toast("Hidden. Settings > Account brings the steps back."); }));
  document.querySelectorAll("[data-fr-reset]").forEach((b) => b.addEventListener("click", () => { save({ skip: [], hidden: false }); toast("The getting-started steps are back on Home."); }));
}
function fundsPage(adding) {
  const first = !D.funds.length; adding = first || adding === "new";
  const form = `<form class="tile form" data-newfund style="max-width:610px;margin-top:${first ? 0 : 16}px">
    ${first ? `<div><b style="font-size:17px">Start with your fund</b><p class="help" style="margin-top:4px">Add the fund first; its buildings and their pro formas go in next.</p></div>` : `<b style="font-size:17px">Add a fund</b>`}
    <div class="fgrid"><div class="field"><label for="nf-name">Fund name</label><div class="inp"><input id="nf-name" name="name" required maxlength="80"></div></div>
      <div class="field"><label for="nf-entity">Legal entity (optional)</label><div class="inp"><input id="nf-entity" name="entity" maxlength="120"></div></div>
      <div class="field"><label for="nf-start">Started (optional)</label><div class="inp"><input id="nf-start" name="started_on" type="date"></div></div></div>
    <div class="err" id="nferr" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">${first && frOn() ? "Add your fund" : "Add fund"}</button></div></form>`;
  const plus = first ? "" : `<a class="icon-btn" href="${adding ? "#/funds" : "#/funds/new"}" aria-label="${adding ? "Close" : "Add a fund"}">${adding ? ico("x") : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'}</a>`;
  const fr = first ? firstRun(true) : "";
  frame(first ? "home" : "funds", `<header class="head kf-title-row"><h1 data-large-title${fr ? ' id="fr-h"' : ""}>${first ? (fr ? "Welcome to Keeps Tally." : "Welcome to Keeps Tally") : "Funds"}</h1>${plus}<p class="sub">${first ? (fr ? "Three things, and you're running." : "Nothing here yet.") : `${D.funds.length} fund${D.funds.length === 1 ? "" : "s"}`}</p></header>
    ${first ? "" : `<div class="st-list st-root" style="max-width:610px">${D.funds.map((f) => { const bs = buildingsOf(f.id).filter(inFundTotals); const units = bs.reduce((s, b) => s + (b.plan ? unitMix(b.plan).totals.units : 0), 0);
      return `<a class="st-row st-row2" href="#/fund/${esc(f.id)}"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.funds}</svg><span class="st-row-t"><b>${esc(f.name)}</b><small>${bs.length} buildings · ${units} units${f.entity ? ` · ${esc(f.entity)}` : ""}</small></span></a>`; }).join("")}</div>`}
    ${fr}${adding ? form : ""}`);
  wireFirstRun();
  if (!adding) return;
  $("#nf-name").focus();
  $("[data-newfund]").addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const name = String(fd.get("name")).trim();
    if (!name) return ($("#nferr").textContent = "Give the fund a name.");
    try { const { id } = await api.saveFund({ name, entity: String(fd.get("entity") || "").trim(), started_on: fd.get("started_on") || null }); if (!api.DEMO) await reload(); toast("Fund added"); location.hash = `#/fund/${id}`; }
    catch (err) { $("#nferr").textContent = err.message; }
  });
}

// ---------- Buildings: dark plates, grouped by status ----------
function buildingsPage() {
  const ks = new Map(fundDashboard(D.buildings.map(withActuals), lastMonth).kpis.map((k) => [k.b.id, k]));
  const order = [...STATUSES.filter((s) => !OUTSIDE.includes(s.id)), ...OUTSIDE.map((id) => STATUSES.find((s) => s.id === id))];   // Pending, then Research, last, as on Home
  if (!D.funds.length) return fundsPage();
  const view = (() => { try { return localStorage.getItem("keepsfunds.buildingsView") || "list"; } catch { return "list"; } })();
  const STAGES = [["research", "Research", (b) => b.status === "research"], ["pending", "Pending Acquisition", (b) => b.status === "pending"], ["own", "Owned", (b) => !OUTSIDE.includes(b.status)]];
  const stage = (() => { try { return localStorage.getItem("keepsfunds.buildingsStage") || "all"; } catch { return "all"; } })();
  const stageF = (STAGES.find(([id]) => id === stage) || [])[2] || (() => true);
  const count = (f) => D.buildings.filter(f).length;
  const filt = view === "board" ? "" : `<div class="kd-seg" role="group" aria-label="Show">${[["all", "All", () => true], ...STAGES.map(([id, l, f]) => [id, id === "pending" ? "Pending" : l, f])].map(([id, l, f]) => `<button type="button" data-bstage="${id}" aria-pressed="${stage === id}"><span>${l} <span class="kf-pill-n">${count(f)}</span></span></button>`).join("")}</div>`;
  const bar = `<div class="kf-bar"><div class="kf-bar-l"><div class="kd-seg kf-icons" role="group" aria-label="View"><button type="button" data-bview="list" aria-pressed="${view === "list"}" aria-label="Table" title="Table"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 10h17M3.5 14.5h17M9 10v9"/></svg></button><button type="button" data-bview="board" aria-pressed="${view === "board"}" aria-label="Board" title="Board"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.2 5v14M14.8 5v14"/></svg></button></div>${filt}</div><div class="actions"><a class="t-btn" href="#/new">${ico("plus").replace("<svg", '<svg width="18" height="18"')}Add a building</a></div></div>`;
  const rank = (b) => order.findIndex((s) => s.id === b.status);
  const all = D.buildings.slice().sort((a, b) => rank(a) - rank(b) || String(a.acquired_on || "9999").localeCompare(String(b.acquired_on || "9999")));
  const row = (b) => {
    const k = ks.get(b.id) || buildingKpis(withActuals(b), lastMonth), pf = hasPlan(k.pf) ? k.pf : null;
    const owed = loansOf(b.id).filter(loanActive).reduce((t, l) => t + (+l.balance || 0), 0);
    return `<tr class="ut-row kf-row" data-href="#/b/${esc(b.id)}">
      <td data-v="${esc(b.name)}"><a class="ut-main ut-link" href="#/b/${esc(b.id)}">${esc(b.name)}</a>${b.address && b.address !== b.name ? `<span class="ut-sub">${esc(b.address)}</span>` : ""}</td>
      <td data-v="${rank(b)}">${statusChip(b.status)}${OUTSIDE.includes(b.status) ? '<span class="ut-sub">Outside fund totals</span>' : ""}</td>
      <td data-v="${b.acquired_on || ""}"><span class="ut-main">${b.acquired_on ? esc(fmtDate(b.acquired_on)) : NONE}</span>${fin(b.purchase_price) ? `<span class="ut-sub">${money(b.purchase_price)}</span>` : ""}${fin(b.contributed_value) ? `<span class="ut-sub">Contributed ${money(b.contributed_value)}</span>` : ""}</td>
      <td class="num" data-v="${pf ? pf.mix.totals.units : ""}">${pf ? pf.mix.totals.units : NONE}</td>
      <td class="num" data-v="${pf ? pf.stabilized.noi : ""}">${pf ? money(pf.stabilized.noi) : NONE}</td>
      <td class="num" data-v="${k.t12.matched ? k.t12.matched_actual : ""}"><span class="ut-main">${k.t12.matched ? money(k.t12.matched_actual) : NONE}</span>${fin(k.behind) ? `<span class="ut-sub"><span class="kc ${vsKc(k.behind)}">${k.behind >= 0 ? "+" : ""}${pct(k.behind, 0)}</span></span>` : ""}</td>
      ${PUB ? "" : `<td class="num" data-v="${pf ? (k.yoc_actual ?? k.yoc_target ?? "") : ""}">${pf ? `<span class="ut-main">${pct(k.yoc_actual ?? k.yoc_target)}</span>${fin(k.yoc_actual) ? "" : '<span class="ut-sub">target</span>'}` : NONE}</td>`}
      <td class="num" data-v="${owed || ""}">${owed ? money(owed) : NONE}</td></tr>`;
  };
  const list = utCard(stage === "all" ? "All buildings" : (STAGES.find(([id]) => id === stage) || [, "Buildings"])[1], "by status, oldest purchase first", `<table class="ut" data-sort="buildings-list"><thead><tr><th>Building</th><th>Status</th><th>Bought</th><th class="num">Units</th><th class="num">NOI, planned</th><th class="num">NOI, last 12</th>${PUB ? "" : `<th class="num">Yield on cost</th>`}<th class="num">Loans owed</th></tr></thead><tbody>${all.filter(stageF).map(row).join("") || `<tr><td colspan="8" class="mute">No buildings here.</td></tr>`}</tbody></table>`, { list: "buildings", noun: "building|buildings" }   /* the page already switches board and list */);
  // Board: one column per ownership stage, like the Property Index board.
  const card = (b) => {
    const k = ks.get(b.id) || buildingKpis(withActuals(b), lastMonth), pf = hasPlan(k.pf) ? k.pf : null;
    const facts = [pf ? `${pf.mix.totals.units} ${pf.mix.totals.units === 1 ? "unit" : "units"}` : "No pro forma", pf ? `${money(k.t12.matched ? k.t12.matched_actual : pf.stabilized.noi)} NOI${k.t12.matched ? "" : " planned"}` : ""].filter(Boolean).join(" · ");
    return `<a class="kf-bcard" href="#/b/${esc(b.id)}"><b>${esc(b.name)}</b>${b.address && b.address !== b.name ? `<span class="kf-bc-addr">${esc(b.address)}</span>` : ""}
      <span class="kf-bc-row">${OUTSIDE.includes(b.status) ? "" : statusChip(b.status)}${k.watch ? kc(`${pct(-k.behind, 0)} behind`, "bad") : ""}</span><span class="kf-bc-facts">${facts}</span></a>`;
  };
  const cards = `<div class="kf-board">${STAGES.map(([id, label, f]) => { const bs = all.filter(f); return `<section class="kf-col kf-col-${id}"><h2><span class="kf-col-tag">${label}</span><span class="kf-col-n">${bs.length}</span></h2>${bs.map(card).join("") || '<p class="mute" style="margin:6px 4px;font-size:14px">None</p>'}</section>`; }).join("")}</div>`;
  frame("buildings", `${head("Buildings", (D.buildings.length ? `${D.buildings.length} buildings` : "No buildings yet") + dataAge())}${bar}${view === "board" ? cards : list}`, { bodyCls: "bl-page tn-page", wide: true });
  document.querySelectorAll("[data-bstage]").forEach((x) => x.addEventListener("click", () => { try { localStorage.setItem("keepsfunds.buildingsStage", x.dataset.bstage); } catch {} render(true); }));
  document.querySelectorAll("[data-bview]").forEach((x) => x.addEventListener("click", () => { try { localStorage.setItem("keepsfunds.buildingsView", x.dataset.bview); } catch {} render(true); }));
  if (view === "list") sortable();
}

// ---------- building pages ----------
const TABS = [["summary", "Summary"], ["units", "Units"], ["expenses", "Expenses"], ["cashflow", "Cash flow"], ["loans", "Loans"], ["exit", "Exit"], ["assumptions", "Assumptions"]].filter(([k]) => !(PUB && k === "exit"));

function buildingTop(b, k) {
  const pf = k.pf, t = k.t12;
  const vs = fin(k.behind) ? k.behind : null;
  const view = S.heroView === "plan" ? "plan" : "t12";
  const points = view === "t12"
    ? k.months.map((m) => ({ label: MONTHS[+m.ym.slice(5) - 1], sub: monthName(m.ym), plan: m.plan?.noi ?? null, actual: m.actual?.noi ?? null }))
    : pf.years.map((y) => { const A = actualYears(actualsOf(b.id)).find((a) => a.calendar === y.calendar); return { label: `'${String(y.calendar).slice(2)}`, sub: `Year ${y.year}, ${y.calendar}`, plan: y.noi, actual: A && !A.partial ? A.noi : null, note: A?.partial ? `${A.months} months entered` : "" }; });
  const hero = `<section class="td-card kf-hero" aria-label="NOI">
    <div class="td-lead-top"><span class="td-k">NOI, last 12 months</span><span class="td-chip ${vsTone(vs)}">${vsText(vs)}</span></div>
    <div class="td-amt"><b>${t.matched ? money(t.matched_actual) : "—"}</b><span>${t.matched ? `of ${money(t.matched_plan)} planned for the ${t.matched} month${t.matched === 1 ? "" : "s"} entered` : t.plan_months === 0 ? `The plan starts in ${pf.plan.start_year}` : "no complete months yet"}</span></div>
    <p class="kf-meta"><span>Stabilized ${money(pf.stabilized.noi)} a year, planned</span>${PUB ? "" : `<span>${pf.plan.hold_years}-year IRR ${pct(pf.metrics.irr)}</span>`}</p>
    <div class="kf-chart-head"><div class="kd-seg kd-sm" role="tablist" aria-label="Chart period"><button role="tab" data-hv="t12" aria-selected="${view === "t12"}">Last 12 months</button><button role="tab" data-hv="plan" aria-selected="${view === "plan"}">Plan, ${pf.plan.hold_years} years</button></div><span>${view === "t12" ? "Monthly NOI" : "NOI by year"}</span></div>
    <div data-chart></div>
  </section>`;
  const tiles = `<div class="ks">
    ${PUB ? "" : `${ksTile({ label: "Yield on cost", value: pct(k.yoc_actual), sub: `Target ${pct(k.yoc_target)}${k.yoc_actual === null ? " · actual needs 12 months" : ""}`, icon: "yield", tone: !fin(k.yoc_actual) ? "mute" : k.yoc_actual >= k.yoc_target ? "in" : "due" })}`}
    ${PUB ? "" : `${ksTile({ label: "Estimated value", chip: EST, value: money(k.est_value), sub: `At ${pct(k.value_cap)} cap on ${k.est_from === "actual" ? "last 12 months" : "plan NOI"}${fin(k.value_created) ? ` · ${k.value_created >= 0 ? "+" : ""}${money(k.value_created)} over cost` : k.bought ? "" : " · not bought yet"}`, icon: "value", tone: "mute" })}`}
    ${ksTile({ label: "Capital still needed", value: money(k.capital_needed), sub: k.bought ? "Renovation in the plan, less capex entered" : "Equity and renovation, to buy and build", icon: "need", tone: k.capital_needed > 0 ? "due" : "in" })}
  </div>`;
  return { html: `<div class="kf-top">${hero}${tiles}</div>`, points };
}

function buildingPage(id, tab) {
  const b = bOf(id); if (!b) return notFound();
  const fund = fundOf(b.fund_id);
  tab = TABS.some(([k]) => k === tab) ? tab : "summary";
  const k = buildingKpis(withActuals(b), lastMonth), pf = k.pf, acts = actualsOf(id);
  const chips = [`<span class="bl-pc">${esc(statusLabel(b.status))}</span>`, `<span class="bl-pc">${b.acquired_on ? `Bought ${esc(fmtDate(b.acquired_on))}` : "Not bought yet"}</span>`];
  if (b.sqft) chips.push(`<span class="bl-pc">${(+b.sqft).toLocaleString()} sq ft</span>`);
  if (pf) chips.push(`<span class="bl-pc">${pf.mix.totals.units} ${pf.mix.totals.units === 1 ? "unit" : "units"}</span>`);
  if (k.watch) chips.push(`<span class="bl-pc late">${pct(-k.behind, 0)} behind plan</span>`);
  const acts2 = `<a class="t-btn" href="#/b/${esc(id)}/edit">Edit building</a>`;
  const segs = `<nav class="kd-seg kf-segs" aria-label="Pro forma sections">${TABS.map(([kk, l]) => `<a href="#/b/${esc(id)}/${kk}"${kk === tab ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
  const top = pf && tab === "summary" ? buildingTop(b, k) : null;   // the NOI chart and tiles live on Summary only
  const upper = `${head("", "", fund ? [`#/fund/${fund.id}`, fund.name] : ["#/buildings", "All buildings"], acts2)}
    <div class="bl-plate bl-plate-big"><b class="bl-plate-name">${esc(b.name)}${b.address && b.address !== b.name ? `<small class="kf-addr">${esc(b.address)}</small>` : ""}</b><div class="bl-plate-chips">${chips.join("")}</div></div>
    ${segs}`;
  if (!b.plan && !["assumptions", "expenses", "loans"].includes(tab))
    return frame("buildings", `${upper}<div class="tile empty"><span class="mute">This building has no pro forma yet. Enter its assumptions, or choose its pro forma sheet, and every section fills in.</span><a class="t-btn" href="#/b/${esc(id)}/assumptions">Enter assumptions</a></div>`, { bodyCls: "bl-page", wide: true });
  const body = { summary: summaryTab, units: unitsTab, expenses: expensesTab, cashflow: cashTab, loans: loansTab, exit: PUB ? summaryTab : exitTab, assumptions: assumptionsTab }[tab](b, pf, acts, k);   // the public demo has no Exit tab
  const bodyAll = (top ? top.html : "") + body;
  frame("buildings", upper + bodyAll, { bodyCls: "bl-page", wide: true });
  document.title = `${b.name} · Keeps Tally`;
  if (top) { const host = $("[data-chart]"); drawChart(host, top.points); document.querySelectorAll("[data-hv]").forEach((x) => x.addEventListener("click", () => { S.heroView = x.dataset.hv; render(true); })); }
  if (tab === "assumptions") wireAssumptions(b);
  if (tab === "expenses") wireExpenses(b);
  if (tab === "loans") wireLoans({ building_id: b.id });
  if (tab === "cashflow") { const x = $("[data-export]"); if (x) x.addEventListener("click", () => exportPlan(b, pf)); }
  if (tab === "cashflow") document.querySelectorAll("[data-view]").forEach((x) => x.addEventListener("click", () => { S.view = x.dataset.view; render(true); }));
  sortable();
}

function unitsTab(b, pf) {
  const { rows, totals: t } = pf.mix;
  const psf = (v) => (fin(v) ? money2(v) : "–");
  const table = `<table class="ut" data-sort="units"><thead><tr><th>Unit</th><th class="num">Beds</th><th class="num">Baths</th><th class="num">Sq ft</th><th class="num">Rent now</th><th class="num">Market rent</th><th class="num">Upside</th><th class="num">$/sq ft</th></tr></thead><tbody>
    ${rows.map((u, i) => `<tr class="ut-row kf-row" data-href="#/b/${esc(b.id)}/assumptions?unit=${i}"><td><a class="ut-main ut-link" href="#/b/${esc(b.id)}/assumptions?unit=${i}">${esc(u.label)}</a><span class="ut-sub">${u.kind === "commercial" ? "Commercial" : "Residential"}</span></td>
      <td class="num" data-v="${u.beds || 0}">${u.beds || "–"}</td><td class="num" data-v="${u.baths || 0}">${u.baths || "–"}</td><td class="num" data-v="${+u.sqft || 0}">${(+u.sqft || 0).toLocaleString()}</td>
      <td class="num" data-v="${+u.rent || 0}">${+u.rent ? money(u.rent) : kc("Vacant", "due")}</td><td class="num" data-v="${+u.market_rent || 0}">${money(u.market_rent)}</td>
      <td class="num" data-v="${u.premium}">${money(u.premium)}</td><td class="num" data-v="${u.psf ?? ""}"><span class="ut-main">${psf(u.psf)}</span><span class="ut-sub">market ${psf(u.market_psf)}</span></td></tr>`).join("")}
    <tr class="kf-total"><td><b>Total, monthly</b></td><td class="num"><b>${t.beds}</b></td><td class="num"><b>${t.baths}</b></td><td class="num"><b>${t.sqft.toLocaleString()}</b></td><td class="num"><b>${money(t.rent)}</b></td><td class="num"><b>${money(t.market_rent)}</b></td><td class="num"><b>${money(t.premium)}</b></td><td class="num"><b>${psf(t.psf)}</b></td></tr></tbody></table>`;
  return `${utCard("Units", `${t.occupied} rented in the plan`, table, { list: "units", noun: "unit|units", views: true })}`;
}

// ---------- people (hosted accounts; words in PW) ----------
const PW = {
  invite: "Invite a person", formTitle: "Invite a person", name: "Name", email: "Email", role: "Role",
  viewerLine: "A Viewer can see everything but can't record money, send emails, change terms or turn on the investor portal.",
  ownerLine: "An Owner can do everything, including inviting and removing people.",
  create: "Create invite", cancel: "Cancel", send: "Send invite", sent: (d) => `Sent ${d}`, notSent: "Not sent yet",
  active: "Active", invited: "Invited", owner: "Owner", viewer: "Viewer", you: "You",
  remove: "Hold to remove", cancelInvite: "Hold to cancel invite",
  lastOwner: "A fund needs at least one Owner.",
  empty: "Only you so far", emptyLine: "Invite a partner or bookkeeper. They sign in with a one-time code. No password needed.",
  sendNote: "Nothing is emailed until you press Send invite. The link works once, for 7 days.",
  loanPerm: "Can update loan balances", loanPermOn: "They can now update loan balances. Only one person can.", loanPermOff: "Loan balance updates are Owner only again.",
};
const canOwn = () => (D.session?.role || D.people?.me_role || "owner") === "owner";
function peopleBody() {
  const P = D.people || { members: [], invites: [] };
  const owners = P.members.filter((m) => m.role === "owner").length;
  const roleSeg = (m) => {
    const last = m.role === "owner" && owners <= 1;
    return `<div class="kd-seg kd-sm" role="radiogroup" aria-label="Role for ${esc(m.name || m.email)}">${["owner", "viewer"].map((r) => `<button type="button" role="radio" data-role="${esc(m.user_id)}" data-v="${r}" aria-checked="${m.role === r}"${last || !canOwn() ? " disabled" : ""}>${PW[r]}</button>`).join("")}</div>`;
  };
  // One extra permission an Owner can give one Viewer: updating loan balances (nothing else). Off for everyone at the start.
  const permRow = (m) => m.role !== "viewer" ? "" : `<div class="kf-perm"><span class="ut-sub">${PW.loanPerm}</span><div class="kd-seg kd-sm" role="radiogroup" aria-label="${PW.loanPerm} for ${esc(m.name || m.email)}">${[["0", "Off"], ["1", "On"]].map(([v, l]) => `<button type="button" role="radio" data-perm="${esc(m.user_id)}" data-v="${v}" aria-checked="${(m.perms || []).includes("loan_balances") === (v === "1")}"${canOwn() ? "" : " disabled"}>${l}</button>`).join("")}</div></div>`;
  const rows = P.members.map((m) => { const last = m.role === "owner" && owners <= 1;
    return `<div class="kf-prow"><span class="kf-pwho"><b>${esc(m.name || m.email)}${m.me ? ` <span class="ut-sub" style="display:inline">· ${PW.you}</span>` : ""}</b><small>${[m.name ? esc(m.email) : "", m.role === "owner" && owners <= 1 ? PW.lastOwner : ""].filter(Boolean).join(" · ")}</small></span>
      <span class="kf-pctl">${canOwn() ? roleSeg(m) : kc(PW[m.role] || m.role, "mute")}${kc(PW.active, "ok")}${canOwn() ? `<button class="kf-hold kf-hold-sm" type="button" data-remove="${esc(m.user_id)}"${last ? ' disabled title="' + PW.lastOwner + '"' : ""}><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">${PW.remove}</span></button>` : ""}</span>${canOwn() ? permRow(m) : ""}</div>`; }).join("")
    + P.invites.map((v) => `<div class="kf-prow"><span class="kf-pwho"><b>${esc(v.name || v.email)}</b><small>${v.name ? esc(v.email) + " · " : ""}${v.sent_at ? PW.sent(fmtDate(v.sent_at)) : PW.notSent}</small></span>
      <span class="kf-pctl">${kc(PW[v.role], "mute")}${kc(PW.invited, "mute")}${canOwn() ? `${v.sent_at ? "" : `<button class="t-btn kf-natural kf-btn-sm" type="button" data-sendinv="${esc(v.id)}"${D.mail_ready ? "" : " disabled"}>${PW.send}</button>`}<button class="kf-hold kf-hold-sm" type="button" data-cancelinv="${esc(v.id)}"><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">${PW.cancelInvite}</span></button>` : ""}</span></div>`).join("");
  const form = S.inviting ? `<form class="tile form" data-invite style="margin:0 0 14px"><b style="font-size:17px">${PW.formTitle}</b><div class="fgrid">
      <div class="field"><label for="iv-name">${PW.name}</label><div class="inp"><input id="iv-name" name="name" maxlength="80"></div></div>
      <div class="field"><label for="iv-email">${PW.email}</label><div class="inp"><input id="iv-email" name="email" type="email" required maxlength="160"></div></div></div>
      <div class="field"><span class="lab">${PW.role}</span><div class="kd-seg kf-seg-hug" role="radiogroup" aria-label="${PW.role}">${["owner", "viewer"].map((r) => `<button type="button" role="radio" data-ivrole="${r}" aria-checked="${(S.ivRole || "viewer") === r}">${PW[r]}</button>`).join("")}</div>
      <small class="kf-fnote" data-ivline>${(S.ivRole || "viewer") === "viewer" ? PW.viewerLine : PW.ownerLine}</small></div>
      <p class="help" style="margin:0">${PW.sendNote}</p>
      <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">${PW.create}</button><button class="t-btn" type="button" data-invite-close>${PW.cancel}</button></div></form>` : "";
  const alone = P.members.length <= 1 && !P.invites.length;
  return `${form}${alone ? `<div class="tile kf-pempty"><b>${PW.empty}</b><p class="help" style="margin:4px 0 0">${PW.emptyLine}</p></div>` : ""}
    <section class="tile kf-plist"${alone ? ' style="margin-top:14px"' : ""}>${rows}</section>`;
}
function wirePeople() {
  sortable();
  $("[data-invite-open]")?.addEventListener("click", () => { S.inviting = true; render(true); setTimeout(() => $("#iv-name")?.focus(), 0); });
  $("[data-invite-close]")?.addEventListener("click", () => { S.inviting = false; render(true); });
  document.querySelectorAll("[data-ivrole]").forEach((b) => b.addEventListener("click", () => { S.ivRole = b.dataset.ivrole; document.querySelectorAll("[data-ivrole]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); $("[data-ivline]").textContent = S.ivRole === "viewer" ? PW.viewerLine : PW.ownerLine; }));
  $("form[data-invite]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const email = String(fd.get("email") || "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ($(".err", e.target).textContent = "Enter their email address.");
    try { await api.invitePerson({ name: String(fd.get("name") || "").trim(), email, role: S.ivRole || "viewer" }); if (!api.DEMO) await reload(); S.inviting = false; toast("Invite created. Press Send invite when you're ready."); render(true); } catch (x) { $(".err", e.target).textContent = x.message; }
  });
  document.querySelectorAll("[data-perm]").forEach((b) => b.addEventListener("click", async () => { if (b.getAttribute("aria-checked") === "true") return; try { await api.setPerm(b.dataset.perm, b.dataset.v === "1"); if (!api.DEMO) await reload(); toast(b.dataset.v === "1" ? PW.loanPermOn : PW.loanPermOff); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-role]").forEach((b) => b.addEventListener("click", async () => { try { await api.setRole(b.dataset.role, b.dataset.v); if (!api.DEMO) await reload(); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-remove]").forEach((b) => holdToConfirm(b, async () => { try { await api.removePerson(b.dataset.remove); if (!api.DEMO) await reload(); toast("Removed"); render(true); } catch (x) { toast(x.message); render(true); } }));
  document.querySelectorAll("[data-cancelinv]").forEach((b) => holdToConfirm(b, async () => { try { await api.cancelInvite(b.dataset.cancelinv); if (!api.DEMO) await reload(); toast("Invite cancelled"); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-sendinv]").forEach((b) => b.addEventListener("click", async () => { try { await withProgress(b, () => api.sendInvite(b.dataset.sendinv)); if (!api.DEMO) await reload(); toast("Invite sent"); render(true); } catch (x) { toast(x.message); } }));
}

// ---------- accounts (the owner only; words in AW) ----------
const AW = {
  new: "New account", formTitle: "New account", org: "Fund or company name", ownerName: "First Owner's name", ownerEmail: "First Owner's email",
  line: "This makes an empty account and an Owner invite. Nothing is emailed until you press Send invite. The investor portal starts off.",
  create: "Create account", cancel: "Cancel", empty: "No other accounts yet", emptyLine: "Each fund or company you host gets its own account. Its data is never shown to any other account.",
  members: (n) => `${n} ${n === 1 ? "person" : "people"}`, waiting: "Owner invite", send: "Send invite", sent: (d) => `Sent ${d}`, notSent: "Not sent yet", cancelInvite: "Hold to cancel invite",
};
function accountsBody() {
  const list = D.admin?.accounts || [];
  const form = S.newAcct ? `<form class="tile form" data-acct style="margin:0 0 14px"><b style="font-size:17px">${AW.formTitle}</b><div class="fgrid">
      <div class="field"><label for="na-name">${AW.org}</label><div class="inp"><input id="na-name" name="name" maxlength="80" required></div></div>
      <div class="field"><label for="na-oname">${AW.ownerName}</label><div class="inp"><input id="na-oname" name="owner_name" maxlength="80"></div></div>
      <div class="field"><label for="na-oemail">${AW.ownerEmail}</label><div class="inp"><input id="na-oemail" name="owner_email" type="email" maxlength="160" required></div></div></div>
      <p class="help" style="margin:0">${AW.line}</p>
      <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">${AW.create}</button><button class="t-btn" type="button" data-acct-close>${AW.cancel}</button></div></form>` : "";
  const rows = list.map((a) => `<tr><td><span class="ut-main">${esc(a.name)}</span><span class="ut-sub">${esc(fmtDate(a.created_at))}</span></td><td>${AW.members(a.members)}</td>
    <td>${a.invites.length ? a.invites.map((v) => `<span class="ut-main">${esc(v.name || v.email)}</span><span class="ut-sub">${esc(v.email)} · ${v.sent_at ? AW.sent(fmtDate(v.sent_at)) : AW.notSent}</span>`).join("") : NONE}</td>
    <td class="num kf-pacts">${a.invites.map((v) => `${v.sent_at ? "" : `<button class="kf-btn kf-btn-sm" type="button" data-asend="${esc(v.id)}"${D.mail_ready ? "" : " disabled"}>${AW.send}</button>`}<button class="kf-hold kf-hold-sm" type="button" data-acancel="${esc(v.id)}"><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">${AW.cancelInvite}</span></button>`).join("")}</td></tr>`).join("");
  return `${form}${list.length ? `<div class="card ut-card"><div class="rp-wrap"><table class="ut kf-people"><thead><tr><th>Account</th><th>People</th><th>${AW.waiting}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`
    : `<div class="tile kf-pempty"><b>${AW.empty}</b><p class="help" style="margin:4px 0 0">${AW.emptyLine}</p></div>`}`;
}
function wireAccounts() {
  sortable();
  $("[data-acct-open]")?.addEventListener("click", () => { S.newAcct = true; render(true); setTimeout(() => $("#na-name")?.focus(), 0); });
  $("[data-acct-close]")?.addEventListener("click", () => { S.newAcct = false; render(true); });
  $("form[data-acct]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target);
    try { await api.createAccount({ name: String(fd.get("name") || "").trim(), owner_name: String(fd.get("owner_name") || "").trim(), owner_email: String(fd.get("owner_email") || "").trim() }); if (!api.DEMO) await reload(); S.newAcct = false; toast("Account created. Press Send invite when you're ready."); render(true); }
    catch (x) { $(".err", e.target).textContent = x.message; }
  });
  document.querySelectorAll("[data-asend]").forEach((b) => b.addEventListener("click", async () => { try { await withProgress(b, () => api.sendAccountInvite(b.dataset.asend)); if (!api.DEMO) await reload(); toast("Invite sent"); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-acancel]").forEach((b) => holdToConfirm(b, async () => { try { await api.cancelAccountInvite(b.dataset.acancel); if (!api.DEMO) await reload(); toast("Invite cancelled"); render(true); } catch (x) { toast(x.message); } }));
}

// ---------- settings ----------
// One page of rows; each row shows a live value and opens its own page of cards with one Save each. Viewers see the values
// and no controls (the server refuses their changes too). No row that does nothing: Money is left out (Keeps Tally moves
// no money), and email templates and the portal figure choice wait (AppFolio hold).
const SP = () => D.settings_page || { company: {}, email: {}, plan: { state: "none" }, portal: {}, me: {} };
const card = (title, inner, help = "", aside = "") => `<section class="tile st-card kf-scard"><div class="rp-head kf-tile-h"><h2 class="ut-title">${title}</h2>${aside ? `<span class="rp-sum kf-quiet">${aside}</span>` : ""}</div>${inner}${help ? `<p class="help" style="margin:12px 0 0">${help}</p>` : ""}</section>`;
const saveBar = `<div class="actions kf-savebar"><button class="t-btn kf-natural" type="submit">Save</button><span class="kf-saved" role="status" data-saved></span></div>`;
const fieldIn = (label, name, value, attrs = "") => `<div class="field" style="grid-column:1/-1"><label for="sf-${name}">${label}</label><div class="inp"><input id="sf-${name}" name="${name}" value="${esc(value ?? "")}" ${attrs}></div></div>`;
const kvRow = (b, sub, chip = "") => `<div class="kv"><span class="k"><b>${b}</b>${sub ? `<small>${sub}</small>` : ""}</span>${chip ? `<span class="v">${chip}</span>` : ""}</div>`;
const plural = (n, w, ws) => `${n} ${n === 1 ? w : ws || w + "s"}`;
const planLine = () => SP().plan.state === "none" ? "No bill" : "Billed in Keeps Watch";
// ---------- K-1 import (Settings > Tax documents; Owner only) ----------
// The Owner adds the K-1s the CPA prepared. Each file gets an investor that the Owner picks; nothing is matched for him.
// They stay private: the server keeps K-1s out of the investor portal (legal hold), and no email or notice goes out.
const k1Years = () => { const y = Number(today.slice(0, 4)); return Array.from({ length: 7 }, (_, i) => y - 1 - i).concat([y]).sort((a, b) => b - a); };
function k1InvOpts(fid) {
  const ids = [...new Set((D.positions || []).filter((p) => p.fund_id === fid).map((p) => p.investor_id))];
  return ids.map((id) => invOf(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}
function k1Card(sp) {
  const funds = D.funds || [], k = sp.k1 || { allowed: false, on: false, count: 0 };
  const add = funds.length ? `<form class="fgrid" data-k1form>
      <div class="field"><label for="k1-fund">Fund</label><div class="inp"><select id="k1-fund" name="fund_id">${funds.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("")}</select></div></div>
      <div class="field"><label for="k1-year">Tax year</label><div class="inp"><select id="k1-year" name="tax_year">${k1Years().map((y, i) => `<option value="${y}"${y === Number(today.slice(0, 4)) - 1 ? " selected" : ""}>${y}</option>`).join("")}</select></div></div>
      <div class="field" style="grid-column:1/-1"><span class="lab">K-1 files (PDF, 20 MB each)</span><div class="kf-filepick"><label class="t-btn filebtn" for="k1-files">Choose files<input id="k1-files" type="file" accept=".pdf,application/pdf" multiple class="sr" data-k1files></label><span class="mute" data-k1count>No files chosen</span></div></div>
      <div style="grid-column:1/-1" data-k1rows></div>
      <label class="kf-k1ok" style="grid-column:1/-1" hidden data-k1okrow><input type="checkbox" data-k1ok> I checked that each file goes to the right investor.</label>
      <div class="err" role="alert" style="grid-column:1/-1"></div>
      <div class="actions" style="grid-column:1/-1"><button class="kf-btn" type="submit" disabled data-k1save>Save K-1s</button></div></form>` : `<p class="help" style="margin:0">Add a fund and its investors first.</p>`;
  return card("Add K-1s", `<p style="margin:0 0 14px">Upload the K-1s your CPA prepared. You pick the investor for each file. Keeps Tally stores them; it doesn't make them.</p>${add}`,
      "They stay private. Investors can't see them, and adding them sends no email or notice to anyone.", k.count ? plural(k.count, "K-1") + " stored" : "")
    + (PUB ? "" : card("Investors' access to K-1s", kvRow("Shown in the investor portal", k.allowed && k.on ? "On. Investors see their own K-1s in the portal." : "Off. K-1s stay private until your CPA or lawyer confirms the electronic consent rules (IRS Rev. Proc. 2012-17).", kc(k.allowed && k.on ? "On" : "Off", k.allowed && k.on ? "ok" : "mute"))
      + (k.allowed ? `<div class="actions" style="margin-top:12px"><button class="t-btn kf-natural" type="button" data-k1portal="${k.on ? "0" : "1"}">${k.on ? "Turn off" : "Turn on"}</button></div>` : ""),
      "Each K-1 shows on its investor's documents as Private."));
}
function wireK1() {
  const f = $("[data-k1form]"); if (!f) return;
  let files = [];
  const draw = () => {
    const opts = k1InvOpts($("#k1-fund", f).value);
    $("[data-k1count]", f).textContent = files.length ? plural(files.length, "file") : "No files chosen";
    $("[data-k1rows]", f).innerHTML = files.length ? `<table class="ut kf-k1tab"><thead><tr><th>File</th><th>Investor</th></tr></thead><tbody>${files.map((x, i) => `<tr><td><span class="ut-main">${esc(x.name)}</span><span class="ut-sub">${kb(x.size)}</span></td>
      <td><div class="inp"><select data-k1inv="${i}" aria-label="Investor for ${esc(x.name)}"><option value="">Choose the investor</option>${opts.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select></div></td></tr>`).join("")}</tbody></table>${opts.length ? "" : `<p class="help">No investors have a position in this fund yet.</p>`}` : "";
    $("[data-k1okrow]", f).hidden = !files.length; $("[data-k1ok]", f).checked = false; check();
  };
  const check = () => { const sel = [...f.querySelectorAll("[data-k1inv]")]; $("[data-k1save]", f).disabled = !(files.length && sel.length === files.length && sel.every((x) => x.value) && $("[data-k1ok]", f).checked); };
  $("[data-k1files]", f).addEventListener("change", (e) => { files = [...e.target.files]; draw(); });
  $("#k1-fund", f).addEventListener("change", draw);
  f.addEventListener("change", (e) => { if (e.target.matches("[data-k1inv], [data-k1ok]")) { if (e.target.matches("[data-k1inv]")) $("[data-k1ok]", f).checked = false; check(); } });
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); check(); if ($("[data-k1save]", f).disabled) return;
    const err = $(".err", f); err.textContent = ""; let done = 0;
    try {
      await withProgress($("[data-k1save]", f), async () => {
        for (const [i, x] of files.entries()) {
          const fd = new FormData(); fd.append("file", x); fd.append("fund_id", $("#k1-fund", f).value); fd.append("tax_year", $("#k1-year", f).value);
          fd.append("investor_id", f.querySelector(`[data-k1inv="${i}"]`).value); fd.append("confirmed", "1");
          await api.uploadK1(fd); done++;
        }
      });
      if (!api.DEMO) await reload(); toast(`Saved ${plural(done, "K-1")}. Nothing was sent.`); render(true);
    } catch (x) { err.textContent = `${done ? `${plural(done, "K-1")} saved. ` : ""}${x.message}`; if (done && !api.DEMO) await reload(); }
  });
  document.querySelectorAll("[data-k1portal]").forEach((b) => b.addEventListener("click", async () => { try { await api.setK1Portal(b.dataset.k1portal === "1"); if (!api.DEMO) await reload(); render(true); } catch (x) { toast(x.message); } }));
}
function stRows() {
  const sp = SP(), funds = D.funds || [], withTerms = funds.filter((f) => savedTerms(f.id)).length;
  let notice = {}; try { notice = JSON.parse((D.settings || {}).call_notices_approved || "{}"); } catch {}
  const apps = [D.kh_connected ? "Keeps House on" : "Keeps House off", D.repairs_connected ? "repairs on" : "repairs off"].join(", ");
  const team = (D.people?.members || []).length;
  const rows = [
    ["general", "gear", "General", canOwn() ? (sp.company.name || "Your company") : ({ auto: "Auto", dark: "Dark" }[appearance()] || "Light")],
    ["communication", "mail", "Communication", sp.email.on ? `Email is on, from ${sp.email.name}` : "Email is off"],
    ["funds", "funds", "Funds", `${plural(funds.length, "fund")}, ${withTerms} with terms set`],
    ["sources", "source", "Actuals sources", "Manual entry and CSV import are on"],
    ["notices", "doc", "Capital request notices", notice.approved ? "Template approved" : "Attorney review pending"],
    ...(canOwn() ? [["taxdocs", "doc", "Tax documents", (sp.k1?.count ? plural(sp.k1.count, "K-1") + " stored" : "Add the K-1s your CPA prepared") + ", private"]] : []),
    ...(PUB ? [] : [["portal", "key", "Investor portal", sp.portal.allowed ? `On, ${plural(sp.portal.investors_on || 0, "investor")} can sign in` : "Off"]]),
    ["apps", "link", "Connected apps", apps[0].toUpperCase() + apps.slice(1)],
    ["plan", "info", "Plan", planLine()],
    ["team", "people", "Team", team ? plural(team, "person", "people") : "People who can open Keeps Tally"],
    ["account", "user", "Account", sp.me.name || "Your name is not set"],
  ];
  if (D.session?.admin || api.DEMO) rows.push(["accounts", "accounts", "Accounts", "New accounts for other funds (you only)"]);
  return rows;
}
const ST_ALIAS = { appearance: "general", "keeps-house": "apps", repairs: "apps", people: "team", about: "account" };
function settingsPage(sub) {
  sub = ST_ALIAS[sub] || sub;
  const rows = stRows(), row = rows.find((r) => r[0] === sub), sp = SP(), owner = canOwn();
  if (!row) return frame("settings", `<div class="kf-scol">${head("Settings")}<div class="st-list st-root">${rows.map(([k, ic, t, d]) => `<a class="st-row st-row2" href="#/settings/${k}"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI[ic]}</svg><span class="st-row-t"><b>${t}</b><small>${esc(d)}</small></span></a>`).join("")}</div></div>`);
  const old = {
    sources: `<div class="st-list" style="max-width:610px"><a class="st-row st-row2" href="#/import"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.import}</svg><span class="st-row-t"><b>CSV import</b><small>One row per month: rent, expenses by category, occupancy</small></span></a>
      <a class="st-row st-row2" href="#/buildings"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.bldg}</svg><span class="st-row-t"><b>Manual entry</b><small>On each building's Expenses tab: add or fix a month</small></span></a></div>
      <p class="help" style="margin-top:10px;max-width:610px">Building totals only. A field left empty means not recorded and is never counted as zero.</p>`,
    "keeps-house": `<div class="tile" style="max-width:610px"><div class="kv"><span class="k"><b>Keeps House</b><small>Read only. Each night it copies building totals by month: rent collected, utilities, property taxes, the management fee and laundry income. No tenant names or details.</small></span><span class="v" data-khstate>${kc("Checking…", "mute")}</span></div>
      <div class="kv" data-khmsg hidden><span class="k"><small></small></span></div>
      ${D.last_sync ? `<div class="kv"><span class="k"><b>Last sync</b><small>${esc(fmtDate(D.last_sync.ran_at))} · ${esc(D.last_sync.summary)}</small></span><span class="v">${kc(D.last_sync.ok ? "OK" : "Failed", D.last_sync.ok ? "ok" : "bad")}</span></div>` : ""}
      <div class="actions" style="margin-top:12px">${D.kh_connected ? `<button class="t-btn kf-natural" type="button" data-khsync>Sync now</button>` : ""}<a class="t-btn" href="${esc((D.kh_url || "https://app.keepshouse.com") + "/settings.html#apps")}" target="_blank" rel="noopener">Turn it on or off in Keeps House</a></div></div>
      <p class="help" style="margin-top:10px;max-width:610px">The building's owner turns the connection on in Keeps House, under Settings › Connected apps, and can turn it off there at any time. Rules: a month's utilities count only when the electric, gas and water bills are all in. Insurance isn't copied: one financed premium is listed under several buildings, so it can't be split. A month you entered by hand keeps your values.</p>`,
    repairs: `<div class="tile" style="max-width:610px"><div class="kv"><span class="k"><b>${api.DEMO ? "Harbor Lane Builders (SAMPLE)" : "Repairs app"}</b><small>Read only. Each night it reads the repairs app's expenses billed to this fund and adds them to each building's repairs, by the job's address. A month with no record stays empty; it never counts as $0.</small></span><span class="v">${kc(D.repairs_connected ? "Connected" : "Not connected", D.repairs_connected ? "ok" : "mute")}</span></div>
      ${D.repairs_last ? `<div class="kv"><span class="k"><b>Last sync</b><small>${esc(fmtDate(D.repairs_last.ran_at))} · ${esc(D.repairs_last.summary)}</small></span><span class="v">${kc(D.repairs_last.ok ? "OK" : "Failed", D.repairs_last.ok ? "ok" : "bad")}</span></div>` : ""}
      ${(() => { let u = []; try { u = JSON.parse((D.settings || {}).repairs_unmatched || "[]"); } catch {} return u.length ? `<div class="kv"><span class="k"><b>Not in a fund</b><small>${u.slice(0, 8).map((x) => `${esc(x.address)} · ${esc(fmtDate(x.date))} · ${money(x.amount)}`).join("<br>")}</small></span></div>` : ""; })()}
      ${D.repairs_connected ? `<div class="actions" style="margin-top:12px"><button class="t-btn kf-natural" type="button" data-rsync>Sync now</button></div>` : ""}</div>`,
    appearance: `<div class="tile st-appear" style="max-width:360px"><div class="kd-seg kf-appear" role="radiogroup" aria-label="Appearance">${["auto", "light", "dark"].map((a) => `<button type="button" role="radio" data-appearance="${a}" aria-checked="${appearance() === a}">${a[0].toUpperCase() + a.slice(1)}</button>`).join("")}</div></div><p class="help" style="margin-top:10px">Auto follows your phone or computer. Saved on this device.</p>`,
    notices: (() => { let v = {}; try { v = JSON.parse((D.settings || {}).call_notices_approved || "{}"); } catch {} return `<div class="tile" style="max-width:610px"><div class="kv"><span class="k"><b>Notice template</b><small>${v.approved ? `Marked approved by ${esc(v.by || "")} on ${esc(fmtDate(v.at || ""))}.` : "Attorney review is pending. Capital request notices can be drafted but not sent."}</small></span><span class="v">${kc(v.approved ? "Approved" : "Pending", v.approved ? "ok" : "due")}</span></div>
      <div class="actions" style="margin-top:12px"><button class="kf-btn" type="button" data-notices="${v.approved ? "0" : "1"}">${v.approved ? "Mark as not approved" : "The attorney approved the template"}</button></div></div>
      <p class="help" style="margin-top:10px;max-width:610px">Press this only after the attorney has reviewed the notice text. Each notice still goes only when you press its Send.</p>`; })(),
    about: `<div class="tile" style="max-width:610px"><p style="margin:0 0 8px">Keeps Tally tracks each building's pro forma next to what it really does. The sister app to Keeps House.</p><p class="help">Pre-tax only. It tracks and reports. It stores the tax documents you upload, like the K-1s your CPA prepares, but it doesn't make them. Nothing here is investment advice.</p></div>`,
    people: peopleBody(),
    accounts: accountsBody(),
  };
  const c = sp.company, logoUrl = c.logo ? (api.DEMO ? "" : `/api/settings/logo?v=${encodeURIComponent(c.logo)}`) : "";
  const page = {
    general: () => card("Your company", owner
        ? `<div class="kf-logo-row"><span class="kf-logo-box">${logoUrl ? `<img src="${esc(logoUrl)}" alt="Logo of ${esc(c.name)}">` : HOUSE}</span><div class="actions"><label class="t-btn kf-natural">${logoUrl ? "Change logo" : "Add a logo"}<input type="file" accept="image/png,image/jpeg" data-logo hidden></label>${logoUrl ? `<button type="button" class="t-btn kf-natural" data-logo-del>Remove</button>` : ""}</div></div>
          <form class="fgrid" data-sf="company">${c.name_here ? fieldIn("Company name", "name", c.name, 'maxlength="80" required') : `<div style="grid-column:1/-1">${kvRow(esc(c.name || "Your company"), "The company's name comes from Keeps Watch. Change it there.")}</div>`}${fieldIn("Phone", "phone", c.phone, `type="tel" maxlength="40" autocomplete="off"${S.private ? ' class="pv-in"' : ""}`)}${fieldIn("Public email", "email", c.email, `type="email" maxlength="200" autocomplete="off"${S.private ? ' class="pv-in"' : ""}`)}${fieldIn("Mailing address", "address", c.address, 'maxlength="300" autocomplete="off"')}<div style="grid-column:1/-1">${saveBar}</div></form>`
        : kvRow(esc(c.name || "Your company"), [c.phone, c.email, c.address].filter(Boolean).map(esc).join(" · ") || "No contact details yet"),
        "Used on what you send investors, like capital request notices. Investors don't see your phone or address in the portal.")
      + card("Appearance", `<div class="kd-seg kf-appear" role="radiogroup" aria-label="Appearance">${["auto", "light", "dark"].map((a) => `<button type="button" role="radio" data-appearance="${a}" aria-checked="${appearance() === a}">${a[0].toUpperCase() + a.slice(1)}</button>`).join("")}</div>`, "Auto follows your phone or computer. Saved on this device.")
      + card("Privacy", `<label class="st-sw-row"><span>Hide money and contact details on this screen</span><input type="checkbox" class="st-sw" role="switch" data-sw-private${S.private ? " checked" : ""}></label>`, "Shows dots in place of amounts, emails and phone numbers when someone can see your screen. Saved on this device."),
    communication: () => card("Email", kvRow("Email from Keeps Tally", sp.email.on ? `Sent by ${esc(sp.email.name)}, ${esc(sp.email.address)}` : "Off. The Keeps team turns it on. Write to hello@keepstally.com.", kc(sp.email.on ? "On" : "Off", sp.email.on ? "ok" : "mute")), "The sender is set for Keeps Tally, so investors always see the same name.")
      + card("What Keeps Tally sends", kvRow("Sign-in codes", "To an investor who signs in to the portal.") + kvRow("Invites", "To a person you add to the team.") + kvRow("Capital request notices and investor emails", "Only the ones you write, and only when you press Send."), "Nothing goes to an investor on its own."),
    funds: () => card("Each fund's own terms", (D.funds || []).length ? (D.funds || []).map((f) => `<a class="st-row st-row2" href="#/fund/${esc(f.id)}/waterfall"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.funds}</svg><span class="st-row-t"><b>${esc(f.name)}</b><small>${savedTerms(f.id) ? `Terms set · ${plural(fundCls(f.id).length, "class", "classes")}` : "Terms not set yet"}</small></span></a>`).join("") : `<p class="td-empty">No funds yet.</p>`, "Classes, steps, unit price and fiscal year end are set on each fund's Waterfall tab."),
    sources: () => old.sources, notices: () => old.notices,
    taxdocs: () => owner ? k1Card(sp) : kvRow("Tax documents", "Only an Owner adds K-1s."),
    portal: () => card("Investor portal", kvRow("Investors sign in with an emailed code", sp.portal.allowed ? `${plural(sp.portal.investors_on || 0, "investor")} turned on${sp.portal.host ? ` · ${esc(sp.portal.host)}` : ""}` : "Off. The Keeps team turns it on for your company. Write to hello@keepstally.com.", kc(sp.portal.allowed ? "On" : "Off", sp.portal.allowed ? "ok" : "mute")) + `<div class="actions" style="margin-top:12px"><a class="t-btn kf-natural" href="#/funds">Turn it on per investor, on each investor's page</a></div>`, "Investors see only their own records. Nothing shows to an investor until you turn it on for them."),
    apps: () => card("Keeps House", old["keeps-house"]) + card("Repairs", old.repairs),
    plan: () => card("Your plan", sp.plan.state === "none" ? kvRow("No bill", "Your company gets no bill. There is nothing to pay.") : kvRow("Keeps Tally", "Your plan, card and bills are in Keeps Watch.") + (owner ? `<div class="actions" style="margin-top:12px"><a class="t-btn kf-natural" href="${esc(sp.plan.url)}" target="_blank" rel="noopener">Plan and billing in Keeps Watch</a></div>` : "")),
    team: () => peopleBody(),
    account: () => card("About you", owner ? `<form class="fgrid" data-sf="me">${fieldIn("Your name", "name", sp.me.name, 'maxlength="80" autocomplete="name"')}<div style="grid-column:1/-1">${saveBar}</div></form>` : kvRow(esc(sp.me.name || "Your name is not set"), "Look only: an Owner can change names."), `You sign in as ${esc(sp.me.email || D.session?.email || "")}.`)
      + card("Sign-in", `<div class="actions"><a class="t-btn kf-natural" href="https://account.keepswatch.com" target="_blank" rel="noopener">Your devices in Keeps Watch</a><button type="button" class="t-btn kf-natural" data-signout>Sign out</button></div>`, "To change the email you sign in with, write to hello@keepstally.com.")
      + (owner ? card("Your data", `<p style="margin:0">Download every fund, building, investor, capital entry, loan, note and setting in this account as one file.</p><div class="actions" style="margin-top:12px">${api.DEMO ? `<button type="button" class="t-btn kf-natural" data-nodownload>Spreadsheets (CSV, zip)</button><button type="button" class="t-btn kf-natural" data-nodownload>One file (JSON)</button>` : `<a class="t-btn kf-natural" href="/api/export?format=csv" download>Spreadsheets (CSV, zip)</a><a class="t-btn kf-natural" href="/api/export" download>One file (JSON)</a>`}</div>`, "Spreadsheets: one CSV file per table, for Excel or Google Sheets. JSON: the same data in one file, for moving to another app. Files you uploaded stay in storage; the download lists them.") : "")
      + (owner && D.first_run_on ? card("Getting started", `<p style="margin:0">The three first steps: your fund and its buildings, your first investor and contribution, and your team.</p><div class="actions" style="margin-top:12px"><button type="button" class="t-btn kf-natural" data-fr-reset>Show the steps on Home</button></div>`) : "")
      + card("About this app", `<p style="margin:0 0 8px">Keeps Tally tracks each building's pro forma next to what it really does. The sister app to Keeps House.</p><p class="help" style="margin:0">Pre-tax only. It tracks and reports. It stores the tax documents you upload, like the K-1s your CPA prepares, but it doesn't make them. Nothing here is investment advice.</p>`)
      + (owner && !c.name_here ? card("Close company", `<p style="margin:0 0 12px">Download your records first, above. Staff pages and your investors' portal close at once. We delete the company's records within 30 days. Backups can keep them up to 30 more days.</p>
        <div class="fgrid"><div class="field" style="grid-column:1/-1"><label for="sf-close">Type the company's name to confirm</label><div class="inp"><input id="sf-close" data-close-name autocomplete="off"></div></div></div><p class="err" data-close-err hidden></p>
        <div class="actions"><button class="kf-hold" type="button" data-close-go><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">Hold to close company</span></button></div>`) : ""),
    accounts: () => accountsBody(),
  }[sub]();
  frame("settings", `<div class="kf-scol">${head(row[2], "", ["#/settings", "Settings"], sub === "team" && canOwn() ? `<button class="t-btn" type="button" data-invite-open${S.inviting ? " hidden" : ""}>${PW.invite}</button>` : sub === "accounts" ? `<button class="t-btn" type="button" data-acct-open${S.newAcct ? " hidden" : ""}>${AW.new}</button>` : "")}<div class="kf-scards">${page}</div></div>`);
  if (sub === "taxdocs" && owner) wireK1();
  if (sub === "account") wireFirstRun();
  if (sub === "team") wirePeople();
  if (sub === "accounts") wireAccounts();
  document.querySelectorAll(".kf-scards [data-signout]").forEach((b) => b.addEventListener("click", signOut));
  const saved = (n) => { const el = document.querySelectorAll("form[data-sf]")[n]?.querySelector("[data-saved]"); if (el) { el.textContent = "Saved"; setTimeout(() => { el.textContent = ""; }, 4000); } };
  document.querySelectorAll("form[data-sf]").forEach((f, n) => f.addEventListener("submit", async (e) => {
    e.preventDefault(); const b = f.querySelector("button[type=submit]"); b.disabled = true;
    const v = Object.fromEntries(new FormData(f));
    try { await (f.dataset.sf === "company" ? api.saveCompany(v) : api.saveMe(v)); if (!api.DEMO) await reload(); render(true); saved(n); }
    catch (x) { b.disabled = false; toast(x.message); }
  }));
  $("[data-logo]")?.addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { const blob = await redrawImage(file); await api.saveLogo(blob); if (!api.DEMO) await reload(); toast("Logo saved"); render(true); } catch (x) { toast(x.message); }
  });
  $("[data-logo-del]")?.addEventListener("click", async () => { try { await api.deleteLogo(); if (!api.DEMO) await reload(); toast("Logo removed"); render(true); } catch (x) { toast(x.message); } });
  $("[data-sw-private]")?.addEventListener("change", (e) => { S.private = e.target.checked; try { localStorage.setItem("keepsfunds.private", S.private ? "1" : ""); } catch {} render(true); });
  holdToConfirm($("[data-close-go]"), async () => { const err = $("[data-close-err]"); err.hidden = true;
    try { await api.closeAccount($("[data-close-name]").value); location.reload(); } catch (x) { err.textContent = x.message; err.hidden = false; $("[data-close-go]").classList.remove("done"); } });
  document.querySelectorAll("[data-nodownload]").forEach((b) => b.addEventListener("click", () => toast("Demo: nothing to download")));
  $("[data-notices]")?.addEventListener("click", async (e) => { try { await withProgress(e.currentTarget, () => api.setNoticesApproved(e.currentTarget.dataset.notices === "1")); if (!api.DEMO) await reload(); render(true); } catch (x) { toast(x.message); } });
  if (sub === "apps" && !api.DEMO) fetch("/api/keeps-house/status", { credentials: "same-origin" }).then((r) => r.json()).then((st) => {
    const el = $("[data-khstate]"); if (!el) return;
    el.innerHTML = st.ok ? kc("Connected", "ok") : st.database_fallback ? kc("Old database link", "due") : kc("Not connected", "mute");
    const m = $("[data-khmsg]"); const t = st.ok ? `Through the Keeps House API · ${st.buildings} buildings shared` : st.database_fallback ? "Still on the old direct database link. It moves to the Keeps House API once a key is saved." : st.message;
    if (m && t) { m.hidden = false; m.querySelector("small").textContent = t; }
  }).catch(() => {});
  if (sub === "apps" && api.DEMO) { const el = $("[data-khstate]"); if (el) el.innerHTML = kc("Not connected", "mute"); }
  $("[data-rsync]")?.addEventListener("click", async (e) => { try { const r = await withProgress(e.currentTarget, () => api.syncRepairs()); if (!api.DEMO) await reload(); toast(r.demo ? "Demo: nothing synced" : "Repairs synced"); render(true); } catch (x) { toast(x.message); } });
  $("[data-khsync]")?.addEventListener("click", async (e) => { try { const r = await withProgress(e.currentTarget, () => api.syncKeepsHouse()); if (!api.DEMO) await reload(); toast(r.demo ? "Demo: nothing synced" : "Synced from Keeps House"); render(true); } catch (x) { toast(x.message); } });
  document.querySelectorAll("[data-appearance]").forEach((btn) => btn.addEventListener("click", () => {
    const a = btn.dataset.appearance;
    try { localStorage.setItem("keepsfunds.appearance", a); } catch (e) {}
    if (a === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", a);
    document.querySelectorAll("[data-appearance]").forEach((x) => x.setAttribute("aria-checked", String(x === btn)));
    glideAll();
  }));
}
// The logo is drawn again in the browser, so no place or camera data in the file is sent. Longest side 512 px.
function redrawImage(file) {
  return new Promise((res, rej) => {
    if (!/^image\/(png|jpeg)$/.test(file.type)) return rej(new Error("Use a PNG or JPG."));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 512 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read that picture."))), "image/png"); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Couldn't read that picture.")); };
    img.src = url;
  });
}
function appearance() { try { return localStorage.getItem("keepsfunds.appearance") || "light"; } catch (e) { return "light"; } }
function morePage() {
  frame("more", `${head("More")}<div class="st-list st-root" style="max-width:610px">
    <a class="st-row st-row2" href="#/import"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.import}</svg><span class="st-row-t"><b>Import actuals</b><small>CSV, one row per month</small></span></a>
    <a class="st-row st-row2" href="#/settings"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.gear}</svg><span class="st-row-t"><b>Settings</b><small>Appearance, actuals sources, Keeps House, About</small></span></a>
    <button type="button" class="st-row st-row2" data-kh-eye style="width:100%;background:none;border-left:0;border-right:0;border-bottom:0;text-align:left;font:inherit;cursor:pointer">${S.private ? '<svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>' : '<svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'}<span class="st-row-t"><b>Privacy</b><small>${S.private ? "On: money is hidden on this device" : "Off"}</small></span></button></div>
    ${signedInByCode() ? `<div class="st-list st-root kf-signout" style="max-width:610px;margin-top:24px"><button type="button" class="st-row st-row2" data-signout style="width:100%;background:none;border:0;text-align:left;font:inherit;cursor:pointer"><svg class="st-row-i" viewBox="0 0 24 24" aria-hidden="true">${NI.signout}</svg><span class="st-row-t"><b>Sign out</b><small>${esc(D.session.email)}</small></span></button></div>` : ""}`);
}
function ownersOnly() { frame("", `${head("This page is for Owners.", "")}<div class="actions"><a class="t-btn" href="#/">Go to the fund</a></div>`); }
// Viewers: no write control is ever shown, even though the server refuses their writes. Runs after every render.
const WRITE_SEL = [".td-btn[href^='#/import']", "a[href^='#/import']", "a[href^='#/new']", "a[href$='/edit']", "a.t-btn[href$='/assumptions']", ".kf-btn:not([data-print])", ".kf-hold", ".filebtn", "[data-del]", "[data-addunit]", "[data-loanedit]", "[data-loanadd]", "[data-invadd-btn]", "[data-rsync]", "[data-khsync]", "[data-invite-open]", "[data-acct-open]", "[data-send]", "[data-sendinv]", "[data-cancelinv]", "[data-remove]", "[data-callopen]", "[data-calldel]", "[data-profedit]", "form[data-log]", "[data-signup]", "form[data-signform]"].join(", ");
function scrubViewer() {
  if (!D || !viewOnly()) return;
  const canBal = (D.session?.perms || []).includes("loan_balances");   // the one write a Viewer can be given
  document.querySelectorAll(`#app ${WRITE_SEL.split(", ").join(", #app ")}`).forEach((el) => { if (canBal && el.closest("form[data-loanbal]")) return; const box = el.closest(".actions, .kf-acts"); el.remove(); if (box && !box.querySelector("a, button, input")) box.remove(); });
  if (!canBal) document.querySelectorAll("#app [data-loanbalbtn]").forEach((el) => el.remove());
}
function notFound() { frame("", `${head("This page isn't here.", "")}<div class="actions"><a class="t-btn" href="#/">Go to the fund</a></div>`); }

function summaryTab(b, pf, acts, k) {
  const m = pf.metrics, s = pf.stabilized, c = pf.current, p = pf.plan;
  const pay = monthlyPayment(p.loan.amount, p.loan.rate, p.loan.amort_years);
  const pair = (label, a, b2, small) => `<div class="kv"><span class="k">${label}${small ? `<small>${small}</small>` : ""}</span><span class="pair"><span class="num">${a}</span><span class="num v">${b2}</span></span></div>`;
  return `${PUB ? "" : `<section class="kf-sec"><div class="kf-sec-h"><h2>Returns</h2><span class="aside">Pre-tax, ${p.hold_years}-year hold</span></div>
    <div class="ks">${ksTile({ label: "IRR", value: pct(m.irr), sub: "Planned", icon: "noi" })}${ksTile({ label: "Equity multiple", value: mult(m.equity_multiple), sub: "Cash back per $1 in", icon: "yield" })}${ksTile({ label: "Cash-on-cash", value: pct(m.cash_on_cash), sub: "Stabilized year", icon: "cost" })}${ksTile({ label: "Total profit", value: money(m.profit), sub: "Cash flow and sale", icon: "value" })}</div>
</section>`}
  <div class="grid2">
    <section class="kf-sec"><div class="kf-sec-h"><h2>Acquisition</h2></div><div class="tile">
      ${(() => { const paid = fin(b.purchase_price) ? +b.purchase_price : b.plan?.purchase?.price, into = fin(b.contributed_value), fn = fundOf(b.fund_id)?.name || "the fund";
        return `<div class="kv"><span class="k">Bought for${b.acquired_on ? `<small>${fmtDate(b.acquired_on)}</small>` : ""}</span><span class="v">${money(paid)}</span></div>
        ${into ? `<div class="kv"><span class="k">Contributed to ${esc(fn)}${b.contributed_on ? `<small>${fmtDate(b.contributed_on)}</small>` : ""}</span><span class="v">${money(b.contributed_value)}</span></div>` : `<div class="kv"><span class="k">Closing costs</span><span class="v">${money(p.purchase.closing_costs)}</span></div>`}`; })()}
      <div class="kv"><span class="k">Renovation<small>Plan year ${p.purchase.renovation_year}</small></span><span class="v">${money(p.purchase.renovation)}</span></div>
      <div class="kv total"><span class="k">All-in cost, planned</span><span class="v">${money(m.total_cost)}</span></div>
      ${m.debt_source === "loans" ? `<div class="kv"><span class="k">Loans<small>${loansOf(b.id).filter(loanActive).length} recorded · ${money2(loansOf(b.id).filter(loanActive).reduce((t, l) => t + (loanMonthly(l) || 0), 0))}/mo</small></span><span class="v">${money(loansOf(b.id).filter(loanActive).reduce((t, l) => t + (+l.balance || 0), 0))}</span></div>` : p.loan.amount ? `<div class="kv"><span class="k">Loan<small>${pct(p.loan.rate, 2)}, ${p.loan.amort_years} years${p.loan.io_years ? `, ${p.loan.io_years} interest-only` : ""} · ${money2(pay)}/mo</small></span><span class="v">${money(p.loan.amount)}</span></div>` : `<div class="kv"><span class="k">Loan</span><span class="v">All cash</span></div>`}
    </div></section>
    <section class="kf-sec"><div class="kf-sec-h"><h2>Money in</h2></div><div class="tile">
      <div class="kv"><span class="k">Equity at purchase<small>Price and closing, less ${m.debt_source === "loans" ? "loans taken at purchase" : "the loan"}</small></span><span class="v">${money(m.equity)}</span></div>
      <div class="kv"><span class="k">Renovation spent so far<small>Capex entered in monthly actuals</small></span><span class="v">${money(k.capex_spent)}</span></div>
      <div class="kv total"><span class="k">Cost basis</span><span class="v">${k.bought ? money(k.cost_basis) : "Not bought yet"}</span></div>
      <div class="kv"><span class="k">Capital still needed<small>Planned renovation not yet spent</small></span><span class="v">${money(k.capital_needed)}</span></div>
    </div></section>
  </div>
  <section class="kf-sec"><div class="kf-sec-h"><h2>Current and stabilized</h2><span class="aside">Stabilized is plan year ${m.stabilized_year}, ${s.calendar}</span></div><div class="tile">
    <div class="kvh"><span>Current</span><span>Stabilized</span></div>
    ${pair("Gross rent", money(c.gross_rent), money(s.gross_rent))}
    ${pair("Rent after vacancy", money(c.egi), money(s.egi), `${pct(p.a.vacancy)} vacancy`)}
    ${pair("Operating expenses", money(c.opex), money(s.opex))}
    ${pair("<b>NOI</b>", money(c.noi), money(s.noi))}
    ${PUB ? "" : pair("Cap rate on price", pct(m.current_cap), pct(p.purchase.price ? s.noi / p.purchase.price : null))}
    ${pair("Debt service", money(pf.year1.debt_service), money(s.debt_service))}
    ${pair("<b>Cash flow</b>", money(c.noi - pf.year1.debt_service), money(s.cash_flow))}
  </div></section>
`;
}

// Expenses: owner-paid costs by month, plan vs actual (replaces the sheet's Owners Paid tab), plus rent and occupancy.
const EXP_PLAN = { taxes: "taxes", insurance: "insurance", utilities: "utilities", management: "management", repairs: "maintenance", other: "other" };
function expensesTab(b, pf, acts) {
  const years = [...new Set(acts.map((a) => +a.month.slice(0, 4)))].sort();
  if (!years.includes(thisYear) && (!pf || pf.years.some((y) => y.calendar === thisYear))) years.push(thisYear);
  const Y = years.includes(S.expYear) ? S.expYear : years[years.length - 1];
  const byM = new Map(acts.map((a) => [a.month, a]));
  const ms = Array.from({ length: 12 }, (_, i) => `${Y}-${String(i + 1).padStart(2, "0")}`);
  const pm = pf ? planMonth(pf, `${Y}-01`) : null;
  const rowFor = (label, key, planKey, { goodUp = false, sumRow = false } = {}) => {
    const vals = ms.map((m) => byM.get(m)?.[key]);
    const rec = vals.filter((v) => v !== undefined && v !== null && v !== "");
    const act = rec.length ? rec.reduce((s, v) => s + +v, 0) : null;
    const plan = pm && planKey ? pm[planKey] * rec.length : null;
    return `<tr${sumRow ? ' class="sum"' : ""}><td class="stick l">${label}</td>${vals.map((v) => `<td>${v === undefined || v === null || v === "" ? '<span class="mute">·</span>' : money(v)}</td>`).join("")}<td>${money(act)}</td><td>${rec.length && fin(plan) ? money(plan) : "—"}</td><td>${rec.length && fin(plan) ? gap(act - plan, goodUp) : "—"}</td></tr>`;
  };
  const totalRow = (() => {
    const vals = ms.map((m) => { const r = byM.get(m); if (!r) return null; const ks = ACTUAL_EXPENSES.filter((k) => fin(r[k])); return ks.length ? ks.reduce((s, k) => s + +r[k], 0) : null; });
    const n = vals.filter(fin).length, act = n ? vals.filter(fin).reduce((s, v) => s + v, 0) : null, plan = pm ? pm.opex * n : null;
    return `<tr class="sum"><td class="stick l">Total expenses</td>${vals.map((v) => `<td>${fin(v) ? money(v) : '<span class="mute">·</span>'}</td>`).join("")}<td>${money(act)}</td><td>${n && fin(plan) ? money(plan) : "—"}</td><td>${n && fin(plan) ? gap(act - plan, false) : "—"}</td></tr>`;
  })();
  const occ = ms.map((m) => { const r = byM.get(m); return r && fin(r.units_leased) && fin(r.units_total) ? `${r.units_leased}/${r.units_total}` : '<span class="mute">·</span>'; });
  const pills = `<div class="kd-seg" role="group" aria-label="Year">${years.map((y) => `<button type="button" data-ey="${y}" aria-pressed="${y === Y}">${y}</button>`).join("")}</div>`;
  const grid = `
  <div class="tile"><div class="tscroll fade"><table class="t dense"><thead><tr><th class="stick">${Y}</th>${ms.map((m) => `<th>${byM.has(m) ? `<a href="#" data-month="${m}" aria-label="Edit ${monthName(m)}">${MONTHS[+m.slice(5) - 1]}</a>` : MONTHS[+m.slice(5) - 1]}</th>`).join("")}<th>Actual</th><th>Plan</th><th>Gap</th></tr></thead><tbody>
    <tr class="grp"><td class="stick l">Owner-paid expenses</td><td colspan="15"></td></tr>
    ${ACTUAL_EXPENSES.map((k) => rowFor(ACTUAL_LABELS[k], k, EXP_PLAN[k])).join("")}${totalRow}
    <tr class="grp"><td class="stick l">Rent and occupancy</td><td colspan="15"></td></tr>
    ${rowFor("Rent charged", "rent_charged", null)}${rowFor("Rent collected", "rent_collected", "egi", { goodUp: true })}${rowFor("Other income", "other_income", null)}
    <tr><td class="stick l">Units leased</td>${occ.map((o) => `<td>${o}</td>`).join("")}<td></td><td></td><td></td></tr>
    <tr class="grp"><td class="stick l">Below NOI</td><td colspan="15"></td></tr>
    ${rowFor("Debt service", "debt_service", "debt_service")}${rowFor("Capex", "capex", null)}
  </tbody></table></div></div>
  <p class="help" style="margin:0">Plan is the pro forma year ÷ 12. A dot means not recorded. Tap a month to fix it.</p>`;
  return actualsTab(b, pf, acts, true, acts.length ? pills : "") + (acts.length ? grid : "");
}
function wireExpenses(b) {
  document.querySelectorAll("[data-ey]").forEach((x) => x.addEventListener("click", () => { S.expYear = +x.dataset.ey; render(true); }));
  wireActuals(b);
}

function cashTab(b, pf, acts) {
  const pva = planVsActual(pf, acts);
  const anyAct = pva.some((r) => r.actual);
  const show = anyAct && S.view === "both";
  const ys = pf.years, N = ys.length;
  const cell = (v, neg) => `<td>${fin(v) ? (neg && v ? "−" + money(v) : money(v)) : "—"}</td>`;
  const line = (label, key, { neg = false, sum = false, total = true } = {}) =>
    `<tr${sum ? ' class="sum"' : ""}><td class="stick l">${label}</td><td></td>${ys.map((y) => cell(y[key], neg)).join("")}${total ? cell(pf.totals[key] ?? ys.reduce((s, y) => s + (y[key] || 0), 0), neg) : "<td></td>"}</tr>`;
  const actLine = (label, pick) => !show ? "" : `<tr class="act"><td class="stick l">${label}</td><td></td>${pva.map((r) => `<td>${r.actual && fin(pick(r.actual)) ? money(pick(r.actual)) + (r.actual.partial ? "*" : "") : ""}</td>`).join("")}<td></td></tr>`;
  const gapLine = (key, goodUp = true) => !show ? "" : `<tr class="gap"><td class="stick l">Gap</td><td></td>${pva.map((r) => `<td>${r.var && fin(r.var[key]) ? gap(r.var[key], goodUp) : ""}</td>`).join("")}<td></td></tr>`;
  const grp = (t) => `<tr class="grp"><td class="stick l">${t}</td><td colspan="${N + 2}"></td></tr>`;
  const flows = pf.flows;
  return `<div class="kf-bar">${anyAct ? `<div class="kd-seg" role="group" aria-label="Show"><button type="button" data-view="plan" aria-pressed="${!show}">Plan</button><button type="button" data-view="both" aria-pressed="${show}">Plan and actual</button></div>` : ""}<div class="actions"><button class="t-btn" type="button" data-export>${ico("import").replace("<svg", '<svg width="18" height="18"')}Export CSV</button></div></div>
  <div class="tile"><div class="tscroll fade"><table class="t"><thead><tr><th class="stick">Pre-tax, per year</th><th>Year 0<br>Purchase</th>${ys.map((y) => `<th>Year ${y.year}<br>${y.calendar}</th>`).join("")}<th>Total</th></tr></thead><tbody>
    ${grp("Revenue")}${line("Gross rent", "gross_rent")}${line("Vacancy", "vacancy", { neg: true })}${line("Rent collected", "egi", { sum: true })}
    ${actLine("Actual", (a) => a.rent_collected)}${gapLine("egi")}
    ${grp("Operating expenses")}${line("Property taxes", "taxes")}${line("Insurance", "insurance")}${line("Utilities", "utilities")}${line("Other", "other")}${line("Property management", "management")}${line("Maintenance", "maintenance")}
    ${line("Total operating expenses", "opex", { sum: true })}${actLine("Actual", (a) => a.opex)}${gapLine("opex", false)}
    ${grp("Net operating income")}${line("NOI", "noi", { sum: true })}${actLine("Actual", (a) => a.noi)}${gapLine("noi")}
    ${grp("Below NOI")}${line("Debt service", "debt_service", { neg: true })}${actLine("Actual", (a) => a.debt_service)}
    ${line("Capex reserve", "capex_reserve", { neg: true })}${line("Renovation", "renovation", { neg: true })}${ys.some((y) => y.loan_proceeds) ? line("Loan proceeds (after purchase)", "loan_proceeds") : ""}
    ${line("Cash flow", "cash_flow", { sum: true })}${actLine("Actual", (a) => a.cash_flow)}${gapLine("cash_flow")}
    ${PUB ? "" : `${grp("Cash to equity")}
    <tr><td class="stick l">Net sale proceeds</td><td></td>${ys.map((y, i) => `<td>${i === N - 1 ? money(pf.exit.net_proceeds) : ""}</td>`).join("")}<td>${money(pf.exit.net_proceeds)}</td></tr>
    <tr class="sum"><td class="stick l">Cash to equity</td>${flows.map((f) => `<td>${money(f)}</td>`).join("")}<td>${money(pf.metrics.profit)}</td></tr>`}
  </tbody></table></div></div>
  ${show ? `<p class="help" style="margin:0">* Partial year: no gap shown.</p>` : ""}`;
}

function exitTab(b, pf) {
  const e = pf.exit, p = pf.plan, m = pf.metrics;
  const during = pf.years.reduce((s, y) => s + y.cash_flow, 0);
  return `<div class="grid2">
    <section class="kf-sec"><div class="kf-sec-h"><h2>Sale</h2><span class="aside">End of year ${e.year}, ${e.calendar}</span></div><div class="tile">
      <div class="kv"><span class="k">Next year's NOI<small>Year ${e.year + 1}, the buyer's first year</small></span><span class="v">${money(e.forward_noi)}</span></div>
      <div class="kv"><span class="k">Value at ${pct(p.a.exit_cap)} cap</span><span class="v">${money(e.cap_value)}</span></div>
      <div class="kv"><span class="k">Price grown ${pct(p.a.appreciation)} a year</span><span class="v">${money(e.appreciated_value)}</span></div>
      <div class="kv total"><span class="k">Sale price<small>${e.method === "higher" ? "The higher of the two" : "Cap rate value"}</small></span><span class="v">${money(e.sale_price)}</span></div>
      <div class="kv"><span class="k">Selling costs<small>${pct(p.a.selling_costs)}</small></span><span class="v">−${money(e.selling_costs)}</span></div>
      <div class="kv"><span class="k">Loan payoff</span><span class="v">−${money(e.loan_balance)}</span></div>
      <div class="kv total"><span class="k">Net sale proceeds</span><span class="v">${money(e.net_proceeds)}</span></div></div></section>
    <section class="kf-sec"><div class="kf-sec-h"><h2>Returns</h2><span class="aside">Pre-tax</span></div><div class="tile">
      <div class="kv"><span class="k">Equity in at purchase</span><span class="v">${money(m.equity)}</span></div>
      <div class="kv"><span class="k">Cash flow during the hold<small>After debt, capex and renovation</small></span><span class="v">${money(during)}</span></div>
      <div class="kv"><span class="k">Net sale proceeds</span><span class="v">${money(e.net_proceeds)}</span></div>
      <div class="kv total"><span class="k">Total profit</span><span class="v">${money(m.profit)}</span></div>
      <div class="kv"><span class="k">Equity multiple</span><span class="v">${mult(m.equity_multiple)}</span></div>
      <div class="kv"><span class="k">IRR</span><span class="v">${pct(m.irr)}</span></div></div>
      </section>
  </div>`;
}

// ---------- actuals ----------
const ACT_FIELDS = [["rent_charged", "Rent charged"], ["rent_collected", "Rent collected"], ["other_income", "Other income (laundry, fees)"], ...ACTUAL_EXPENSES.map((k) => [k, ACTUAL_LABELS[k]]), ["debt_service", "Debt service"], ["capex", "Capex"]];
const SRC = { manual: "Manual", csv: "CSV", keeps_house: "Keeps House" };

function actualsTab(b, pf, acts, compact, lead = "") {
  const years = actualYears(acts).reverse();
  const edit = S.editMonth && S.editMonth.b === b.id ? S.editMonth : null;
  const row = edit ? acts.find((a) => a.month === edit.month) || { month: edit.month } : null;
  const expOf = (a) => ACTUAL_EXPENSES.reduce((s, k) => s + (+a[k] || 0), 0);
  const form = edit ? `<section class="kf-sec" id="actform"><div class="kf-sec-h"><h2>${edit.isNew ? "Add a month" : monthName(edit.month)}</h2></div><form class="tile form" data-act>
    <div class="fgrid"><div class="field"><label for="am">Month</label><div class="inp"><input id="am" name="month" type="month" required value="${esc(row.month || "")}"${edit.isNew ? "" : " readonly"}></div></div>
      ${ACT_FIELDS.map(([k, l]) => `<div class="field"><label for="a-${k}">${l}</label><div class="inp"><span class="u">$</span><input id="a-${k}" name="${k}" inputmode="decimal" value="${fin(row[k]) ? row[k] : ""}" placeholder="Not recorded"></div></div>`).join("")}
      <div class="field"><label for="a-ul">Units leased</label><div class="inp"><input id="a-ul" name="units_leased" inputmode="numeric" value="${fin(row.units_leased) ? row.units_leased : ""}"></div></div>
      <div class="field"><label for="a-ut">Units in building</label><div class="inp"><input id="a-ut" name="units_total" inputmode="numeric" value="${fin(row.units_total) ? row.units_total : pf ? pf.mix.totals.units : ""}"></div></div></div>
    <p class="help" style="margin:0">Leave a field empty if it wasn't recorded. Enter 0 if there was none.</p>
    <div class="err" id="aerr" role="alert"></div>
    <div class="actions"><button class="kf-btn" type="submit">Save month</button><button class="t-btn" type="button" data-cancel>Cancel</button>${edit.isNew ? "" : `<button class="kf-hold" type="button" data-del style="margin-left:auto"><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">Hold to delete</span></button>`}</div></form></section>` : "";
  return `<div class="kf-bar">${lead}<div class="actions"><button class="t-btn" type="button" data-add>${ico("plus").replace("<svg", '<svg width="18" height="18"')}Add a month</button><a class="t-btn" href="#/import?b=${esc(b.id)}">${ico("import").replace("<svg", '<svg width="18" height="18"')}Import CSV</a></div></div>
  ${form}
  ${compact ? (acts.length ? "" : `<div class="tile empty"><span class="mute">No actuals yet. Add a month by hand, or import a CSV with one row per month.</span></div>`) : years.length ? years.map((Y) => { const rows = acts.filter((a) => a.month.startsWith(String(Y.calendar))).reverse();
    return `<section class="kf-sec"><div class="kf-sec-h"><h2>${Y.calendar}</h2><span class="aside">${monthSpan(acts, Y.calendar)}${fin(Y.occupancy) ? ` · ${pct(Y.occupancy, 0)} leased` : ""}</span></div><div class="tile">
      <div class="tscroll"><table class="t cardable"><thead><tr><th>Month</th><th>Rent charged</th><th>Collected</th><th>Operating expenses</th><th>NOI</th><th>Debt service</th><th>Capex</th><th>Leased</th><th>Source</th></tr></thead><tbody>
      ${rows.map((a) => `<tr><td class="l"><a href="#" data-month="${esc(a.month)}">${monthName(a.month)}</a></td><td>${money(a.rent_charged)}</td><td>${money(a.rent_collected)}</td><td>${money(expOf(a))}</td><td>${fin(a.rent_collected) ? money(a.rent_collected - expOf(a)) : "—"}</td><td>${money(a.debt_service)}</td><td>${money(a.capex)}</td><td>${fin(a.units_leased) ? `${a.units_leased}/${a.units_total}` : "—"}</td><td><span class="kc mute">${SRC[a.source] || "Manual"}</span></td></tr>`).join("")}
      <tr class="sum"><td class="l">Total</td><td>${money(Y.rent_charged)}</td><td>${money(Y.rent_collected)}</td><td>${money(Y.opex)}</td><td>${money(Y.noi)}</td><td>${money(Y.debt_service)}</td><td>${money(Y.capex)}</td><td>${fin(Y.occupancy) ? pct(Y.occupancy, 0) : "—"}</td><td></td></tr></tbody></table></div>
      <div class="cards">${rows.map((a) => `<a class="row" href="#" data-month="${esc(a.month)}"><span class="grow"><span class="rt">${monthName(a.month)}</span><br><span class="rs">${money(expOf(a))} expenses · ${fin(a.units_leased) ? `${a.units_leased}/${a.units_total} leased` : "occupancy not recorded"} · ${SRC[a.source] || "Manual"}</span></span><span style="text-align:right"><span class="fig">${money(a.rent_collected)}</span><br><span class="rs">collected</span></span></a>`).join("")}
        <div class="kv total"><span class="k">Total</span><span class="v">${money(Y.rent_collected)} <span class="mute" style="font-weight:400;font-size:14px">collected · NOI ${money(Y.noi)}</span></span></div></div>
    </div></section>`; }).join("")
  : `<div class="tile empty"><span class="mute">No actuals yet. Add a month by hand, or import a CSV with one row per month.</span></div>`}
`;
}

function wireActuals(b) {
  $("[data-add]").addEventListener("click", () => { S.editMonth = { b: b.id, month: lastMonth, isNew: true }; render(); $("#actform")?.scrollIntoView({ block: "start" }); });
  document.querySelectorAll("[data-month]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); S.editMonth = { b: b.id, month: a.dataset.month }; render(); $("#actform")?.scrollIntoView({ block: "start" }); }));
  const f = $("[data-act]"); if (!f) return;
  $("[data-cancel]", f).addEventListener("click", () => { S.editMonth = null; render(); });
  holdToConfirm($("[data-del]", f), async () => {
    try { await api.deleteActual(b.id, S.editMonth.month); if (!api.DEMO) await reload(); S.editMonth = null; toast("Month deleted"); render(); } catch (err) { $("#aerr").textContent = err.message; }
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(f), row = { month: fd.get("month") };
    if (!/^\d{4}-\d{2}$/.test(row.month)) return ($("#aerr").textContent = "Choose a month.");
    for (const [k] of ACT_FIELDS) { const v = String(fd.get(k) || "").replace(/[$,\s]/g, ""); if (v === "") continue; if (!Number.isFinite(+v)) return ($("#aerr").textContent = `${k.replace(/_/g, " ")} isn't a number.`); row[k] = +v; }
    for (const k of ["units_leased", "units_total"]) { const v = String(fd.get(k) || "").trim(); if (v !== "") row[k] = Math.round(+v); }
    try { await api.saveActuals(b.id, [row], "manual"); if (!api.DEMO) await reload(); S.editMonth = null; toast(`${monthName(row.month)} saved`); render(); } catch (err) { $("#aerr").textContent = err.message; }
  });
}

// ---------- assumptions (the only place a plan is edited) ----------
const FIELDS = {
  plan: [["start_year", "First plan year", "int"], ["hold_years", "Hold, years", "int"]],
  purchase: [["purchase.price", "Purchase price", "money"], ["purchase.closing_costs", "Closing costs", "money"], ["purchase.renovation", "Renovation", "money"], ["purchase.renovation_year", "Renovation in plan year", "int"]],
  loan: [["loan.amount", "Loan amount", "money"], ["loan.rate", "Interest rate", "pct"], ["loan.amort_years", "Amortization, years", "int"], ["loan.io_years", "Interest-only years", "int"]],
  growth: [["a.rent_growth", "Rent growth", "pct"], ["a.tax_growth", "Tax growth", "pct"], ["a.insurance_growth", "Insurance growth", "pct"], ["a.utility_growth", "Utility growth", "pct"]],
  ops: [["a.vacancy", "Vacancy", "pct"], ["a.management", "Management, of rent collected", "pct"], ["a.maintenance", "Maintenance, of rent collected", "pct"], ["a.capex_reserve", "Capex reserve, of rent collected", "pct"], ["a.stabilized_year", "At market rent from plan year", "int"]],
  exit: [["a.exit_cap", "Exit cap rate", "pct"], ["a.value_cap", "Cap rate for the value estimate", "pct"], ["a.selling_costs", "Selling costs", "pct"], ["a.appreciation", "Appreciation, a year", "pct"]]
};
const getP = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
const setP = (o, path, v) => { const ks = path.split("."); const last = ks.pop(); ks.reduce((x, k) => (x[k] ??= {}), o)[last] = v; };
const shown = (v, kind) => (!fin(v) ? "" : kind === "pct" ? +(v * 100).toFixed(4) : v);
const field = (path, label, kind, val, { ph = "", note = "" } = {}) => `<div class="field"><label for="f-${path}">${label}</label><div class="inp">${kind === "money" ? '<span class="u">$</span>' : ""}<input id="f-${path}" data-path="${path}" data-kind="${kind}" inputmode="decimal" value="${shown(val, kind)}"${ph !== "" ? ` placeholder="${ph}"` : ""}>${kind === "pct" ? '<span class="u">%</span>' : ""}</div>${note ? `<small class="kf-fnote">${note}</small>` : ""}</div>`;

function assumptionsTab(b) {
  if (S.draftFor !== b.id) { S.draft = { ...normalize(b.plan || emptyPlan(thisYear)), a: { ...((b.plan && b.plan.a) || {}) } }; S.draftFor = b.id; S.meta = { name: b.name, address: b.address || "", status: b.status, acquired_on: b.acquired_on || "", sqft: b.sqft || "", source_label: b.source_label || "", source_url: b.source_url || "" }; }
  const d = S.draft, m = S.meta;
  const fd = { ...DEFAULT_ASSUMPTIONS, ...fundDefaults(b.fund_id) };
  const fieldFor = (p, l, k) => { const key = p.startsWith("a.") ? p.slice(2) : null;
    if (!key || !FUND_DEFAULT_KEYS.includes(key)) return field(p, l, k, key ? (d.a[key] ?? DEFAULT_ASSUMPTIONS[key]) : getP(d, p));
    const own = d.a[key] !== undefined && d.a[key] !== null && d.a[key] !== "";
    return field(p, l, k, own ? d.a[key] : null, { ph: shown(fd[key], k), note: own ? `Fund: ${shown(fd[key], k)}%` : "" }); };
  const grp = (title, key, help) => `<section class="kf-sec"><div class="kf-sec-h"><h2>${title}</h2></div><div class="tile"><div class="fgrid">${FIELDS[key].map(([p, l, k]) => fieldFor(p, l, k)).join("")}</div>${help ? `<p class="help" style="margin:12px 0 0">${help}</p>` : ""}</div></section>`;
  const imp = S.sheet && S.sheet.for === b.id ? S.sheet : null;
  const sheetTile = `<section class="kf-sec"><div class="kf-sec-h"><h2>Fill from a pro forma sheet</h2></div><div class="tile">
    <div class="actions"><label class="t-btn filebtn" for="sheet-file">Choose a sheet<input id="sheet-file" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="sr"></label><span class="mute">${imp ? esc(imp.file) : "Reads the Summary, Income & Expenses, Cash Flow, Exit Strategy and Assumptions tabs"}</span></div>
    ${imp?.error ? `<p class="err" style="margin:12px 0 0">${esc(imp.error)}</p>` : ""}
    ${imp && !imp.error ? `<p style="margin:14px 0 6px"><b>Read ${imp.read.length} values into the form below.</b> Nothing is saved until you press Save plan.</p>
      ${imp.check.length ? `<div class="lab" style="margin-top:10px">Check before saving</div><ul style="margin:6px 0 0;padding-left:18px">${imp.check.map((c) => `<li class="help" style="margin:4px 0">${esc(c)}</li>`).join("")}</ul>` : ""}
      <details class="tview" style="margin-top:10px"><summary class="link" style="display:inline-flex;align-items:center">What was read</summary><div>${imp.read.map((r) => `<div class="kv"><span class="k">${esc(r.label)}</span><span class="v">${typeof r.value === "number" && Math.abs(r.value) < 1 && r.value !== 0 ? pct(r.value, 2) : typeof r.value === "number" && /plan year|Units|Hold/.test(r.label) ? r.value : money(r.value)}</span></div>`).join("")}</div></details>` : ""}</div></section>`;
  return `<form class="form" data-plan novalidate>
    ${sheetTile}
    ${grp("Plan", "plan")}${grp("Purchase", "purchase")}${loansOf(b.id).filter(loanActive).length ? `` : grp("Loan", "loan", "Leave the loan amount at 0 for an all-cash purchase. Once a loan is recorded on the Loans tab, it replaces this.")}
    <section class="kf-sec"><div class="kf-sec-h"><h2>Unit mix</h2><span class="aside">Monthly rents</span></div><div class="tile"><div class="urows">
      ${d.units.map((u, i) => `<div class="urow">
        <div class="field"><label for="u${i}l">Unit</label><div class="inp"><input id="u${i}l" data-u="${i}" data-k="label" value="${esc(u.label)}"></div></div>
        <div class="field"><label for="u${i}k">Type</label><div class="inp"><select id="u${i}k" data-u="${i}" data-k="kind"><option value="residential"${u.kind !== "commercial" ? " selected" : ""}>Residential</option><option value="commercial"${u.kind === "commercial" ? " selected" : ""}>Commercial</option></select></div></div>
        <div class="field"><label for="u${i}b">Beds</label><div class="inp"><input id="u${i}b" data-u="${i}" data-k="beds" inputmode="numeric" value="${u.beds || ""}"></div></div>
        <div class="field"><label for="u${i}a">Baths</label><div class="inp"><input id="u${i}a" data-u="${i}" data-k="baths" inputmode="decimal" value="${u.baths || ""}"></div></div>
        <div class="field"><label for="u${i}s">Sq ft</label><div class="inp"><input id="u${i}s" data-u="${i}" data-k="sqft" inputmode="numeric" value="${u.sqft || ""}"></div></div>
        <div class="field"><label for="u${i}r">Rent today</label><div class="inp"><span class="u">$</span><input id="u${i}r" data-u="${i}" data-k="rent" inputmode="decimal" value="${u.rent || ""}" placeholder="Vacant"></div></div>
        <div class="field"><label for="u${i}m">Market rent</label><div class="inp"><span class="u">$</span><input id="u${i}m" data-u="${i}" data-k="market_rent" inputmode="decimal" value="${u.market_rent || ""}"></div></div>
        <button class="icon-btn" type="button" data-rm="${i}" aria-label="Remove unit ${esc(u.label)}">${ico("x")}</button></div>`).join("") || `<p class="mute" style="margin:0">No units yet.</p>`}
      </div><div class="actions" style="margin-top:12px"><button class="t-btn" type="button" data-addunit>${ico("plus").replace("<svg", '<svg width="18" height="18"')}Add a unit</button></div></div></section>
    <section class="kf-sec"><div class="kf-sec-h"><h2>Owner-paid expenses</h2><span class="aside">Per year, year 1</span></div><div class="tile"><div class="fgrid">
      ${EXPENSE_KEYS.map((k) => field(`expenses.${k}`, EXPENSE_LABELS[k], "money", d.expenses[k])).join("")}</div></div></section>
    ${grp("Growth", "growth")}${grp("Operations", "ops")}${grp("Exit", "exit", "Empty fields use the fund assumptions.")}
    <section class="kf-sec"><div class="kf-sec-h"><h2>Sale price</h2></div><div class="tile"><div class="kd-seg" role="radiogroup" aria-label="Sale price">
      <button type="button" data-sm="cap" aria-pressed="${d.a.sale_method !== "higher"}">Cap rate value</button><button type="button" data-sm="higher" aria-pressed="${d.a.sale_method === "higher"}">Higher of cap value or appreciated price</button></div></div></section>
    <div class="err" id="perr" role="alert"></div>
    <div class="savebar"><div class="live" aria-live="polite" id="live"></div><button class="kf-btn" type="submit">Save plan</button></div>
  </form>`;
}

function liveFigures() {
  const b = bOf(S.draftFor); const pf = proForma(S.draft, { loans: b ? loansOf(b.id) : [], acquired_on: b?.acquired_on, defaults: b ? fundDefaults(b.fund_id) : {}, entry_value: b?.contributed_value }), m = pf.metrics;
  $("#live").innerHTML = `<div><span class="lab">NOI, stabilized</span><span class="d">${money(pf.stabilized.noi)}</span></div>${PUB ? "" : `<div><span class="lab">IRR</span><span class="d">${pct(m.irr)}</span></div><div><span class="lab">Cash-on-cash</span><span class="d">${pct(m.cash_on_cash)}</span></div>`}`;
}

function wireAssumptions(b) {
  const f = $("[data-plan]");
  const num = (v) => { const s = String(v).replace(/[$,%\s]/g, ""); return s === "" ? 0 : +s; };
  f.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.path && t.dataset.path.startsWith("a.") && String(t.value).trim() === "") delete S.draft.a[t.dataset.path.slice(2)];   // empty: use the fund's
    else if (t.dataset.path) { const v = num(t.value); if (Number.isFinite(v)) setP(S.draft, t.dataset.path, t.dataset.kind === "pct" ? v / 100 : v); }
    else if (t.dataset.u) { const u = S.draft.units[+t.dataset.u]; u[t.dataset.k] = ["label", "kind"].includes(t.dataset.k) ? t.value : num(t.value); }
    else if (t.dataset.meta) S.meta[t.dataset.meta] = t.value;
    liveFigures();
  });
  f.addEventListener("change", (e) => { if (e.target.dataset.k === "kind" || e.target.dataset.meta === "status") f.dispatchEvent(new Event("input")); });
  $("#sheet-file").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const r = await readPlanFile(file);
      if (!r.plan) { S.sheet = { for: b.id, file: file.name, error: r.check[0] }; return render(true); }
      S.draft = normalize(r.plan);
      if (!S.meta.source_label) S.meta.source_label = file.name.replace(/\.xlsx?$/i, "");
      S.sheet = { for: b.id, file: file.name, read: r.read, check: r.check };
    } catch (err) { S.sheet = { for: b.id, file: file.name, error: `Couldn't read that file: ${err.message}` }; }
    render(true);
  });
  f.querySelectorAll("[data-sm]").forEach((x) => x.addEventListener("click", () => { S.draft.a.sale_method = x.dataset.sm; render(); }));
  f.querySelector("[data-addunit]").addEventListener("click", () => { const n = S.draft.units.length; S.draft.units.push({ label: String(n + 1), kind: "residential", beds: 0, baths: 0, sqft: 0, rent: 0, market_rent: 0 }); render(); $(`#u${n}l`)?.focus(); });
  f.querySelectorAll("[data-rm]").forEach((x) => x.addEventListener("click", () => { S.draft.units.splice(+x.dataset.rm, 1); render(); }));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bad = [...f.querySelectorAll("[data-path],[data-u]")].find((i) => i.dataset.k !== "label" && i.dataset.k !== "kind" && !Number.isFinite(num(i.value)));
    if (bad) { $("#perr").textContent = `${bad.closest(".field").querySelector("label").textContent} isn't a number.`; bad.focus(); return; }
    const probs = planProblems(S.draft, fundDefaults(b.fund_id)); if (probs.length) { $("#perr").innerHTML = probs.map(esc).join("<br>"); return; }
    try {
      const fdv = { ...DEFAULT_ASSUMPTIONS, ...fundDefaults(b.fund_id) };
      for (const k of FUND_DEFAULT_KEYS) if (S.draft.a[k] !== undefined && Math.abs(+S.draft.a[k] - +fdv[k]) < 1e-9) delete S.draft.a[k];
      await withProgress(e.submitter || $("button[type=submit]", f), async () => { await api.savePlan(b.id, S.draft, { source_label: S.meta.source_label, source_url: S.meta.source_url }); if (!api.DEMO) await reload(); });
      S.draftFor = null; S.sheet = null; toast("Plan saved"); location.hash = `#/b/${b.id}/summary`;
    } catch (err) { $("#perr").textContent = err.message; }
  });
  liveFigures();
}

// ---------- new building ----------
function newBuildingPage(fid) {
  if (!D.funds.length) return fundsPage();
  const fund = fundOf(fid) || D.funds[0];
  frame("buildings", `${head("Add a building", "Name it and pick its status. Its pro forma comes next.", ["#/buildings", "Buildings"])}
    <form class="tile form" data-new style="max-width:640px"><div class="fgrid">
      <div class="field"><label for="n-name">Name</label><div class="inp"><input id="n-name" name="name" required></div></div>
      <div class="field"><label for="n-fund">Fund</label><div class="inp"><select id="n-fund" name="fund_id">${D.funds.map((f) => `<option value="${esc(f.id)}"${f.id === fund?.id ? " selected" : ""}>${esc(f.name)}</option>`).join("")}</select></div></div>
      <div class="field"><label for="n-status">Status</label><div class="inp"><select id="n-status" name="status">${STATUSES.map((s) => `<option value="${s.id}"${s.id === "planning" ? " selected" : ""}>${s.label}</option>`).join("")}</select></div></div></div>
      <div class="err" id="nerr" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Add building</button></div></form>`);
  $("[data-new]").addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const name = String(fd.get("name")).trim();
    if (!name) return ($("#nerr").textContent = "Give it a name.");
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + Math.random().toString(36).slice(2, 6);
    try { const r = await api.saveBuilding({ isNew: true, id, name, fund_id: fd.get("fund_id"), status: fd.get("status"), sort: D.buildings.length + 1 }); const nid = (r && r.id) || id; if (!api.DEMO) await reload(); location.hash = `#/b/${nid}/assumptions`; }
    catch (err) { $("#nerr").textContent = err.message; }
  });
}

// ---------- CSV import ----------
const CSV_COLS = ["month", "rent_charged", "rent_collected", "other_income", ...ACTUAL_EXPENSES, "debt_service", "capex", "units_leased", "units_total"];
function parseCsv(text) {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!lines.length) return { rows: [], errors: ["The file is empty."] };
  const split = (l) => { const out = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((s) => s.trim()); };
  const hdr = split(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z_]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, ""));
  const errors = [], rows = [];
  if (!hdr.includes("month")) errors.push("The first row needs the column names, starting with month.");
  const unknown = hdr.filter((h) => h && !CSV_COLS.includes(h)); if (unknown.length) errors.push(`Ignored columns: ${unknown.join(", ")}. Tenant names and details are never imported.`);
  lines.slice(1).forEach((l, i) => {
    const cells = split(l), r = {};
    hdr.forEach((h, j) => { if (!CSV_COLS.includes(h)) return; const v = (cells[j] ?? "").replace(/[$,\s]/g, ""); if (v === "") return; r[h] = h === "month" ? v : +v; });
    if (!/^\d{4}-\d{2}$/.test(r.month || "")) { errors.push(`Row ${i + 2}: month should look like 2026-03.`); return; }
    const badK = Object.keys(r).find((k) => k !== "month" && !Number.isFinite(r[k])); if (badK) { errors.push(`Row ${i + 2}: ${badK} isn't a number.`); return; }
    rows.push(r);
  });
  return { rows, errors };
}
function importPage(params) {
  const bs = D.buildings.slice().sort((a, b) => a.name.localeCompare(b.name));
  const sel = params.get("b") || S.csv?.b || bs[0]?.id;
  const P = S.csv && S.csv.text ? parseCsv(S.csv.text) : null;
  const existing = P ? new Set(actualsOf(sel).map((a) => a.month)) : null;
  frame("settings", `${head("Import actuals", "One row per month for one building. Building totals only, no tenant details.")}
    <div class="cols"><div class="main"><form class="tile form" data-imp>
      <div class="field"><label for="i-b">Building</label><div class="inp"><select id="i-b" name="b">${bs.map((b) => `<option value="${esc(b.id)}"${b.id === sel ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select></div></div>
      <div class="field"><span class="lab">CSV file</span><div class="actions"><label class="t-btn filebtn" for="i-file">Choose a CSV<input id="i-file" type="file" accept=".csv,text/csv" class="sr"></label><span class="mute" id="i-name">${esc(S.csv?.file || "No file chosen")}</span></div></div>
      <div class="field"><label for="i-text">Or paste it</label><textarea id="i-text" class="csv" spellcheck="false" placeholder="${CSV_COLS.join(",")}">${esc(S.csv?.text || "")}</textarea></div>
      ${P ? `<div>${P.errors.map((e) => `<p class="err" style="margin:0 0 6px">${esc(e)}</p>`).join("")}<p style="margin:0"><b>${P.rows.length}</b> month${P.rows.length === 1 ? "" : "s"} ready${existing && P.rows.some((r) => existing.has(r.month)) ? `, ${P.rows.filter((r) => existing.has(r.month)).length} replace months already entered` : ""}.</p></div>
        ${P.rows.length ? `<div class="tscroll"><table class="t"><thead><tr><th>Month</th><th>Collected</th><th>Expenses</th><th>Debt service</th><th>Leased</th></tr></thead><tbody>${P.rows.slice(0, 24).map((r) => `<tr><td class="l">${monthName(r.month)}${existing.has(r.month) ? ' <span class="kc due">Replaces</span>' : ""}</td><td>${money(r.rent_collected)}</td><td>${money(ACTUAL_EXPENSES.reduce((s, k) => s + (r[k] || 0), 0))}</td><td>${money(r.debt_service)}</td><td>${fin(r.units_leased) ? `${r.units_leased}/${r.units_total ?? "?"}` : "—"}</td></tr>`).join("")}</tbody></table></div>` : ""}` : ""}
      <div class="err" id="ierr" role="alert"></div>
      <div class="actions"><button class="kf-btn" type="submit"${P && P.rows.length ? "" : " disabled"}>Import ${P && P.rows.length ? P.rows.length + " months" : ""}</button></div></form></div>
    <div class="aside"><section class="kf-sec"><div class="kf-sec-h"><h2>Columns</h2></div><div class="tile">
      <p class="mute" style="margin:0 0 12px">Dollars per month. Leave a cell empty if it wasn't recorded.</p>
      ${CSV_COLS.map((c) => `<div class="kv"><span class="k"><code>${c}</code></span><span class="mute" style="font-size:14px">${c === "month" ? "YYYY-MM" : ACTUAL_LABELS[c] || c.replace(/_/g, " ")}</span></div>`).join("")}
      <div class="actions" style="margin-top:12px"><button class="t-btn" type="button" data-tpl>Download template</button></div></div></section></div></div>`);
  const f = $("[data-imp]");
  const setText = (t) => { S.csv = { b: $("#i-b").value, text: t, file: S.csv?.file }; render(true); };
  $("#i-b").addEventListener("change", (e) => { S.csv = { ...(S.csv || {}), b: e.target.value }; location.hash = `#/import?b=${e.target.value}`; });
  $("#i-file").addEventListener("change", async (e) => { const file = e.target.files[0]; if (!file) return; const text = await file.text(); S.csv = { b: $("#i-b").value, text, file: file.name }; render(true); });
  let tmr; $("#i-text").addEventListener("input", (e) => { clearTimeout(tmr); const v = e.target.value; tmr = setTimeout(() => { setText(v); const ta = $("#i-text"); ta.focus(); ta.setSelectionRange(v.length, v.length); }, 500); });
  $("[data-tpl]").addEventListener("click", () => {
    const blob = new Blob([CSV_COLS.join(",") + "\n" + "2026-01,,,,,,,,,,,,\n"], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "keeps-funds-actuals-template.csv" }); a.click(); URL.revokeObjectURL(a.href);
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); const P2 = parseCsv($("#i-text").value); const id = $("#i-b").value;
    if (!P2.rows.length) return ($("#ierr").textContent = "Nothing to import.");
    try { await withProgress(e.submitter || $("button[type=submit]", f), async () => { await api.saveActuals(id, P2.rows, "csv"); if (!api.DEMO) await reload(); }); S.csv = null; toast(`${P2.rows.length} months imported`); location.hash = `#/b/${id}/expenses`; }
    catch (err) { $("#ierr").textContent = err.message; }
  });
}

// ---------- router ----------
async function reload() { D = await api.load(); }
let lastRoute = "";
// ---------- loans (owner only; Keeps Tally is the source of truth) ----------
const LOAN_KINDS = ["mortgage", "private", "seller", "bridge", "line of credit", "other"];
const FREQ_LABEL = { month: "a month", quarter: "a quarter", year: "a year" };
const pctRate = (r) => (fin(r) ? `${(+r).toFixed(3).replace(/\.?0+$/, "")}%` : "—");
function loanCard(l) {
  const pm = loanMonthly(l), past = loanActive(l) && l.maturity && l.maturity < today;
  const pay = fin(l.payment) && +l.payment > 0 ? `${money2(+l.payment)} ${FREQ_LABEL[l.freq] || "a month"}` : pm !== null ? `${money2(pm)} a month` : "Not recorded";
  const paySmall = !(fin(l.payment) && +l.payment > 0) && pm !== null ? "Interest only: balance × rate ÷ 12" : "";
  const row = (k, v, small) => v ? `<div class="kv"><span class="k">${k}${small ? `<small>${small}</small>` : ""}</span><span class="v">${v}</span></div>` : "";
  const bal = S.loanBal === l.id ? `<form class="form kf-loanbal" data-loanbal="${esc(l.id)}"><div class="fgrid"><div class="field"><label for="lb-${esc(l.id)}">Balance</label><div class="inp"><span class="u">$</span><input id="lb-${esc(l.id)}" name="balance" inputmode="decimal" required value="${fin(l.balance) ? l.balance : ""}"></div></div>
      <div class="field"><label for="lbd-${esc(l.id)}">As of</label><div class="inp"><input id="lbd-${esc(l.id)}" name="as_of" type="date" required value="${today}"></div></div></div><div class="err" role="alert"></div>
      <div class="actions"><button class="kf-btn" type="submit">Save balance</button><button class="t-btn" type="button" data-loancancel>Cancel</button></div></form>` : "";
  return `<div class="tile kf-loan"><div class="kf-loan-h"><b>${esc(l.lender || "Loan")}</b><span>${[l.position && `${esc(l.position)} position`, l.kind && esc(l.kind), l.interest_only ? "interest only" : "amortizing"].filter(Boolean).join(" · ")}</span>
      ${loanChip(l)}</div>
    ${row("Balance", money2(l.balance), l.balance_as_of ? `As of ${fmtDate(l.balance_as_of)}` : "Date not recorded")}
    ${row("Original", fin(l.original) ? money2(l.original) : "")}${row("Rate", fin(l.rate) ? pctRate(l.rate) : "")}${row("Payment", pay, paySmall)}
    ${row("Started", l.started ? fmtDate(l.started) : "")}${row("Maturity", l.maturity ? fmtDate(l.maturity) : "")}
    ${row("Collateral", esc(l.collateral || ""))}${row("Guarantor", esc(l.guarantor || ""))}${l.notes ? `<p class="help" style="margin:8px 0 0">${esc(l.notes)}</p>` : ""}
    ${bal || `<div class="actions" style="margin-top:12px"><button class="t-btn" type="button" data-loanbalbtn="${esc(l.id)}">Update balance</button><button class="t-btn" type="button" data-loanedit="${esc(l.id)}">Edit</button></div>`}</div>`;
}
function loanForm(l, isNew) {
  const f = (k, label, type = "text", extra = "") => `<div class="field"><label for="lf-${k}">${label}</label><div class="inp">${type === "money" ? '<span class="u">$</span>' : ""}<input id="lf-${k}" name="${k}" ${type === "date" ? 'type="date"' : type === "text" ? "" : 'inputmode="decimal"'} value="${esc(l[k] ?? "")}"${extra}>${type === "pct" ? '<span class="u">%</span>' : ""}</div></div>`;
  const sel = (k, label, opts) => `<div class="field"><label for="lf-${k}">${label}</label><div class="inp"><select id="lf-${k}" name="${k}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(l[k] ?? "") === v ? " selected" : ""}>${t}</option>`).join("")}</select></div></div>`;
  return `<form class="tile form" data-loan="${isNew ? "" : esc(l.id)}"><b style="font-size:17px">${isNew ? "Add a loan" : "Edit loan"}</b>
    <div class="fgrid">${f("lender", "Lender")}${sel("kind", "Kind", [["", "—"], ...LOAN_KINDS.map((k) => [k, k[0].toUpperCase() + k.slice(1)])])}
      ${f("original", "Original amount", "money")}${f("balance", "Balance", "money")}${f("balance_as_of", "Balance as of", "date")}
      ${f("rate", "Rate", "pct")}${f("payment", "Payment", "money")}${sel("freq", "Paid", [["month", "Monthly"], ["quarter", "Quarterly"], ["year", "Yearly"]])}
      ${f("started", "Started", "date")}${f("maturity", "Maturity", "date")}${f("position", "Position (1st, 2nd)")}
      ${f("collateral", "Collateral")}${f("guarantor", "Guarantor")}${sel("status", "Status", [["active", "Active"], ["paid_off", "Paid off"]])}</div>
    <label class="kf-check"><input type="checkbox" name="interest_only"${l.interest_only ? " checked" : ""}> Interest only</label>
    <div class="field"><label for="lf-notes">Notes</label><div class="inp"><input id="lf-notes" name="notes" value="${esc(l.notes || "")}" maxlength="1000"></div></div>
    <p class="help" style="margin:0">Rate in percent. On an interest-only loan, leave payment empty to use balance × rate ÷ 12.</p>
    <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">${isNew ? "Add loan" : "Save loan"}</button><button class="t-btn" type="button" data-loancancel>Cancel</button></div></form>`;
}
function loansBlock(list, ownerKey) {
  const act = list.filter(loanActive);
  const totBal = act.reduce((t, l) => t + (+l.balance || 0), 0), totMo = act.reduce((t, l) => t + (loanMonthly(l) || 0), 0);
  const editing = S.loanEdit && S.loanEdit.owner === ownerKey ? S.loanEdit : null;
  const form = editing ? loanForm(editing.isNew ? { freq: "month", status: "active", interest_only: 0 } : list.find((l) => l.id === editing.id) || {}, editing.isNew) : "";
  const add = editing ? "" : `<div class="actions"><button class="t-btn" type="button" data-loanadd>${ico("plus").replace("<svg", '<svg width="18" height="18"')}Add a loan</button></div>`;
  return `<div class="kf-bar"><p class="kf-loan-sum">${act.length ? `${act.length} active · ${money(totBal)} owed · ${money(totMo)} a month` : "No active loans"}</p>${add}</div>
    ${form}${list.filter((l) => !editing || editing.isNew || l.id !== editing.id).map(loanCard).join("") || ""}
`;
}
function loansTab(b, pf) {
  const notes = pf && pf.metrics.debt_source === "loans" ? pf.metrics.debt_notes : [];
  return `<section class="kf-sec"><div class="kf-sec-h"><h2>Loans</h2></div>${loansBlock(loansOf(b.id), `b:${b.id}`)}
    ${notes.length ? `<p class="help">${notes.map(esc).join(" ")}</p>` : ""}</section>`;
}
function fundLoansSec(fund, all) {
  const rows = all.flatMap((b) => loansOf(b.id).filter(loanActive).map((l) => [b, l]));
  const bBal = rows.reduce((t, [, l]) => t + (+l.balance || 0), 0), bMo = rows.reduce((t, [, l]) => t + (loanMonthly(l) || 0), 0);
  const tr = ([b, l]) => `<tr class="ut-row kf-row" data-href="#/b/${esc(b.id)}/loans">
    <td data-v="${esc(b.name)}"><a class="ut-main ut-link" href="#/b/${esc(b.id)}/loans">${esc(b.name)}</a><span class="ut-sub">${esc(l.lender || "Loan")}${l.position ? ` · ${esc(l.position)}` : ""}</span></td>
    <td class="num" data-v="${fin(l.balance) ? l.balance : ""}"><span class="ut-main">${money(l.balance)}</span>${l.balance_as_of ? `<span class="ut-sub">${esc(fmtDate(l.balance_as_of))}</span>` : ""}</td>
    <td class="num" data-v="${fin(l.rate) ? l.rate : ""}">${fin(l.rate) ? pctRate(l.rate) : NONE}${l.interest_only ? '<span class="ut-sub">interest only</span>' : ""}</td>
    <td class="num" data-v="${loanMonthly(l) ?? ""}">${loanMonthly(l) !== null ? money(loanMonthly(l)) : NONE}</td>
    <td data-v="${l.maturity || ""}"><span class="ut-main">${l.maturity ? esc(fmtDate(l.maturity)) : NONE}</span>${l.maturity && loanChip(l).includes("kc ok") === false ? `<span class="ut-sub">${loanChip(l)}</span>` : ""}</td></tr>`;
  const table = rows.length ? utCard("Building loans", `${money(bBal)} owed · ${money(bMo)} a month`, `<table class="ut" data-sort="fund-loans"><thead><tr><th>Building</th><th class="num">Balance</th><th class="num">Rate</th><th class="num">A month</th><th>Maturity</th></tr></thead><tbody>${rows.map(tr).join("")}</tbody></table>`, { list: "loans", noun: "loan|loans" }) : "";
  return `${table}<section class="td-sec" style="margin-top:18px"><h2>Fund loans</h2>${loansBlock(fundLoansOf(fund.id), `f:${fund.id}`)}</section>`;
}
function wireLoans(owner) {
  const key = owner.building_id ? `b:${owner.building_id}` : `f:${owner.fund_id}`;
  const on = (sel, fn) => document.querySelectorAll(sel).forEach((x) => x.addEventListener("click", () => fn(x)));
  on("[data-loanadd]", () => { S.loanEdit = { owner: key, isNew: true }; S.loanBal = null; render(true); });
  on("[data-loanedit]", (x) => { S.loanEdit = { owner: key, id: x.dataset.loanedit }; S.loanBal = null; render(true); });
  on("[data-loanbalbtn]", (x) => { S.loanBal = x.dataset.loanbalbtn; S.loanEdit = null; render(true); });
  on("[data-loancancel]", () => { S.loanEdit = null; S.loanBal = null; render(true); });
  const f = $("form[data-loan]");
  if (f) f.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(f), err = $(".err", f);
    const l = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v).trim().replace(/^\$|,/g, "")]).map(([k, v]) => [k, ["original", "balance", "payment", "rate"].includes(k) ? (v === "" ? null : +v.replace(/[%$,]/g, "")) : v || null]));
    l.interest_only = fd.has("interest_only") ? 1 : 0;
    const isNew = !f.dataset.loan;
    try {
      await api.saveLoan({ ...l, ...owner, id: isNew ? `loan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` : f.dataset.loan, isNew });
      if (!api.DEMO) await reload(); S.loanEdit = null; toast(isNew ? "Loan added" : "Loan saved"); render(true);
    } catch (x) { err.textContent = x.message; }
  });
  const bf = $("form[data-loanbal]");
  if (bf) bf.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(bf);
    try { await api.saveLoanBalance(bf.dataset.loanbal, +String(fd.get("balance")).replace(/[$,\s]/g, ""), String(fd.get("as_of"))); if (!api.DEMO) await reload(); S.loanBal = null; toast("Balance saved"); render(true); }
    catch (x) { $(".err", bf).textContent = x.message; }
  });
}

// ---------- fund assumptions (defaults every building in the fund uses unless it has its own) ----------
function fundDefaultsBody(fund) {
  const cur = { ...DEFAULT_ASSUMPTIONS, ...fundDefaults(fund.id) };
  const pick = (key) => FIELDS[key].filter(([p]) => FUND_DEFAULT_KEYS.includes(p.slice(2)));
  const ob = D.buildings.filter((b) => b.fund_id === fund.id && b.plan && FUND_DEFAULT_KEYS.some((k) => b.plan.a && b.plan.a[k] !== undefined));
  const grp = (title, key) => `<section class="kf-sec"><div class="kf-sec-h"><h2>${title}</h2></div><div class="tile"><div class="fgrid">${pick(key).map(([p, l, k]) => field(p, l, k, cur[p.slice(2)])).join("")}</div></div></section>`;
  return `<p class="help" style="margin:0 0 14px">Every building uses these unless it sets its own.</p><form class="form" data-fdef novalidate>${grp("Growth", "growth")}${grp("Operations", "ops")}${grp("Exit", "exit")}
    ${ob.length ? `<p class="help">Buildings with some values of their own: ${ob.map((b) => `<a class="kf-ink" href="#/b/${esc(b.id)}/assumptions">${esc(b.name)}</a>`).join(", ")}.</p>` : ""}
    <div class="err" id="fderr" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Save fund assumptions</button></div></form>`;
}
function wireFundDefaults(fund) {
  $("[data-fdef]").addEventListener("submit", async (e) => {
    e.preventDefault(); const a = {};
    for (const i of e.target.querySelectorAll("[data-path]")) { const s = String(i.value).replace(/[%\s,]/g, ""); if (s === "") continue; const v = +s; if (!Number.isFinite(v)) return ($("#fderr").textContent = "Use numbers only."); a[i.dataset.path.slice(2)] = v / 100; }
    try { await api.saveFundDefaults(fund.id, a); if (!api.DEMO) await reload(); toast("Fund assumptions saved"); render(true); }
    catch (x) { $("#fderr").textContent = x.message; }
  });
}

// The pro forma as a CSV: one column per plan year, pre-tax. Keeps Tally is the plan of record; this is a copy.
function exportPlan(b, pf) {
  const ys = pf.years;
  const rows = [["Line", ...ys.map((y) => `Year ${y.year} (${y.calendar})`)],
    ...[["Gross rent", "gross_rent"], ["Vacancy", "vacancy"], ["Rent collected", "egi"], ["Property taxes", "taxes"], ["Insurance", "insurance"], ["Utilities", "utilities"], ["Other", "other"], ["Property management", "management"], ["Maintenance", "maintenance"], ["Operating expenses", "opex"], ["NOI", "noi"], ["Debt service", "debt_service"], ["Capex reserve", "capex_reserve"], ["Renovation", "renovation"], ["Loan proceeds", "loan_proceeds"], ["Cash flow", "cash_flow"], ["Loan balance", "loan_balance"]]
      .map(([l, k]) => [l, ...ys.map((y) => (Number.isFinite(+y[k]) ? (+y[k]).toFixed(2) : ""))]),
    [], ["Sale price", pf.exit.sale_price.toFixed(2)], ["Selling costs", pf.exit.selling_costs.toFixed(2)], ["Loan payoff", pf.exit.loan_balance.toFixed(2)], ["Net sale proceeds", pf.exit.net_proceeds.toFixed(2)],
    ...(PUB ? [] : [["IRR", fin(pf.metrics.irr) ? (pf.metrics.irr * 100).toFixed(2) + "%" : ""], ["Equity multiple", fin(pf.metrics.equity_multiple) ? pf.metrics.equity_multiple.toFixed(2) : ""]])];
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `${b.name.replace(/[^A-Za-z0-9 ._-]/g, "")} - pro forma.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- the building's own details (not part of the pro forma) ----------
function buildingEditPage(b) {
  const fund = fundOf(b.fund_id);
  frame("buildings", `${head("Edit building", "", [`#/b/${b.id}`, b.name])}
    <form class="tile form" data-bedit style="max-width:760px"><div class="fgrid">
      <div class="field"><label for="e-name">Name</label><div class="inp"><input id="e-name" name="name" value="${esc(b.name)}" required maxlength="80"></div></div>
      <div class="field"><label for="e-addr">Street address</label><div class="inp"><input id="e-addr" name="address" value="${esc(b.address || "")}" maxlength="160"></div></div>
      <div class="field"><label for="e-status">Status</label><div class="inp"><select id="e-status" name="status">${STATUSES.map((s) => `<option value="${s.id}"${s.id === b.status ? " selected" : ""}>${s.label}</option>`).join("")}</select></div></div>
      <div class="field"><label for="e-acq">Bought on</label><div class="inp"><input id="e-acq" name="acquired_on" type="date" value="${esc(b.acquired_on || "")}"></div></div>
      <div class="field"><label for="e-pp">Bought for</label><div class="inp"><span class="u">$</span><input id="e-pp" name="purchase_price" inputmode="decimal" value="${fin(b.purchase_price) ? b.purchase_price : ""}"></div></div>
      <div class="field"><label for="e-con">Contributed to ${esc(fund ? fund.name : "the fund")} on</label><div class="inp"><input id="e-con" name="contributed_on" type="date" value="${esc(b.contributed_on || "")}"></div></div>
      <div class="field"><label for="e-cv">Contributed value</label><div class="inp"><span class="u">$</span><input id="e-cv" name="contributed_value" inputmode="decimal" value="${fin(b.contributed_value) ? b.contributed_value : ""}"></div></div>
      <div class="field"><label for="e-sqft">Building sq ft</label><div class="inp"><input id="e-sqft" name="sqft" inputmode="numeric" value="${esc(b.sqft || "")}"></div></div></div>
      <p class="help" style="margin:0">The fund's numbers start from the contributed value. For a building the fund buys, use the purchase date and price.</p>
      <div class="err" id="beerr" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Save building</button><a class="t-btn" href="#/b/${esc(b.id)}">Cancel</a></div></form>`, { bodyCls: "bl-page", wide: true });
  $("[data-bedit]").addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const name = String(fd.get("name")).trim();
    if (!name) return ($("#beerr").textContent = "The building needs a name.");
    const sq = String(fd.get("sqft")).replace(/[,\s]/g, ""); if (sq && !Number.isFinite(+sq)) return ($("#beerr").textContent = "Square feet should be a number.");
    const amt = (k) => { const v = String(fd.get(k) || "").replace(/[$,\s]/g, ""); return v === "" ? null : +v; };
    for (const k of ["purchase_price", "contributed_value"]) if (amt(k) !== null && !Number.isFinite(amt(k))) return ($("#beerr").textContent = "Prices should be numbers.");
    try { await api.saveBuilding({ id: b.id, fund_id: b.fund_id, name, address: String(fd.get("address")).trim(), status: fd.get("status"), acquired_on: fd.get("acquired_on") || null, purchase_price: amt("purchase_price"), contributed_on: fd.get("contributed_on") || null, contributed_value: amt("contributed_value"), sqft: sq ? +sq : null });
      if (!api.DEMO) await reload(); toast("Building saved"); location.hash = `#/b/${b.id}`; }
    catch (x) { $("#beerr").textContent = x.message; }
  });
}

// ---------- motion (Keeps Design: pill glide, hold to confirm, button to progress) ----------
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Grouped controls: Keeps Design .kd-seg (kh/controls.css + kh/kd-seg.js) glides the pill.
function glideAll() { window.kdGlide?.(); }
// Hold to confirm: a fill sweeps behind the label while held (1.2s); letting go early drains it and nothing happens.
function holdToConfirm(btn, action) {
  if (!btn) return;
  let t = null;
  const start = (e) => { if (t || btn.disabled) return; e.preventDefault(); btn.classList.add("holding"); t = setTimeout(async () => { t = null; btn.classList.remove("holding"); btn.classList.add("done"); await action(); }, reduced() ? 600 : 1200); };
  const stop = () => { if (!t) return; clearTimeout(t); t = null; btn.classList.remove("holding"); };
  btn.addEventListener("pointerdown", start); ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, stop));
  btn.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
  btn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") stop(); });
  btn.addEventListener("click", (e) => e.preventDefault());
}
// Button to progress: the button itself becomes a thin bar while the work runs, then reads "Done" for 1.5s.
async function withProgress(btn, work) {
  if (!btn) return work();
  const label = btn.innerHTML, w = btn.offsetWidth;
  btn.style.width = w + "px"; btn.disabled = true; btn.classList.add("kf-busy"); btn.innerHTML = '<span class="kf-prog"><i></i></span>';
  try { const r = await work(); btn.classList.remove("kf-busy"); btn.innerHTML = "Done"; await new Promise((ok) => setTimeout(ok, reduced() ? 400 : 1500)); return r; }
  catch (x) { btn.classList.remove("kf-busy"); btn.innerHTML = label; btn.disabled = false; btn.style.width = ""; throw x; }
}

// ---------- investors, capital accounts, waterfall, quarterly report ----------
// Tracking and modelling only. Nothing here is sent to an investor, paid or signed. It stores K-1s the CPA prepares; it makes none.
// Gap 8: each fund has its own classes. Saved terms name them; before terms are saved, the fund's class rows do.
const savedTerms = (fid) => !!(D.settings || {})[`fund_terms:${fid}`];
const fundCls = (fid) => { const T = fundTerms(fid); if (savedTerms(fid)) return toV2(T).classes; const rows = (D.fund_classes || []).filter((c) => c.fund_id === fid); return rows.length ? rows : toV2(T).classes; };
const clsOf = (pos) => fundCls(pos.fund_id).find((c) => c.code === pos.class) || { code: pos.class, name: pos.class, kind: "common" };
const clsName = (pos) => clsOf(pos).name;
const isPrefPos = (pos) => clsOf(pos).kind === "preferred";
const BUCKET_LABEL = { pref: "Preferred return", capital: "Capital back", profit: "Profit", compensation: "GP compensation" };
const fundTerms = (fid) => capTerms(D.settings, fid);
// Open items that keep the investor numbers a draft. Shown until each is settled.
const fundPending = (fid) => { try { return JSON.parse((D.settings || {})[`fund_pending:${fid}`] || "[]"); } catch { return []; } };
const draftNote = (fid) => { const p = fundPending(fid); return p.length ? `<div class="tile kf-draft" style="margin-bottom:16px"><div class="kf-rtitle" style="margin:0 0 6px"><b>Draft</b>${kc("Not final", "due")}</div><ul class="help" style="margin:0;padding-left:18px">${p.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""; };
const posOf = (id) => (D.positions || []).find((p) => p.id === id);
const invOf = (id) => (D.investors || []).find((i) => i.id === id);
const amtIn = (v) => { const s = String(v ?? "").replace(/[$,\s]/g, ""); return s === "" ? null : +s; };

function investorsTab(fund) {
  const T = fundTerms(fund.id), F = fundAccounts(fund.id, D, T);
  const t = F.totals;
  const contributedBuildings = buildingsOf(fund.id).filter((b) => fin(b.contributed_value));
  const gp = F.rows.filter((r) => r.pos.class === "GP");
  // "From the GP" counts every position the GP holds (its GP unit and any units it holds in a class), by investor type.
  const isGp = (r) => r.pos.class === "GP" || r.investor.kind === "gp";
  const gpIn = F.rows.filter(isGp).reduce((s, r) => s + r.contributed, 0), invCommitted = F.rows.filter((r) => !isGp(r)).reduce((s, r) => s + (r.committed || 0), 0);
  const add = S.invAdd ? `<form class="tile form" data-invadd style="margin-bottom:16px"><b style="font-size:17px">Add an investor</b>
    <div class="fgrid">
      <div class="field"><label for="ia-who">Investor</label><div class="inp"><select id="ia-who" name="investor_id"><option value="">New investor</option>${(D.investors || []).map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></div></div>
      <div class="field" data-newinv><label for="ia-name">Name</label><div class="inp"><input id="ia-name" name="name" maxlength="120"></div></div>
      <div class="field" data-newinv><label for="ia-email">Email (optional)</label><div class="inp"><input id="ia-email" name="email" type="email" maxlength="160"></div></div>
      <div class="field" data-newinv><label for="ia-kind">Type</label><div class="inp"><select id="ia-kind" name="kind"><option value="individual">Person</option><option value="entity">Entity or trust</option><option value="gp">GP (you)</option></select></div></div>
      <div class="field"><label for="ia-class">Class</label><div class="inp"><select id="ia-class" name="class">${fundCls(fund.id).map((c) => `<option value="${esc(c.code)}">${esc(c.name)}</option>`).join("")}</select></div></div>
      <div class="field"><label for="ia-com">Commitment (optional)</label><div class="inp"><span class="u">$</span><input id="ia-com" name="committed" inputmode="decimal"></div></div>
      <div class="field"><label for="ia-on">Committed on (optional)</label><div class="inp"><input id="ia-on" name="committed_on" type="date"></div></div></div>
    <p class="help" style="margin:0">Money in and out goes on the investor's page, each with the document it comes from.</p>
    <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Add investor</button><button class="t-btn" type="button" data-invcancel>Cancel</button></div></form>` : "";
  const bar = `<div class="kf-bar"><div class="kf-bar-l"></div><div class="actions"><a class="t-btn" href="#/fund/${esc(fund.id)}/emails">Emails</a><a class="t-btn" href="#/fund/${esc(fund.id)}/documents">Documents</a><a class="t-btn" href="#/fund/${esc(fund.id)}/structure">Structure</a><a class="t-btn" href="#/fund/${esc(fund.id)}/report">Quarterly report</a>${S.invAdd ? "" : `<button class="t-btn" type="button" data-invadd-btn>${ico("plus").replace("<svg", '<svg width="18" height="18"')}Add an investor</button>`}</div></div>`;
  const figs = `<div class="td-figs" style="margin-bottom:16px">
    <div class="td-fig"><span>Contributed</span><b title="${money(t.contributed)}">${moneyShort(t.contributed)}</b><small>Includes ${moneyShort(gpIn)} from the GP. Investors committed ${moneyShort(invCommitted)}.</small></div>
    <div class="td-fig"><span>Distributed</span><b title="${money(t.distributed)}">${moneyShort(t.distributed)}</b><small>Since the start</small></div>
    ${(() => { const pc = fundCls(fund.id).filter((c) => c.kind === "preferred"); if (!pc.length) return ""; const rates = [...new Set(pc.map((c) => c.pref_rate).filter((x) => fin(x)))]; return `<div class="td-fig"><span>${esc(prefOwedLabel(pc).replace(/ at quarter end$/, ""))}</span><b title="${money(t.pref_owed)}">${moneyShort(t.pref_owed)}</b><small>${rates.length === 1 ? `${pct(rates[0], 0)} a year, accrued to today` : rates.length ? "Accrued to today" : "Rate not set yet"}</small></div>`; })()}</div>`;
  const rows = F.rows.slice().sort((a, b) => (a.pos.class + a.investor.name).localeCompare(b.pos.class + b.investor.name)).map((r) => `<tr class="ut-row kf-row" data-href="#/position/${esc(r.pos.id)}">
    <td data-v="${esc(r.investor.name)}"><a class="ut-main ut-link" href="#/position/${esc(r.pos.id)}">${esc(r.investor.name)}</a><span class="ut-sub">${r.first_on ? `In since ${esc(fmtDate(r.first_on))}` : "No money in yet"}${r.pos.status === "exited" ? " · exited" : ""}</span></td>
    <td data-v="${r.pos.class}">${kc(clsName(r.pos))}</td>
    <td class="num" data-v="${r.committed || ""}">${r.committed ? money(r.committed) : NONE}</td>
    <td class="num" data-v="${r.contributed}">${money(r.contributed)}</td>
    <td class="num" data-v="${r.distributed}">${money(r.distributed)}</td>
    <td class="num" data-v="${r.unreturned}">${money(r.unreturned)}</td>
    <td class="num" data-v="${isPrefPos(r.pos) ? r.pref_owed : ""}">${isPrefPos(r.pos) ? money(r.pref_owed) : NONE}</td>
    <td class="num" data-v="${r.share ?? ""}">${pct(r.share)}</td></tr>`).join("");
  const table = F.rows.length ? utCard("Investors", "share is of capital not yet returned", `<table class="ut" data-sort="fund-investors"><thead><tr><th>Investor</th><th>Class</th><th class="num">Committed</th><th class="num">Contributed</th><th class="num">Distributed</th><th class="num">Capital in</th><th class="num">Pref owed</th><th class="num">Share</th></tr></thead><tbody>${rows}
    <tr class="kf-total"><td><b>Fund</b></td><td></td><td class="num"><b>${money(t.committed)}</b></td><td class="num"><b>${money(t.contributed)}</b></td><td class="num"><b>${money(t.distributed)}</b></td><td class="num"><b>${money(t.unreturned)}</b></td><td class="num"><b>${money(t.pref_owed)}</b></td><td class="num"><b>100%</b></td></tr></tbody></table>`, { list: "investors", noun: "position|positions", views: true })
    : `<div class="td-card"><p class="td-empty">No investors yet. Add each one with their class, then the money they put in.</p></div>`;
  const gpNote = contributedBuildings.length && !gp.some((r) => r.contributed) ? `<p class="help" style="margin-top:12px">${contributedBuildings.length} building${contributedBuildings.length === 1 ? " has" : "s have"} a contributed value (${money(contributedBuildings.reduce((s, b) => s + b.contributed_value, 0))}). Record it as a GP contribution so your share counts.</p>` : "";
  return `${bar}${draftNote(fund.id)}${add}${figs}${table}${gpNote}<p class="help" style="margin-top:12px">Pre-tax tracking. Preferred return is simple interest on capital not yet returned.${T.source ? ` Terms: ${esc(T.source)}` : ` <a class="kf-ink" href="#/fund/${esc(fund.id)}/waterfall">Set the fund's terms</a>.`}</p>`;
}
function wireInvestors(fund) {
  $("[data-invadd-btn]")?.addEventListener("click", () => { S.invAdd = true; render(true); });
  $("[data-invcancel]")?.addEventListener("click", () => { S.invAdd = false; render(true); });
  const f = $("form[data-invadd]"); if (!f) return;
  $("input[name=name]", f)?.focus();
  const who = $("#ia-who", f), sync = () => f.querySelectorAll("[data-newinv]").forEach((x) => (x.hidden = !!who.value));
  who.addEventListener("change", sync); sync();
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(f), err = $(".err", f);
    try {
      let id = fd.get("investor_id");
      if (!id) { const name = String(fd.get("name") || "").trim(); if (!name) throw new Error("Enter the investor's name."); id = (await api.saveInvestor({ isNew: true, name, email: String(fd.get("email") || "").trim(), kind: fd.get("kind") })).id; }
      const com = amtIn(fd.get("committed")); if (com !== null && !Number.isFinite(com)) throw new Error("Commitment should be a number.");
      const p = await api.savePosition({ isNew: true, fund_id: fund.id, investor_id: id, class: fd.get("class"), committed: com, committed_on: fd.get("committed_on") || null });
      if (!api.DEMO) await reload(); S.invAdd = false; toast("Investor added"); location.hash = `#/position/${p.id}`;
    } catch (x) { err.textContent = x.message; }
  });
}

function positionPage(id) {
  const p = posOf(id); if (!p) return notFound();
  const fund = fundOf(p.fund_id), inv = invOf(p.investor_id) || { name: "Unknown" }, T = fundTerms(p.fund_id);
  const a = account(p, D.capital_txns || [], T);
  const F = fundAccounts(p.fund_id, D, T), mine = F.rows.find((r) => r.pos.id === id);
  const txRows = a.txns.slice().reverse().map((t) => `<tr><td data-v="${t.on_date}">${esc(fmtDate(t.on_date))}</td><td>${t.kind === "contribution" ? "Money in" : `Paid out · ${BUCKET_LABEL[t.bucket]}`}</td>
    <td class="num">${t.kind === "contribution" ? "" : "−"}${money(t.amount)}</td><td><span class="ut-main">${t.source_url ? `<a href="${esc(t.source_url)}" target="_blank" rel="noopener">${esc(t.source)}</a>` : esc(t.source)}</span>${t.notes ? `<span class="ut-sub">${esc(t.notes)}</span>` : ""}</td>
    <td class="num"><button class="kf-hold kf-hold-sm" type="button" data-txdel="${esc(t.id)}" aria-label="Hold to delete this entry"><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">Hold to delete</span></button></td></tr>`).join("");
  const form = `<form class="tile form" data-txadd><b style="font-size:17px">Record money in or out</b>
    <div class="fgrid">
      <div class="field"><label for="tx-kind">Type</label><div class="inp"><select id="tx-kind" name="kind"><option value="contribution">Money in</option><option value="distribution">Paid out</option></select></div></div>
      <div class="field" data-bucket hidden><label for="tx-bucket">Paid as</label><div class="inp"><select id="tx-bucket" name="bucket">${isPrefPos(p) ? '<option value="pref">Preferred return</option>' : ""}<option value="capital">Capital back</option><option value="profit">Profit</option>${p.class === "GP" ? '<option value="compensation">GP compensation</option>' : ""}</select></div></div>
      <div class="field"><label for="tx-amt">Amount</label><div class="inp"><span class="u">$</span><input id="tx-amt" name="amount" inputmode="decimal" required></div></div>
      <div class="field"><label for="tx-on">Date</label><div class="inp"><input id="tx-on" name="on_date" type="date" required value="${today}"></div></div>
      <div class="field"><label for="tx-src">From which document or record</label><div class="inp"><input id="tx-src" name="source" required maxlength="200" placeholder="For example: wire confirmation, bank statement"></div></div>
      <div class="field"><label for="tx-url">Link to it (optional)</label><div class="inp"><input id="tx-url" name="source_url" maxlength="500" inputmode="url"></div></div>
      <div class="field"><label for="tx-notes">Note (optional)</label><div class="inp"><input id="tx-notes" name="notes" maxlength="1000"></div></div></div>
    <p class="help" style="margin:0">This records what already happened. It doesn't move money.</p>
    <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Record it</button></div></form>`;
  const figs = `<div class="td-figs kf-posfigs" style="margin-bottom:16px">
    <div class="td-fig"><span>Contributed</span><b>${money(a.contributed)}</b><small>${a.committed ? `${money(a.uncalled)} of ${money(a.committed)} not yet requested` : "No commitment entered"}</small></div>
    <div class="td-fig"><span>Capital in</span><b>${money(a.unreturned)}</b><small>${pct(mine?.share)} of the fund · ${pct(mine?.class_share)} of ${clsName(p)}</small></div>
    <div class="td-fig"><span>${isPrefPos(p) ? "Preferred return owed" : "Distributed"}</span><b>${money(isPrefPos(p) ? a.pref_owed : a.distributed)}</b><small>${isPrefPos(p) ? `${money(a.pref_due)} payable now · ${money(a.pref_paid)} paid · ${a.pref_schedule === "quarterly" ? (a.next_pref_on ? `paid quarterly, next ${fmtDate(a.next_pref_on)}` : "paid quarterly") : "paid when the GP distributes"}${a.first_payout_on && a.first_payout_on > today ? ` · first payable ${fmtDate(a.first_payout_on)}` : ""}` : `${money(a.capital_back)} capital back · ${money(a.profit_paid)} profit${a.compensation ? ` · ${money(a.compensation)} GP compensation` : ""}`}</small></div></div>`;
  frame("funds", `${head(inv.name, `${clsName(p)} · ${esc(fund?.name || "")}${inv.email ? ` · ${esc(inv.email)}` : ""}`, [`#/fund/${p.fund_id}/investors`, "Investors"])}
    ${p.notes ? `<p class="help" style="margin:-4px 0 14px">${esc(p.notes)}</p>` : ""}${figs}
    ${a.txns.length ? utCard("Money in and out", "",   /* the list line counts the entries itself (it showed "2 entries · 2 entries") */ `<table class="ut"><thead><tr><th>Date</th><th>What</th><th class="num">Amount</th><th>Source</th><th></th></tr></thead><tbody>${txRows}</tbody></table>`, { list: "money", noun: "entry|entries" }) : `<div class="td-card" style="margin-bottom:16px"><p class="td-empty">Nothing recorded yet.</p></div>`}
    <div style="margin-top:16px">${form}</div>
    <p class="help" style="margin-top:12px">Pre-tax tracking only.${T.source ? ` Terms: ${esc(T.source)}` : ` <a class="kf-ink" href="#/fund/${esc(fund.id)}/waterfall">Set the fund's terms</a> to see preferred return and payouts.`}</p>
    ${profileSec(invOf(p.investor_id) || { id: p.investor_id, name: inv.name })}
    ${logSec(p.investor_id)}
    ${PUB ? "" : portalSec(invOf(p.investor_id) || { id: p.investor_id, name: inv.name }, fund)}`);   // the public demo shows no investor portal
  wireProfile(invOf(p.investor_id) || { id: p.investor_id, name: inv.name });
  wireLog(p.investor_id);
  wirePortal(invOf(p.investor_id) || { id: p.investor_id, name: inv.name });
  const f = $("form[data-txadd]"), kind = $("#tx-kind", f), bucket = f.querySelector("[data-bucket]");
  kind.addEventListener("change", () => (bucket.hidden = kind.value !== "distribution"));
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(f), err = $(".err", f);
    const amount = amtIn(fd.get("amount"));
    if (!(amount > 0)) return (err.textContent = "Enter an amount above $0.");
    try { await withProgress($("button[type=submit]", f), () => api.addCapital({ position_id: id, kind: fd.get("kind"), bucket: fd.get("kind") === "distribution" ? fd.get("bucket") : null, amount, on_date: fd.get("on_date"), source: String(fd.get("source") || "").trim(), source_url: String(fd.get("source_url") || "").trim(), notes: String(fd.get("notes") || "").trim() }));
      if (!api.DEMO) await reload(); toast("Recorded"); render(true); }
    catch (x) { err.textContent = x.message; }
  });
  sortable();
  document.querySelectorAll("[data-txdel]").forEach((btn) => holdToConfirm(btn, async () => { try { await api.deleteCapital(btn.dataset.txdel); if (!api.DEMO) await reload(); toast("Entry deleted"); render(true); } catch (x) { toast(x.message); } }));
}

// Gap 8: a fund's own classes and steps (terms version 2). Templates first: pick a layout, then fill in the numbers
// from the fund agreement. Every rate starts empty; nothing is modelled until all are set.
const pctIn = (v) => (fin(v) ? +(v * 100).toFixed(4) : "");
function stepWords(V, t, i) {
  const nm = (codes) => { const xs = (codes || []).map((c) => (V.classes.find((x) => x.code === c) || { name: c }).name); return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] || ""; };
  const p = (x) => (fin(x) ? `${+(x * 100).toFixed(2)}%` : "…%");
  const w = {
    pref: () => `${nm(t.classes)} get the preferred return they're owed`,
    capital: () => `${nm(t.classes)} get their capital back`,
    hold: () => `Nothing goes further until ${nm(t.classes)} are owed nothing`,
    hurdle: () => `${nm(t.classes)} get 100% until their IRR reaches ${p(t.irr)}`,
    split: () => `${p(t.lp_share)} to ${nm(t.classes)}, the rest to the GP${fin(t.until_irr) ? `, until their IRR reaches ${p(t.until_irr)}` : ""}`,
  }[t.type];
  return `Step ${i + 1}: ${w ? w() : t.type}`;
}
function termsDraft(fund) {
  const T = fundTerms(fund.id);
  if (S.termsDraft?.fund === fund.id) return S.termsDraft.v;
  const picked = S.termsTplFund === fund.id && TEMPLATES[S.termsTpl];
  if (T.version === 2 && !picked) return JSON.parse(JSON.stringify(T));
  const tpl = picked || (fundCls(fund.id).some((c) => c.code === "LP") ? TEMPLATES.pref_split : TEMPLATES.four_class);
  const keep = T.version === 2 ? T : {};
  return { version: 2, source: keep.source || "", unit_price: keep.unit_price ?? null, fy_end: keep.fy_end || "12-31", classes: JSON.parse(JSON.stringify(tpl.classes)), tiers: JSON.parse(JSON.stringify(tpl.tiers)) };
}
function termsV2Form(fund) {
  const V = termsDraft(fund), saved = fundTerms(fund.id).version === 2, used = new Set((D.positions || []).filter((p) => p.fund_id === fund.id).map((p) => p.class));
  const probs = problemsV2({ ...V, liquidation: [] });
  const kindName = { preferred: "Preferred", common: "Common", gp: "GP" };
  const clsRows = V.classes.map((c, i) => `<tr><td><div class="inp"><input data-cls="${i}" data-f="name" value="${esc(c.name)}" maxlength="40" aria-label="Name of class ${esc(c.code)}"></div></td><td>${kc(esc(c.code))}</td><td>${kindName[c.kind] || esc(c.kind)}</td>
    <td>${c.kind === "preferred" ? `<div class="inp"><input data-cls="${i}" data-f="pref_rate" inputmode="decimal" value="${pctIn(c.pref_rate)}" placeholder="8" aria-label="Preferred return for ${esc(c.code)}, percent a year"><span class="u">%</span></div>` : NONE}</td>
    <td>${c.kind === "preferred" ? `<div class="inp"><select data-cls="${i}" data-f="pref_schedule" aria-label="When ${esc(c.code)} is paid"><option value="quarterly"${c.pref_schedule === "quarterly" ? " selected" : ""}>Each quarter</option><option value="gp"${c.pref_schedule !== "quarterly" ? " selected" : ""}>When GP pays</option></select></div>` : NONE}</td>
    <td>${c.kind === "preferred" ? `<div class="inp"><select data-cls="${i}" data-f="pref_compound" aria-label="How ${esc(c.code)} accrues"><option value="false"${c.pref_compound ? "" : " selected"}>Simple</option><option value="true"${c.pref_compound ? " selected" : ""}>Compounded yearly</option></select></div>` : NONE}</td></tr>`).join("");
  const stepRows = V.tiers.map((t, i) => `<div class="td-row kf-step"><span class="td-n">${i + 1}</span><span class="td-tx"><b>${esc(stepWords(V, t, i).replace(/^Step \d+: /, ""))}</b></span>
    <span class="kf-step-in">${t.type === "hurdle" ? `<label class="inp"><input data-tier="${i}" data-f="irr" inputmode="decimal" value="${pctIn(t.irr)}" aria-label="IRR for step ${i + 1}, percent"><span class="u">% IRR</span></label>` : ""}
    ${t.type === "split" ? `<label class="inp"><input data-tier="${i}" data-f="lp_share" inputmode="decimal" value="${pctIn(t.lp_share)}" aria-label="Investors' share in step ${i + 1}, percent"><span class="u">% to investors</span></label><label class="inp"><input data-tier="${i}" data-f="until_irr" inputmode="decimal" value="${pctIn(t.until_irr)}" placeholder="None" aria-label="IRR where step ${i + 1} ends, percent"><span class="u">% IRR ends it</span></label>` : ""}</span></div>`).join("");
  const tplPick = `<div class="field" style="grid-column:1/-1"><label for="t-tpl">${saved ? "Layout (changing it starts the classes and steps again; nothing is saved until you press Save terms)" : "Start from"}</label><div class="inp"><select id="t-tpl" data-ttpl>${Object.entries(TEMPLATES).map(([k, t]) => `<option value="${k}"${V.classes.length === t.classes.length && V.classes.every((c, i) => c.code === t.classes[i].code) ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>${used.size ? `<p class="help" style="margin:6px 0 0">This fund has positions in ${[...used].map(esc).join(", ")}. A layout without those classes can't be saved.</p>` : ""}</div>`;
  return `<form class="form" data-termsv2 style="margin-top:16px"><section class="kf-sec">
    <div class="tile"><div class="rp-head kf-tile-h"><h2 class="ut-title">Fund terms</h2><span class="rp-sum kf-quiet">From the fund agreement</span></div><div class="fgrid">${tplPick}
      <div class="field"><label for="t2-up">Unit price</label><div class="inp"><span class="u">$</span><input id="t2-up" data-t2="unit_price" inputmode="decimal" value="${fin(V.unit_price) ? V.unit_price : ""}"></div></div>
      <div class="field"><label for="t2-fy">Fiscal year ends</label><div class="inp"><input id="t2-fy" data-t2="fy_end" value="${esc(V.fy_end || "12-31")}" maxlength="5" placeholder="MM-DD"></div></div>
      <div class="field" style="grid-column:1/-1"><label for="t2-src">Where these terms come from</label><div class="inp"><input id="t2-src" data-t2="source" value="${esc(V.source || "")}" maxlength="300" placeholder="For example: Operating agreement, section 6"></div></div></div></div>
    ${utCard("Classes", `<span class="kf-quiet">set by the layout</span>`, `<table class="ut kf-cls"><thead><tr><th>Name</th><th>Code</th><th>Kind</th><th>Preferred return</th><th>Paid</th><th>Accrues</th></tr></thead><tbody>${clsRows}</tbody></table>`)}
    <section class="td-sec" style="margin-top:4px"><div class="td-card td-list"><div class="rp-head kf-tile-h"><h2 class="ut-title">How money is paid out, in order</h2></div>${stepRows}</div>
      <p class="help" style="margin:10px 0 0">A preferred return is paid no earlier than the end of the first full fiscal year after each contribution. In a liquidation, capital comes back first, then the rest goes by units held.</p></section>
    ${probs.length ? `<p class="help kf-todo" style="margin-top:10px">${kc("Not complete", "due")} ${esc(probs[0])} Nothing is modelled until every number is in.</p>` : ""}
    <div class="err" id="t2err" role="alert"></div><div class="actions"><button class="t-btn kf-natural" type="submit">Save terms</button></div></section></form>`;
}
function wireTermsV2(fund) {
  const f = $("form[data-termsv2]"); if (!f) return;
  const keep = () => { S.termsDraft = { fund: fund.id, v: V }; };
  const V = termsDraft(fund);
  const num = (x) => { const v = amtIn(String(x).replace("%", "")); return v === null ? null : v; };
  $("[data-ttpl]", f)?.addEventListener("change", (e) => { S.termsTpl = e.target.value; S.termsTplFund = fund.id; S.termsDraft = null; render(true); });
  f.querySelectorAll("[data-cls]").forEach((el) => el.addEventListener("change", () => {
    const c = V.classes[+el.dataset.cls], k = el.dataset.f;
    c[k] = k === "name" ? el.value.trim() || c.code : k === "pref_rate" ? (num(el.value) === null ? null : num(el.value) / 100) : k === "pref_compound" ? el.value === "true" : el.value;
    keep(); S.keepFocus = true; render(true);
  }));
  f.querySelectorAll("[data-tier]").forEach((el) => el.addEventListener("change", () => { const v = num(el.value); V.tiers[+el.dataset.tier][el.dataset.f] = v === null ? null : v / 100; keep(); S.keepFocus = true; render(true); }));
  f.querySelectorAll("[data-t2]").forEach((el) => el.addEventListener("change", () => { const k = el.dataset.t2; V[k] = k === "unit_price" ? num(el.value) : el.value.trim(); keep(); S.keepFocus = true; render(true); }));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bad = problemsV2({ ...V, liquidation: [] });
    if (bad.length) return ($("#t2err").textContent = bad[0]);
    try { await api.saveTerms(fund.id, { ...V, version: 2 }); if (!api.DEMO) await reload(); S.termsDraft = null; S.termsTpl = null; S.termsTplFund = null; toast("Terms saved"); render(true); } catch (x) { $("#t2err").textContent = x.message; }
  });
}
// The waterfall: a model of how one distribution would split under the fund's terms.
function waterfallTab(fund) {
  const T = fundTerms(fund.id), F = fundAccounts(fund.id, D, T);
  const W = S.wf || (S.wf = { amount: "", kind: "ordinary" });
  if (!["ordinary", "liquidation"].includes(W.kind)) W.kind = "ordinary";
  const amount = amtIn(W.amount);
  const res = fin(amount) && amount > 0 && F.rows.length ? waterfall(F.rows, amount, W.kind, T) : null;
  const pctV = (v) => (fin(v) ? +(v * 100).toFixed(4) : "");
  const termField = (k, l, isPct = true, note = "") => `<div class="field"><label for="t-${k}">${l}</label><div class="inp">${isPct ? "" : '<span class="u">$</span>'}<input id="t-${k}" data-term="${k}" inputmode="decimal" value="${isPct ? pctV(T[k]) : T[k] ?? ""}"${k === "b_break" ? ' placeholder="Not set"' : ""}>${isPct ? '<span class="u">%</span>' : ""}</div>${note ? `<small class="kf-fnote">${note}</small>` : ""}</div>`;
  const out = res ? utCard("How it splits", `${money(res.amount)} · ${W.kind === "liquidation" ? `liquidation${T.version === 2 ? "" : ""}` : `distribution${T.version === 2 ? "" : ""}`}`,
    `<table class="ut"><thead><tr><th>Investor</th><th>Class</th><th class="num">Preferred return</th><th class="num">Capital back</th><th class="num">Profit</th><th class="num">Total</th></tr></thead><tbody>
    ${res.lines.filter((l) => l.total > 0.005).map((l) => `<tr><td><a class="ut-link" href="#/position/${esc(l.acct.pos.id)}">${esc(l.acct.investor.name)}</a></td><td>${kc(clsName(l.acct.pos))}</td><td class="num">${money(l.pref)}</td><td class="num">${money(l.capital)}</td><td class="num">${money(l.profit)}</td><td class="num"><b>${money(l.total)}</b></td></tr>`).join("")}
    ${res.held ? `<tr><td><b>${esc(res.steps.find((x) => x.held)?.label || "Held")}</b><span class="ut-sub">Stays in the fund as cash</span></td><td class="kf-nil"></td><td class="kf-nil"></td><td class="kf-nil"></td><td class="kf-nil"></td><td class="num"><b>${money(res.held)}</b></td></tr>` : ""}
    ${W.kind === "ordinary" ? `<tr><td>GP share of profit${res.lines.some((l) => l.total > 0.005 && clsOf(l.acct.pos).kind === "gp") ? " (in the GP row above)" : res.gp_in_lines ? "" : `<span class="ut-sub">No GP position is recorded in this fund</span>`}</td><td class="kf-nil"></td><td class="kf-nil"></td><td class="kf-nil"></td><td class="num">${money(res.promote)}</td><td class="num"><b>${money(res.promote)}</b></td></tr>` : ""}</tbody></table>`)
    + (res.notes.length ? `<p class="help" style="margin-top:10px">${res.notes.map(esc).join(" ")}</p>` : "")
    + (W.kind === "ordinary" && res.lines.some((l) => l.total > 0.005) ? `<div class="tile form" style="margin-top:16px"><div class="rp-head kf-tile-h"><h2 class="ut-title">Pay it</h2></div><p class="help" style="margin:0">Download the payment file and pay each line at your bank yourself. It has no bank numbers and moves no money. After your bank confirms, record it here.</p>
      <div class="actions"><button class="kf-btn" type="button" data-payfile>Download payment file</button></div>
      <form class="fgrid" data-paid style="margin-top:10px"><div class="field"><label for="pd-on">Paid on</label><div class="inp"><input id="pd-on" name="on" type="date" required value="${today}"></div></div>
        <div class="field"><label for="pd-src">Bank record</label><div class="inp"><input id="pd-src" name="source" required maxlength="200" placeholder="For example: ACH batch, Dec 31"></div></div>
        <div class="field kf-natural" style="align-self:end"><button class="kf-hold kf-hold-ink" type="button" data-paidgo><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">Hold to record as paid</span></button></div></form><div class="err" id="pderr" role="alert"></div></div>` : "")
    + `<section class="td-sec" style="margin-top:16px"><div class="td-card td-list"><div class="rp-head kf-tile-h"><h2 class="ut-title">Step by step</h2></div>${res.steps.map((s, i) => `<div class="td-row"><span class="td-n">${i + 1}</span><span class="td-tx"><b>${esc(s.label)}</b></span><b>${money(s.amount)}</b></div>`).join("")}</div></section>`
    : `<div class="td-card"><p class="td-empty">${F.rows.length ? "Enter an amount to see how it would split." : "No investors yet. The model splits money across their capital accounts."}</p></div>`;
  return `<div class="tile form" style="margin-bottom:16px"><div class="rp-head kf-tile-h"><h2 class="ut-title">Model a distribution</h2></div>
      <div class="fgrid"><div class="field"><label for="wf-amt">Amount to distribute</label><div class="inp"><span class="u">$</span><input id="wf-amt" data-wf="amount" inputmode="decimal" value="${fin(amount) ? Math.round(amount).toLocaleString("en-US") : esc(W.amount)}"></div></div>
      <div class="field" style="grid-column:1/-1"><label>Kind</label><div class="kd-seg" role="radiogroup" aria-label="Kind of distribution" style="justify-self:start;align-self:start;width:fit-content"><button type="button" role="radio" data-wfkind="ordinary" aria-checked="${W.kind === "ordinary"}">Distribution</button><button type="button" role="radio" data-wfkind="liquidation" aria-checked="${W.kind === "liquidation"}">Liquidation</button></div></div></div>
      <p class="help" style="margin:0">A model only. It isn't a distribution notice or a tax allocation, it doesn't pay anyone, and it isn't advice.</p></div>
    ${out}
    ${savedTerms(fund.id) && T.version !== 2 ? `<form class="form" data-terms style="margin-top:16px"><section class="kf-sec"><div class="tile"><div class="rp-head kf-tile-h"><h2 class="ut-title">Fund terms</h2><span class="rp-sum kf-quiet">From the fund agreement</span></div><div class="fgrid">
      ${termField("a_pref", "Class A and A+ preferred return, per year")}${termField("b_hurdle", "Class B IRR before the GP shares")}
      ${termField("b_split_1", "Class B share, step 4")}${termField("b_split_2", "Class B share, step 5")}
      ${termField("b_break", "Class B IRR where step 5 starts", true, `${kc("Not set", "due")} Leave empty if the fund agreement doesn't set it.`)}
      <div class="field"><label for="t-comp">Preferred return accrues</label><div class="inp"><select id="t-comp" data-term-comp><option value="false"${T.a_pref_compound ? "" : " selected"}>Simple</option><option value="true"${T.a_pref_compound ? " selected" : ""}>Compounded yearly</option></select></div><small class="kf-fnote">${kc("Not set", "due")} Simple unless the fund agreement says otherwise.</small></div>${termField("unit_price", "One unit", false)}
      <div class="field" style="grid-column:1/-1"><label for="t-source">Where these terms come from</label><div class="inp"><input id="t-source" data-term-src value="${esc(T.source)}" maxlength="300"></div></div></div>
      <p class="help" style="margin:12px 0 0">Distribution order: 1 Class A and A+ preferred return from each contribution's date, each contribution's paid no earlier than the end of the first full fiscal year after it (Class A then quarterly; Class A+ when the GP distributes); 2 Class A and A+ capital back; 3 Class B 100% until each unit's IRR reaches the hurdle; 4 and 5 Class B and the GP split the rest. Class B and the GP are paid only when nothing is owed to Class A and A+, payable or not; until then the rest is held in the fund. Capital back is split across Class A and A+ pro rata; inside one holder, oldest contribution first (convention). Class A and A+ get nothing after step 2. Liquidation: positive capital accounts first, then by Percentage Interest. The fund charges no asset management, acquisition or disposition fee; record GP compensation on the GP's position.</p></div></section>
      <div class="err" id="terr" role="alert"></div><div class="actions"><button class="t-btn kf-natural" type="submit">Save terms</button></div></form>` : termsV2Form(fund)}`;
}
function wireWaterfall(fund) {
  wireTermsV2(fund);
  const T = fundTerms(fund.id), amt0 = amtIn(S.wf?.amount);
  const res = fin(amt0) && amt0 > 0 ? waterfall(fundAccounts(fund.id, D, T).rows, amt0, S.wf.kind, T) : null;
  $("[data-payfile]")?.addEventListener("click", () => res && paymentCsv(fund, res));
  sortable();
  const pf = $("form[data-paid]"); pf?.addEventListener("submit", (e) => e.preventDefault());
  if (pf) holdToConfirm($("[data-paidgo]", pf), async () => {
    const go = $("[data-paidgo]", pf), fail = (m) => { go.classList.remove("done"); $("#pderr").textContent = m; };
    const fd = new FormData(pf), src = String(fd.get("source") || "").trim();
    if (!fd.get("on")) return fail("Enter the date it was paid.");
    if (!src) return fail("Name the bank record.");
    try { const r2 = waterfall(fundAccounts(fund.id, D, T, fd.get("on")).rows, amt0, S.wf.kind, T, fd.get("on")); await recordPaid(r2, fd.get("on"), src); if (!api.DEMO) await reload(); S.wf.amount = ""; toast("Recorded as paid"); render(true); }
    catch (x) { fail(x.message); }
  });
  const amt = $("[data-wf=amount]");
  amt?.addEventListener("input", () => { S.wf.amount = amt.value; S.keepFocus = true; render(true); });
  document.querySelectorAll("[data-wfkind]").forEach((b) => b.addEventListener("click", () => { S.wf.kind = b.dataset.wfkind; render(true); }));
  $("form[data-terms]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const t = { source: $("[data-term-src]").value.trim() };
    for (const i of e.target.querySelectorAll("[data-term]")) { const v = amtIn(i.value.replace("%", "")); if (v === null) continue; if (!Number.isFinite(v)) return ($("#terr").textContent = "Use numbers only."); t[i.dataset.term] = i.dataset.term === "unit_price" ? v : v / 100; }
    if (!$("[data-term=b_break]").value.trim()) t.b_break = null;
    t.a_pref_compound = $("[data-term-comp]").value === "true";
    try { await api.saveTerms(fund.id, t); if (!api.DEMO) await reload(); toast("Terms saved"); render(true); } catch (x) { $("#terr").textContent = x.message; }
  });
}

// Quarterly report: one page for the fund, then one statement per investor. For the owner to check, print or save as PDF.
function reportPage(fund, q, only) {
  const T = fundTerms(fund.id);
  q = /^\d{4}-Q[1-4]$/.test(q || "") ? q : lastFullQuarter();
  const { start, end } = quarterRange(q);
  const before = addDays(start, -1);
  const Fend = fundAccounts(fund.id, D, T, end), Fstart = fundAccounts(fund.id, D, T, before);
  const all = buildingsOf(fund.id).map(withActuals), counted = all.filter(inFundTotals);
  const months = [0, 1, 2].map((i) => addMonths(start.slice(0, 7), i));
  const bRows = counted.map((b) => {
    const k = buildingKpis(b, months[2]);
    const m = k.months.slice(-3);
    const act = m.every((x) => x.actual) ? m.reduce((s, x) => s + x.actual.noi, 0) : null;
    const plan = m.every((x) => x.plan) ? m.reduce((s, x) => s + x.plan.noi, 0) : null;
    const rent = months.map((ym) => b.actuals.find((r) => r.month === ym)?.rent_collected);
    return { b, act, plan, rent: rent.every(fin) ? rent.reduce((s, v) => s + +v, 0) : null, rentMonths: rent.filter(fin).length };
  });
  const inQ = (D.capital_txns || []).filter((t) => posOf(t.position_id)?.fund_id === fund.id && t.on_date >= start && t.on_date <= end);
  const sumK = (k, b) => inQ.filter((t) => t.kind === k && (!b || t.bucket === b)).reduce((s, t) => s + t.amount, 0);
  const debt = all.flatMap((b) => loansOf(b.id)).concat(fundLoansOf(fund.id)).filter(loanActive).reduce((s, l) => s + (+l.balance || 0), 0);
  const opts = Array.from({ length: 8 }, (_, i) => { let y = +q.slice(0, 4), k = +q.slice(-1) - i + 1; while (k < 1) { k += 4; y--; } while (k > 4) { k -= 4; y++; } return `${y}-Q${k}`; }).filter((x) => x <= quarterOf(today));
  const entity = fund.entity || fund.name, qLabel = q.replace("-", " ");
  // Fuller report (AppFolio public page B, our own design): a cover with the company's logo, the buildings against plan,
  // capital since the start and by class. Every figure comes from the same records as before; nothing is sent.
  const co = SP().company || {}, logo = co.logo && !api.DEMO ? `/api/settings/logo?v=${encodeURIComponent(co.logo)}` : "";
  const prefRow = prefOwedLabel(Fend.classes);
  const vsPlan = (r) => (fin(r.act) && fin(r.plan) ? r.act - r.plan : null);
  const bTot = bRows.length && bRows.every((r) => fin(vsPlan(r))) ? { act: bRows.reduce((s, r) => s + r.act, 0), plan: bRows.reduce((s, r) => s + r.plan, 0) } : null;
  const signed = (v) => (fin(v) ? (v < 0 ? "−" + money(-v) : "+" + money(v)) : "–");
  const note = `<p class="help kf-rnote">Pre-tax and unaudited. Tax documents come from the fund's CPA. This is not an offer to sell or a solicitation to buy any security, and it is not investment advice.</p>`;
  const kv = (rows) => `<table class="kf-kv"><tbody>${rows.map(([l, v, strong]) => `<tr${strong ? ' class="kf-kv-t"' : ""}><td>${strong ? `<b>${l}</b>` : l}</td><td class="num">${strong ? `<b>${v}</b>` : v}</td></tr>`).join("")}</tbody></table>`;
  const stmt = (r) => {
    const s0 = Fstart.rows.find((x) => x.pos.id === r.pos.id);
    const tq = r.txns.filter((t) => t.on_date >= start);
    const c = tq.filter((t) => t.kind === "contribution").reduce((s, t) => s + t.amount, 0);
    const d = (b) => tq.filter((t) => t.kind === "distribution" && t.bucket === b).reduce((s, t) => s + t.amount, 0);
    return `<section class="kf-stmt">${only ? "" : `<div class="kf-noprint kf-stmt-act"><a class="t-btn" href="#/fund/${esc(fund.id)}/report?q=${q}&only=${esc(r.pos.id)}">Print this statement alone</a></div>`}${logo ? `<img class="kf-slogo" src="${logo}" alt="">` : ""}<p class="kf-eyebrow">${esc(entity)} · ${qLabel} · Investor statement</p>
      <div class="kf-stmt-h"><h2>${esc(r.investor.name)}</h2><span class="kc due">Draft</span></div>
      <p class="help" style="margin:0 0 10px">${clsName(r.pos)} · ${esc(fund.name)} · ${esc(fmtDate(start))} to ${esc(fmtDate(end))}</p>
      ${kv([[`Capital in at ${esc(fmtDate(before))}`, money(s0?.unreturned ?? 0)], ["Contributions this quarter", money(c)], ["Capital returned this quarter", d("capital") ? "−" + money(d("capital")) : money(0)],
        [`Capital in at ${esc(fmtDate(end))}`, money(r.unreturned), 1],
        ...(isPrefPos(r.pos) ? [[`Preferred return accrued to ${esc(fmtDate(end))}`, money(r.pref_accrued)], ["Preferred return paid, all time", money(r.pref_paid)], ["Preferred return owed", money(r.pref_owed), 1], ["Of which payable at quarter end", money(r.pref_due)], [r.pref_schedule === "quarterly" ? "Paid quarterly; next payment" : "Paid", r.pref_schedule === "quarterly" ? (r.next_pref_on ? esc(fmtDate(r.next_pref_on)) : "–") : "When the GP distributes"]] : []),
        ["Paid out this quarter", money(d("pref") + d("capital") + d("profit"))], ["Paid out since the start", money(r.distributed)], ["Share of the fund's capital", pct(r.share)]])}
      ${note}</section>`;
  };
  const one = only ? Fend.rows.find((r) => r.pos.id === only) : null;
  const pageStyle = `<style id="kf-page">@page { size: letter; margin: 0.7in 0.6in; @top-left { content: "DRAFT · ${esc(fund.name).replace(/"/g, "")} · ${qLabel}${one ? " · investor statement" : ""}"; font: 600 8.5pt system-ui, sans-serif; color: #555; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8.5pt system-ui, sans-serif; color: #555; } @bottom-left { content: "${esc(entity).replace(/"/g, "")} · pre-tax, unaudited"; font: 8.5pt system-ui, sans-serif; color: #555; } }</style>`;
  frame("funds", `${pageStyle}${fundPending(fund.id).length ? '<div class="kf-wm" aria-hidden="true">DRAFT</div>' : ""}<div class="kf-noprint">${head(one ? `Statement: ${one.investor.name}` : `Quarterly report`, `${esc(fund.name)} · for you to check before anything goes to an investor`, one ? [`#/fund/${fund.id}/report?q=${q}`, "Quarterly report"] : [`#/fund/${fund.id}/investors`, fund.name])}
      <div class="kf-bar"><div class="kf-bar-l"><div class="kd-seg" role="group" aria-label="Quarter">${opts.slice().reverse().map((x) => `<a href="#/fund/${esc(fund.id)}/report?q=${x}"${x === q ? ' aria-current="page"' : ""}>${x.replace("-", " ")}</a>`).join("")}</div></div>
      <div class="actions"><button class="kf-btn" type="button" data-print>Print or save as PDF</button></div></div></div>
    ${one ? `<article class="kf-report kf-one">${stmt(one)}</article>` : ""}<article class="kf-report"${one ? " hidden" : ""}>
      <section class="kf-cover">${logo ? `<img class="kf-clogo" src="${logo}" alt="${esc(co.name || "")}">` : ""}<p class="kf-eyebrow">${esc(co.name || entity)}</p>
        <h1>${esc(fund.name)}</h1><p class="kf-cover-q">Quarterly report · ${qLabel}</p><p class="help">${esc(entity)} · ${esc(fmtDate(start))} to ${esc(fmtDate(end))} · prepared ${esc(fmtDate(today))}</p>
        <span class="kc due">Draft</span><p class="help kf-cover-c">Contents: the fund this quarter, buildings against plan, capital, then ${Fend.rows.length === 1 ? "one investor statement" : `${Fend.rows.length} investor statements`}.</p></section>

      <div class="td-figs kf-rfigs"><div class="td-fig"><span>Buildings</span><b>${counted.length}</b><small>${counted.reduce((s, b) => s + (b.plan ? unitMix(b.plan).totals.units : 0), 0)} units</small></div>
        <div class="td-fig"><span>Capital in</span><b>${money(Fend.totals.unreturned)}</b><small>${money(sumK("contribution"))} contributed this quarter</small></div>
        <div class="td-fig"><span>Loans owed</span><b>${money(debt)}</b><small>Latest recorded balances</small></div></div>
      <section class="kf-sec kf-rsec"><div class="kf-sec-h"><h2>Buildings this quarter</h2><span class="aside">NOI shows only for months with rent and every expense recorded</span></div>
      ${bRows.length ? "" : `<p class="help">No buildings counted in this fund yet.</p>`}<table class="ut kf-rtab"${bRows.length ? "" : " hidden"}><thead><tr><th>Building</th><th>Status</th><th class="num">Rent collected</th><th class="num">NOI, actual</th><th class="num">NOI, plan</th><th class="num">Against plan</th></tr></thead><tbody>
      ${bRows.map((r) => `<tr><td><span class="ut-main">${esc(r.b.name)}</span></td><td>${esc(statusLabel(r.b.status))}</td><td class="num">${fin(r.rent) ? money(r.rent) : r.rentMonths ? `${r.rentMonths} of 3 months` : NONE}</td><td class="num">${fin(r.act) ? money(r.act) : "Not complete"}</td><td class="num">${money(r.plan)}</td><td class="num">${signed(vsPlan(r))}</td></tr>`).join("")}${bTot ? `<tr class="kf-rtot"><td><b>All buildings</b></td><td></td><td></td><td class="num"><b>${money(bTot.act)}</b></td><td class="num"><b>${money(bTot.plan)}</b></td><td class="num"><b>${signed(bTot.act - bTot.plan)}</b></td></tr>` : ""}</tbody></table></section>
      <section class="kf-sec kf-rsec"><div class="kf-sec-h"><h2>Capital this quarter</h2></div>
      ${kv([["Contributions", money(sumK("contribution"))], ["Preferred return paid", money(sumK("distribution", "pref"))], ["Capital returned", money(sumK("distribution", "capital"))], ["Profit paid", money(sumK("distribution", "profit"))], ...(prefRow ? [[esc(prefRow), money(Fend.totals.pref_owed), 1]] : [])])}</section>
      <section class="kf-sec kf-rsec"><div class="kf-sec-h"><h2>Capital since the start</h2><span class="aside">To ${esc(fmtDate(end))}</span></div>
      ${kv([["Committed", money(Fend.totals.committed)], ["Contributed", money(Fend.totals.contributed)], ["Paid out", money(Fend.totals.distributed)], ["Capital in", money(Fend.totals.unreturned), 1]])}</section>
      ${Fend.classes.some((c) => Fend.totals.by_class[c.code]?.positions) ? `<section class="kf-sec kf-rsec"><div class="kf-sec-h"><h2>By class</h2><span class="aside">The fund's own classes</span></div>
      <table class="ut kf-rtab"><thead><tr><th>Class</th><th class="num">Positions</th><th class="num">Contributed</th><th class="num">Paid out</th><th class="num">Capital in</th><th class="num">Preferred return owed</th></tr></thead><tbody>
      ${Fend.classes.filter((c) => Fend.totals.by_class[c.code]?.positions).map((c) => { const t = Fend.totals.by_class[c.code]; return `<tr><td><span class="ut-main">${esc(c.name || c.code)}</span></td><td class="num">${t.positions}</td><td class="num">${money(t.contributed)}</td><td class="num">${money(t.distributed)}</td><td class="num">${money(t.unreturned)}</td><td class="num">${t.pref_owed === null ? NONE : money(t.pref_owed)}</td></tr>`; }).join("")}</tbody></table></section>` : ""}
      ${note}${fundPending(fund.id).length ? `<p class="help"><b>Draft.</b> ${fundPending(fund.id).map(esc).join(" ")}</p>` : ""}
      ${Fend.rows.length ? Fend.rows.map(stmt).join("") : `<p class="help">No investors recorded yet, so there are no statements.</p>`}
    </article>`);
  sortable();
  $("[data-print]")?.addEventListener("click", () => window.print());
}
// Fund structure (AppFolio public page A: "visualize complex fund structures"; our own design). Who owns the fund, by the
// fund's own classes (gap 8), the fund itself, and what it owns: buildings, the entity Keeps House names as owner, and
// loans. Read only; every figure comes from the same records as the fund pages.
const KIND_WORD = { preferred: "Preferred return", common: "Shares the upside", gp: "General partner" };
function structurePage(fund) {
  const T = fundTerms(fund.id), F = fundAccounts(fund.id, D, T, today);
  const cls = F.classes.map((c) => ({ c, t: F.totals.by_class[c.code] || {}, rows: F.rows.filter((r) => r.pos.class === c.code) }));
  const bs = buildingsOf(fund.id), fl = fundLoansOf(fund.id).filter((l) => !l.building_id && loanActive(l));
  const owed = (ls) => ls.filter(loanActive).reduce((s, l) => s + (+l.balance || 0), 0);
  const names = (rows) => { const n = rows.map((r) => r.investor.name).sort((x, y) => x.localeCompare(y)); return n.length ? `<p class="kf-st-names">${n.slice(0, 6).map(esc).join(", ")}${n.length > 6 ? ` and ${n.length - 6} more` : ""}</p>` : `<p class="kf-st-names kf-quiet">No positions yet</p>`; };
  const clsCard = ({ c, t, rows }) => `<a class="kf-st-node" href="#/fund/${esc(fund.id)}/investors"><span class="kf-st-k">${esc(KIND_WORD[c.kind] || "")}${c.kind === "preferred" && fin(c.pref_rate) ? ` · ${pct(c.pref_rate)}` : ""}</span>
    <b>${esc(c.name || c.code)}</b><span class="kf-st-v">${money(t.unreturned || 0)} capital in · ${plural(t.positions || 0, "position")}</span>${F.totals.unreturned ? `<span class="kf-st-bar" aria-hidden="true"><i style="width:${Math.round(((t.unreturned || 0) / F.totals.unreturned) * 100)}%"></i></span><span class="kf-st-v">${pct((t.unreturned || 0) / F.totals.unreturned)} of the fund's capital</span>` : ""}${names(rows)}</a>`;
  const bCard = (b) => { const ls = loansOf(b.id); return `<a class="kf-st-node" href="#/b/${esc(b.id)}"><span class="kf-st-k">${esc(statusLabel(b.status))}</span><b>${esc(b.name)}</b>
    ${b.kh_owner ? `<span class="kf-st-v">Held by ${esc(b.kh_owner)}</span>` : ""}<span class="kf-st-v">${ls.filter(loanActive).length ? `${plural(ls.filter(loanActive).length, "loan")} · ${money(owed(ls))} owed` : "No loans recorded"}</span></a>`; };
  frame("funds", `${head("Structure", `${esc(fund.name)} · who owns the fund and what it owns`, [`#/fund/${fund.id}/investors`, fund.name])}
    <div class="kf-st" role="group" aria-label="Fund structure">
      <section class="kf-st-col"><h2 class="kf-st-h">Owners, by class</h2>${cls.map(clsCard).join("") || `<p class="help">No classes yet. Add them on the fund's Terms tab.</p>`}</section>
      <section class="kf-st-col kf-st-mid"><h2 class="kf-st-h">The fund</h2><div class="kf-st-node kf-st-fund"><span class="kf-st-k">${esc(fund.entity || "Fund")}</span><b>${esc(fund.name)}</b>
        <span class="kf-st-v">${money(F.totals.unreturned)} capital in</span><span class="kf-st-v">${plural(F.rows.length, "position")} · ${plural(new Set(F.rows.map((r) => r.pos.investor_id)).size, "investor")}</span>
        ${fund.started_on ? `<span class="kf-st-v">Since ${esc(fmtDate(fund.started_on))}</span>` : ""}</div>
        ${fl.length ? `<div class="kf-st-node kf-st-loan"><span class="kf-st-k">Fund loans</span><b>${money(owed(fl))} owed</b><span class="kf-st-v">${plural(fl.length, "loan")} in the fund's name</span></div>` : ""}</section>
      <section class="kf-st-col"><h2 class="kf-st-h">What it owns</h2>${bs.map(bCard).join("") || `<p class="help">No buildings in this fund yet.</p>`}</section>
    </div>
    <p class="help kf-st-note">Capital in is money contributed and not yet returned, as of today. Loans show the latest recorded balance.</p>`);
  stLinks(); window.removeEventListener("resize", stLinks); window.addEventListener("resize", stLinks);
}
// The lines from each owner class and each building to the fund, drawn over the grid (wide screens only).
function stLinks() {
  const g = $(".kf-st"); if (!g) return window.removeEventListener("resize", stLinks);
  $(".kf-st-svg", g)?.remove();
  const fund = $(".kf-st-fund", g); if (!fund || getComputedStyle(g).gridTemplateColumns.split(" ").length < 3) return;
  const G = g.getBoundingClientRect(), F = fund.getBoundingClientRect(), fy = F.top + F.height / 2 - G.top;
  const path = (x1, y1, x2, y2) => { const mx = (x1 + x2) / 2; return `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`; };
  const ps = [];
  for (const n of g.querySelectorAll(".kf-st-col:first-child .kf-st-node")) { const r = n.getBoundingClientRect(); ps.push(path(r.right - G.left, r.top + r.height / 2 - G.top, F.left - G.left, fy)); }
  for (const n of g.querySelectorAll(".kf-st-col:last-child .kf-st-node")) { const r = n.getBoundingClientRect(); ps.push(path(F.right - G.left, fy, r.left - G.left, r.top + r.height / 2 - G.top)); }
  g.insertAdjacentHTML("afterbegin", `<svg class="kf-st-svg" aria-hidden="true" width="${G.width}" height="${G.height}">${ps.join("")}</svg>`);
}
const addDays = (d, k) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };

// ---------- phase 3: portal access, documents, emails, payment files ----------
const DOC_TYPES = ".pdf,.png,.jpg,.jpeg,.csv,.xlsx,.docx";
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const SIGN_LBL = { draft: "Draft", sent: "Sent", signed: "Signed" };
function signCell(d, all) {
  if (d.signed_from) { const o = all.find((x) => x.id === d.signed_from) || (D.documents || []).find((x) => x.id === d.signed_from); return `<span class="ut-sub kf-signof">Signed copy${o ? ` of ${esc(o.title)}` : ""}</span>`; }
  if (!d.investor_id) return `<span class="ut-sub kf-nowrap">Tracked per investor</span>`;
  if (d.sign_status === "signed") { const c = (D.documents || []).find((x) => x.id === d.signed_doc_id);
    return `<div class="kf-signcell">${kc("Signed", "ok")}<span class="ut-sub">${esc(fmtDate(d.signed_at))}</span>${c && !api.DEMO ? `<a class="ut-link kf-signlink" href="/api/documents/${esc(c.id)}/file" target="_blank" rel="noopener">Signed copy</a>` : ""}</div>`; }
  const ro = viewOnly();
  // State first, then the action: switch, "Sent Dec 11" 6px under it, then Add signed copy.
  return `<div class="kf-signstack"><div class="kd-seg kd-sm" role="radiogroup" aria-label="Signature">${[["", "None"], ["draft", "Draft"], ["sent", "Sent"]].map(([v, l]) => `<button type="button" role="radio" data-docsign="${esc(d.id)}" data-v="${v}" aria-checked="${(d.sign_status || "") === v}"${ro ? " disabled" : ""}>${l}</button>`).join("")}</div>
    ${d.sign_status === "sent" && d.sign_sent_at ? `<span class="ut-sub kf-sentline">Sent ${esc(fmtDate(d.sign_sent_at))}</span>` : ""}${d.sign_status && !ro ? `<button class="t-btn kf-signbtn" type="button" data-signup="${esc(d.id)}">Add signed copy</button>` : ""}</div>`;
}
function signForm(d) {
  return `<tr class="kf-signrow" data-signrow="${esc(d.id)}" hidden><td colspan="5"><form class="kf-signform" data-signform="${esc(d.id)}">
    <div class="field"><span class="lab">Signed file (PDF or image, 20 MB max)</span><div class="kf-filepick"><label class="t-btn filebtn">Choose a file<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg" class="sr"></label><span class="mute" data-fname>No file chosen</span></div></div>
    <div class="field"><label for="sg-on-${esc(d.id)}">Date signed</label><div class="inp"><input id="sg-on-${esc(d.id)}" name="signed_on" type="date" value="${today}" max="${today}"></div></div>
    <p class="help">It's filed to ${esc(invOf(d.investor_id)?.name || "this investor")} and stays Hidden until you share it.</p><div class="err" role="alert"></div>
    <div class="actions"><button class="t-btn" type="button" data-signcancel="${esc(d.id)}">Cancel</button><button class="kf-btn" type="submit">Save signed copy</button></div></form></td></tr>`;
}
function docRows(list) {
  return list.length ? `<table class="ut"><thead><tr><th>Document</th><th>Who sees it</th><th class="kf-signcol">Signature</th><th>Shared</th><th></th></tr></thead><tbody>${list.map((d) => `<tr>
    <td><span class="ut-main">${api.DEMO ? esc(d.title) : `<a class="ut-link" href="/api/documents/${esc(d.id)}/file" target="_blank" rel="noopener">${esc(d.title)}</a>`}</span><span class="ut-sub">${esc(d.file_name)} · ${kb(d.size)} · ${esc(fmtDate(d.uploaded_at))}</span></td>
    <td>${d.investor_id ? esc(invOf(d.investor_id)?.name || "One investor") : "Every investor in the fund"}</td>
    <td>${signCell(d, list)}</td>
    ${d.doc_type === "k1" ? `<td><span class="ut-sub kf-nowrap">Private · K-1</span></td>` : `<td><div class="kd-seg kd-sm" role="radiogroup" aria-label="Shared"><button type="button" role="radio" data-docshare="${esc(d.id)}" data-v="0" aria-checked="${!d.shared}">Hidden</button><button type="button" role="radio" data-docshare="${esc(d.id)}" data-v="1" aria-checked="${!!d.shared}">Shared</button></div></td>`}
    <td class="num"><button class="kf-hold kf-hold-sm" type="button" data-docdel="${esc(d.id)}"><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">Hold to delete</span></button></td></tr>${d.sign_status && d.sign_status !== "signed" && !d.signed_from ? signForm(d) : ""}`).join("")}</tbody></table>` : `<p class="td-empty kf-empty">No documents yet.</p>`;
}
function docUpload(fund, investorId) {
  return D.docs_ready || api.DEMO ? `<form class="tile form" data-docup style="margin-top:12px"><b>Add a document</b><div class="fgrid">
    <div class="field"><label for="du-title">Title</label><div class="inp"><input id="du-title" name="title" maxlength="160" placeholder="For example: Q4 2026 letter"></div></div>
    <div class="field"><span class="lab">File (PDF, Word, Excel, CSV or image, 20 MB max)</span><div class="kf-filepick"><label class="t-btn filebtn" for="du-file">Choose a file<input id="du-file" name="file" type="file" accept="${DOC_TYPES}" class="sr"></label><span class="mute" data-fname>No file chosen</span></div></div></div>
    <input type="hidden" name="fund_id" value="${esc(fund.id)}"><input type="hidden" name="investor_id" value="${esc(investorId || "")}">
    <p class="help" style="margin:0">It stays hidden until you mark it Shared. ${investorId ? "Only this investor will see it." : "Every investor in the fund will see it."}</p>
    <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit">Upload</button></div></form>` : `<p class="help">Document storage isn't set up yet. Add the DOCS storage (a KV namespace) in wrangler.jsonc.</p>`;
}
function wireDocs() {
  document.querySelectorAll("[data-docshare]").forEach((b) => b.addEventListener("click", async () => { try { await api.updateDocument(b.dataset.docshare, { shared: b.dataset.v === "1" }); if (!api.DEMO) await reload(); toast(b.dataset.v === "1" ? "Shared" : "Hidden"); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-docdel]").forEach((b) => holdToConfirm(b, async () => { try { await api.deleteDocument(b.dataset.docdel); if (!api.DEMO) await reload(); toast("Document deleted"); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-docsign]").forEach((b) => b.addEventListener("click", async () => { if (b.getAttribute("aria-checked") === "true") return; try { await api.setDocSign(b.dataset.docsign, b.dataset.v || null); if (!api.DEMO) await reload(); toast(b.dataset.v ? `Marked ${SIGN_LBL[b.dataset.v]}` : "Signature tracking off"); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-signup]").forEach((b) => b.addEventListener("click", () => { const r = $(`[data-signrow="${b.dataset.signup}"]`); if (r) { r.hidden = false; $("input[type=file]", r)?.focus(); } }));
  document.querySelectorAll("[data-signcancel]").forEach((b) => b.addEventListener("click", () => { const r = $(`[data-signrow="${b.dataset.signcancel}"]`); if (r) r.hidden = true; }));
  document.querySelectorAll("form[data-signform]").forEach((sf) => {
    $("input[type=file]", sf).addEventListener("change", (e) => { $("[data-fname]", sf).textContent = e.target.files[0]?.name || "No file chosen"; $(".err", sf).textContent = ""; });
    sf.addEventListener("submit", async (e) => {
      e.preventDefault(); const fd = new FormData(sf); const file = fd.get("file");
      if (!file || !file.size) return ($(".err", sf).textContent = "Choose the signed file.");
      if (file.size > 20971520) return ($(".err", sf).textContent = "Files up to 20 MB.");
      if (String(fd.get("signed_on") || "") > today) return ($(".err", sf).textContent = "The signed date can't be in the future.");
      try { await withProgress($("button[type=submit]", sf), () => api.uploadSigned(sf.dataset.signform, fd)); if (!api.DEMO) await reload(); toast("Signed copy saved"); render(true); } catch (x) { $(".err", sf).textContent = x.message; }
    });
  });
  const f = $("form[data-docup]"); if (f) $("#du-file", f).addEventListener("change", (e) => { $("[data-fname]", f).textContent = e.target.files[0]?.name || "No file chosen"; });
  if (f) f.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(f); const file = fd.get("file");
    if (!file || !file.size) return ($(".err", f).textContent = "Choose a file.");
    if (file.size > 20971520) return ($(".err", f).textContent = "Files up to 20 MB.");
    try { await withProgress($("button[type=submit]", f), () => api.uploadDocument(fd)); if (!api.DEMO) await reload(); toast("Uploaded"); render(true); } catch (x) { $(".err", f).textContent = x.message; }
  });
}
// The investor's portal settings, on their position page.
function portalSec(inv, fund) {
  const docs = (D.documents || []).filter((d) => d.investor_id === inv.id);
  const host = D.portal_host ? `https://${D.portal_host}` : "the investor portal";
  return `<section class="kf-sec" style="margin-top:22px"><div class="kf-sec-h"><h2>Investor portal</h2><span class="aside">Read only</span></div><div class="tile">
    <form class="fgrid" data-invemail><div class="field"><label for="pi-email">Email for sign-in codes</label><div class="inp"><input id="pi-email" name="email" type="email" value="${esc(inv.email || "")}" maxlength="160"></div></div>
      <div class="field kf-natural" style="align-self:end"><button class="t-btn" type="submit">Save email</button></div></form>
    <div class="kv" style="margin-top:12px"><span class="k"><b>Access</b><small>${inv.portal_on ? `On since ${esc(fmtDate(inv.portal_on_at || today))}. They sign in at ${esc(host)} with a code sent to their email.` : "Off. They can't sign in."}</small></span>
      <span class="v"><div class="kd-seg kd-sm" role="radiogroup" aria-label="Portal access"><button type="button" role="radio" data-portal="0" aria-checked="${!inv.portal_on}">Off</button><button type="button" role="radio" data-portal="1" aria-checked="${!!inv.portal_on}">On</button></div></span></div>
    ${PUB ? "" : `<div class="actions" style="margin-top:12px"><a class="t-btn" href="portal.html?${api.DEMO ? "demo" : "preview"}=${esc(inv.id)}" target="_blank" rel="noopener">See what they see</a></div>`}
    <div class="kv" style="margin-top:12px"><span class="k"><b>Recent activity</b><small data-plog>Loading…</small></span></div>
    <p class="help" style="margin:10px 0 0">Before anyone gets access: a security review, a full leak check and your OK. Turning access off signs them out at once.</p></div>
    <div class="card ut-card" style="margin-top:14px"><div class="rp-head"><h2 class="ut-title">Their documents</h2><span class="rp-sum">Fund-wide documents are on the fund's Documents page</span></div><div class="rp-wrap">${docRows(docs)}</div></div>
    ${docUpload(fund, inv.id)}</section>`;
}
function wirePortal(inv) {
  document.querySelectorAll("[data-portal]").forEach((b) => b.addEventListener("click", async () => {
    const on = b.dataset.portal === "1"; if (on === !!inv.portal_on) return;
    try { await api.setPortal(inv.id, on); if (!api.DEMO) await reload(); toast(on ? "Portal access on" : "Portal access off"); render(true); } catch (x) { toast(x.message); }
  }));
  $("form[data-invemail]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const email = String(new FormData(e.target).get("email") || "").trim();
    try { await api.saveInvestor({ id: inv.id, name: inv.name, email, kind: inv.kind, notes: inv.notes || "" }); if (!api.DEMO) await reload(); toast("Email saved"); render(true); } catch (x) { toast(x.message); }
  });
  const LBL = { signed_in: "Signed in", viewed: "Viewed", downloaded: "Downloaded", code_sent: "Code sent", code_wrong: "Wrong code", code_failed: "Code email failed", code_limited: "Too many codes", access_on: "Access turned on", access_off: "Access turned off" };
  api.portalLog(inv.id).then((r) => { const el = $("[data-plog]"); if (el) el.innerHTML = r.log.length ? r.log.slice(0, 8).map((l) => `${esc(LBL[l.event] || l.event)}${l.detail && l.event !== "access_on" && l.event !== "access_off" ? ` · ${esc(l.detail)}` : ""} · ${esc(fmtDate(l.at))}`).join("<br>") : "Nothing yet."; }).catch(() => {});
  wireDocs();
}

// Fund documents (shared with every investor in the fund) and per-investor documents, in one list.
function documentsPage(fund) {
  const docs = (D.documents || []).filter((d) => d.fund_id === fund.id);
  frame("funds", `${head("Documents", `${esc(fund.name)} · ${PUB ? "kept with each fund and investor" : "shown in the investor portal only when Shared"}`, [`#/fund/${fund.id}/investors`, "Investors"])}
    <div class="card ut-card"><div class="rp-wrap">${docRows(docs)}</div></div>${docUpload(fund, null)}`);
  sortable(); wireDocs();
}

// Emails: the owner writes them, reviews each draft, and presses Send on each one. Nothing is sent automatically.
function emailsPage(fund) {
  const pos = (D.positions || []).filter((p) => p.fund_id === fund.id);
  const invs = [...new Map(pos.map((p) => [p.investor_id, invOf(p.investor_id)])).values()].filter(Boolean);
  const mails = (D.emails || []).filter((e) => e.fund_id === fund.id);
  const drafts = mails.filter((e) => e.status !== "sent"), sent = mails.filter((e) => e.status === "sent");
  const callsHtml = callsCard(fund, pos, mails);
  // One email per row: who it goes to, then the subject and the full message at full width, then the actions.
  const row = (e, k) => `<li class="kf-mail"><div class="kf-mail-to"><b>${esc(invOf(e.investor_id)?.name || e.to_email)}</b><span>${esc(e.to_email)}</span></div>
    <div class="kf-mail-msg"><b>${esc(e.subject)}</b><p class="kf-mailbody">${esc(e.body)}</p>${e.error ? kc("Failed: " + e.error, "bad") : ""}</div>
    <div class="kf-mail-acts"><button class="t-btn" type="button" data-preview="${esc(e.id)}">Preview</button>${e.status === "sent" ? `<span class="mute">Sent ${esc(fmtDate(e.sent_at))}</span>` : `<button class="t-btn" type="button" data-maildel="${esc(e.id)}">Delete</button><button class="${!S.callForm && k === 0 ? "kf-btn" : "t-btn"}" type="button" data-send="${esc(e.id)}"${D.mail_ready ? "" : ` disabled aria-describedby="nosend"`}>Send</button>${D.mail_ready ? "" : `<span class="mute kf-why" id="nosend">Sending isn't connected</span>`}`}</div></li>`;
  frame("funds", `${head("Emails", `${esc(fund.name)} · from hello@keepstally.com`, [`#/fund/${fund.id}/investors`, "Investors"])}
    <div class="tile kf-notice">${D.mail_ready ? `<b>Sending is on.</b> Emails go from your sending address (MAIL_FROM). Each one goes only when you press its Send.` : `<b>Sending isn't connected.</b> You can write drafts now. Add RESEND_API_KEY and MAIL_FROM to send.`}</div>
    ${callsHtml}
    <form class="tile form" data-mail><b style="font-size:17px">Write an email</b>
      <div class="field"><label>To</label><div class="kf-checks"><label class="kf-check"><input type="checkbox" data-allto> <b>Everyone with an email</b></label>${invs.map((i) => `<label class="kf-check"><input type="checkbox" name="to" value="${esc(i.id)}"${i.email ? "" : " disabled"}> ${esc(i.name)}${i.email ? "" : " <small>(no email)</small>"}</label>`).join("")}</div></div>
      <div class="field"><label for="m-sub">Subject</label><div class="inp"><input id="m-sub" name="subject" maxlength="200" required></div></div>
      <div class="field"><label for="m-body">Message</label><textarea class="kf-area" id="m-body" name="body" rows="6" maxlength="20000" required placeholder="Hi {name}, ..."></textarea><small class="kf-fnote">{name} becomes each investor's first name.</small></div>
      <p class="help" style="margin:0">This makes one draft per investor. Nothing goes out until you press Send on each draft.</p>
      <div class="err" role="alert"></div><div class="actions"><button class="t-btn" type="submit">Make drafts</button></div></form>
    ${drafts.length ? utCard("Drafts", `${drafts.length} waiting for you`, `<ul class="kf-mails">${drafts.map(row).join("")}</ul>`) : ""}
    ${sent.length ? utCard("Sent", `${sent.length}`, `<ul class="kf-mails">${sent.map(row).join("")}</ul>`) : ""}
    <dialog class="kf-dlg" id="mailprev"></dialog>`, { bodyCls: "kf-mailpage" });
  // Preview: the email as the investor receives it.
  document.querySelectorAll("[data-preview]").forEach((b) => b.addEventListener("click", () => {
    const m = mails.find((x) => x.id === b.dataset.preview), d = $("#mailprev");
    d.innerHTML = `<div class="kf-dlg-h"><b>Preview</b><button class="t-btn" type="button" data-close>Close</button></div>
      <dl class="kf-mailhead"><dt>From</dt><dd>Keeps Tally &lt;hello@keepstally.com&gt;</dd><dt>To</dt><dd>${esc(m.to_email)}</dd><dt>Subject</dt><dd><b>${esc(m.subject)}</b></dd></dl>
      <div class="kf-mailpaper">${esc(m.body)}</div><p class="help" style="margin:10px 0 0">Plain text. Replies go to hello@keepstally.com.</p>`;
    $("[data-close]", d).addEventListener("click", () => d.close()); d.showModal();
  }));
  sortable();
  wireCalls(fund, pos);
  // Announcements: one box selects every investor with an email; the boxes keep it in step.
  const tos = () => [...document.querySelectorAll('form[data-mail] input[name="to"]:not(:disabled)')];
  $("[data-allto]")?.addEventListener("change", (e) => tos().forEach((b) => { b.checked = e.target.checked; }));
  tos().forEach((b) => b.addEventListener("change", () => { const all = $("[data-allto]"); if (all) all.checked = tos().every((x) => x.checked); }));
  $("form[data-mail]").addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const ids = fd.getAll("to");
    if (!ids.length) return ($(".err", e.target).textContent = "Pick at least one investor.");
    try { await api.createEmails({ fund_id: fund.id, investor_ids: ids, subject: String(fd.get("subject")).trim(), body: String(fd.get("body")) }); if (!api.DEMO) await reload(); toast("Drafts made"); render(true); } catch (x) { $(".err", e.target).textContent = x.message; }
  });
  document.querySelectorAll("[data-send]").forEach((b) => b.addEventListener("click", async () => {
    try { await withProgress(b, () => api.sendEmail(b.dataset.send)); if (!api.DEMO) await reload(); toast("Sent"); render(true); } catch (x) { toast(x.message); if (!api.DEMO) { await reload(); render(true); } }
  }));
  document.querySelectorAll("[data-maildel]").forEach((b) => b.addEventListener("click", async () => { try { await api.deleteEmail(b.dataset.maildel); if (!api.DEMO) await reload(); render(true); } catch (x) { toast(x.message); } }));
}

// Investor profile (gap 4): mailing address, phone, other contacts and how they want to be paid. Never tax IDs or bank
// numbers; the Worker refuses text that looks like either.
const PAY_BY = { check: "Check", ach: "ACH transfer", wire: "Wire transfer", hold: "Keep in the fund" };
function profileSec(inv) {
  const i = inv || {}, cs = Array.isArray(i.contacts) ? i.contacts : [];
  const addr = [i.addr1, i.addr2, [i.city, i.region].filter(Boolean).join(", ") + (i.postal ? ` ${i.postal}` : ""), i.country].filter((x) => x && String(x).trim()).map(esc).join("<br>");
  const sub = (x) => (x ? `<small>${esc(x)}</small>` : "");
  const none = (t) => `<span class="mute">${t}</span>`;
  const prow = (k, v) => `<div class="kf-prow"><dt>${k}</dt><dd>${v}</dd></div>`;
  if (!S.profileEdit) return `<section class="kf-profile">${utCard("Profile", i.profile_at ? `Updated ${esc(fmtDate(i.profile_at))}` : "", `<div class="kf-callbody"><dl class="kf-plist">
    ${prow("Mailing address", addr || none("Not on file"))}
    ${prow("Phone", i.phone ? esc(formatPhone(i.phone)) : none("Not on file"))}
    ${prow("How they get paid", (i.pay_by ? esc(PAY_BY[i.pay_by]) : none("Not set")) + sub(i.pay_note))}
    ${prow("Other contacts", cs.length ? cs.map((c) => `<div class="kf-pcontact">${esc(c.name || "")}${c.role ? ` · ${esc(c.role)}` : ""}${sub(c.email)}${sub(c.phone && formatPhone(c.phone))}</div>`).join("") : none("None"))}
    </dl><div class="actions" style="margin:12px 0 4px"><button class="t-btn" type="button" data-profedit>Edit profile</button></div></div>`)}</section>`;
  const row = (c, k) => `<div class="fgrid kf-contact"><div class="field"><label for="pc-n${k}">Name</label><div class="inp"><input id="pc-n${k}" name="c_name" maxlength="120" value="${esc(c.name || "")}"></div></div>
      <div class="field"><label for="pc-r${k}">Role</label><div class="inp"><input id="pc-r${k}" name="c_role" maxlength="80" value="${esc(c.role || "")}" placeholder="For example: spouse, accountant, trustee"></div></div>
      <div class="field"><label for="pc-e${k}">Email</label><div class="inp"><input id="pc-e${k}" name="c_email" type="email" maxlength="160" value="${esc(c.email || "")}"></div></div>
      <div class="field"><label for="pc-p${k}">Phone</label><div class="inp"><input id="pc-p${k}" name="c_phone" type="tel" maxlength="30" value="${esc(c.phone || "")}"></div></div></div>`;
  const rows = cs.length ? cs : [{}];
  return `<section class="kf-profile kf-profile-edit">${utCard("Profile", "", `<div class="kf-callbody"><form class="form kf-inform" data-profile style="border-top:0;padding-top:0">
    <div class="field"><label for="pf-a1">Mailing address</label><div class="inp"><input id="pf-a1" name="addr1" maxlength="160" value="${esc(i.addr1 || "")}" placeholder="Street"></div><div class="inp" style="margin-top:8px"><input name="addr2" maxlength="160" value="${esc(i.addr2 || "")}" placeholder="Apartment, suite (optional)" aria-label="Address line 2"></div></div>
    <div class="fgrid"><div class="field"><label for="pf-city">City</label><div class="inp"><input id="pf-city" name="city" maxlength="80" value="${esc(i.city || "")}"></div></div>
      <div class="field"><label for="pf-reg">State</label><div class="inp"><input id="pf-reg" name="region" maxlength="60" value="${esc(i.region || "")}"></div></div>
      <div class="field"><label for="pf-zip">ZIP</label><div class="inp"><input id="pf-zip" name="postal" maxlength="20" value="${esc(i.postal || "")}"></div></div>
      <div class="field"><label for="pf-cty">Country</label><div class="inp"><input id="pf-cty" name="country" maxlength="60" value="${esc(i.country || "")}" placeholder="United States"></div></div></div>
    <div class="fgrid"><div class="field"><label for="pf-ph">Phone</label><div class="inp"><input id="pf-ph" name="phone" type="tel" maxlength="30" value="${esc(i.phone || "")}"></div></div>
      <div class="field"><label for="pf-pay">How they get paid</label><div class="inp"><select id="pf-pay" name="pay_by"><option value="">Not set</option>${Object.entries(PAY_BY).map(([k, v]) => `<option value="${k}"${i.pay_by === k ? " selected" : ""}>${v}</option>`).join("")}</select></div></div></div>
    <div class="field"><label for="pf-pn">Payment note (optional)</label><div class="inp"><input id="pf-pn" name="pay_note" maxlength="300" value="${esc(i.pay_note || "")}" placeholder="For example: mail checks to the trust's address"></div></div>
    <b style="display:block;margin:16px 0 4px">Other contacts</b>
    <div data-contacts>${rows.map(row).join("")}</div>
    <div class="actions" style="margin:4px 0 12px"><button class="t-btn" type="button" data-addcontact${rows.length >= 6 ? " hidden" : ""}>Add a contact</button><span class="help" data-maxcontacts${rows.length >= 6 ? "" : " hidden"}>Up to 6 contacts.</span></div>
    <p class="help" style="margin:0">Never enter tax IDs or bank numbers. Keeps Tally doesn't store them, and it refuses text that looks like either.</p>
    <div class="err" role="alert"></div><div class="actions"><button class="t-btn" type="button" data-profcancel>Cancel</button><button class="kf-btn" type="submit">Save profile</button></div></form></div>`)}</section>`;
}
// Marks one field: a red edge and one line across its row, or clears both when the value is fine. Returns true if bad.
function markField(x) {
  const msg = fieldError(x.value, x.type === "tel"), box = x.closest(".inp"), grid = x.closest(".fgrid");
  if (x._err) { x._err.remove(); x._err = null; }
  box?.classList.toggle("kf-bad", !!msg); x.dataset.err = msg; x.setAttribute("aria-invalid", msg ? "true" : "false");
  if (!msg) return false;
  // One line in the bad colour, across the whole row: under the row's grid, or under the field when it stands alone.
  const line = document.createElement("p"); line.className = "kf-fielderr"; line.setAttribute("role", "alert"); line.textContent = msg;
  const anchor = grid || box; anchor.after(line); x._err = line; return true;
}
function wireProfile(inv) {
  // A fault shows only under its own field and clears as soon as the field is corrected.
  $("form[data-profile]")?.addEventListener("input", (e) => { const x = e.target; if (x.matches("input") && x.closest(".inp")?.classList.contains("kf-bad")) markField(x); });
  $("form[data-profile]")?.addEventListener("focusout", (e) => { const x = e.target; if (x.matches('input[type="tel"]') && !fieldError(x.value, true) && x.value.trim()) x.value = formatPhone(x.value); });
  $("[data-profedit]")?.addEventListener("click", () => { S.profileEdit = true; render(true); });
  $("[data-profcancel]")?.addEventListener("click", () => { S.profileEdit = false; render(true); });
  $("[data-addcontact]")?.addEventListener("click", (e) => {
    const box = $("[data-contacts]"), n = box.querySelectorAll(".kf-contact").length;
    const tpl = box.querySelector(".kf-contact").cloneNode(true);
    tpl.querySelectorAll("input").forEach((x) => { x.value = ""; x.id = x.id.replace(/\d+$/, n); });
    tpl.querySelectorAll("label").forEach((l) => { l.htmlFor = l.htmlFor.replace(/\d+$/, n); });
    box.append(tpl); if (n + 1 >= 6) { e.currentTarget.hidden = true; $("[data-maxcontacts]").hidden = false; }
  });
  $("form[data-profile]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target, fd = new FormData(f), err = $(".err", f);
    // Same rules as the Worker: each bad field gets its own note under it, and nothing is sent.
    const bads = [...f.querySelectorAll("input")].filter((x) => markField(x));
    if (bads.length) { err.textContent = ""; bads[0].focus(); return toast(bads.every((x) => x.dataset.err === PHONE_MSG) ? `Not saved. ${PHONE_MSG}` : "Not saved. Remove the tax ID or bank number first."); }
    const col = (k) => fd.getAll(k).map((v) => String(v).trim());
    const n = col("c_name"), r = col("c_role"), em = col("c_email"), ph = col("c_phone");
    const contacts = n.map((_, k) => ({ name: n[k], role: r[k], email: em[k], phone: ph[k] })).filter((c) => c.name || c.email || c.phone);
    const p = Object.fromEntries(["addr1", "addr2", "city", "region", "postal", "country", "phone", "pay_by", "pay_note"].map((k) => [k, String(fd.get(k) || "").trim()]));
    try { await api.saveProfile(inv.id, { ...p, contacts }); S.profileEdit = false; if (!api.DEMO) await reload(); toast("Profile saved"); render(true); } catch (x) { err.textContent = x.message; }
  });
}

// Notes, history and tasks (gap 5). Sent emails join the history on their own; nothing here is sent to the investor.
const LOG_KIND = { note: "Note", call: "Call", meeting: "Meeting", email: "Email", task: "Task" };
function logSec(investorId) {
  const today = new Date().toLocaleDateString("en-CA"), ro = viewOnly();
  const mine = (D.investor_log || []).filter((x) => x.investor_id === investorId);
  const tasks = mine.filter((x) => x.kind === "task" && !x.done_at).sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  const sentMail = (D.emails || []).filter((e) => e.investor_id === investorId && e.status === "sent").map((e) => ({ id: `mail-${e.id}`, kind: "sent", on_date: String(e.sent_at || e.created_at).slice(0, 10), text: e.subject, ro: true }));
  const hist = [...mine.filter((x) => x.kind !== "task" || x.done_at), ...sentMail].sort((a, b) => b.on_date.localeCompare(a.on_date));
  const hold = (id) => `<button class="kf-hold kf-hold-sm" type="button" data-logdel="${esc(id)}"><span class="kf-hold-fill" aria-hidden="true"></span><span class="kf-hold-l">Hold to delete</span></button>`;
  const due = (t) => !t.due_date ? '<span class="ut-sub">No due date</span>' : t.due_date < today ? `${kc("Overdue", "bad")} <span class="ut-sub">Due ${esc(fmtDate(t.due_date))}</span>` : `<span class="ut-sub">Due ${esc(fmtDate(t.due_date))}</span>`;
  const taskRow = (t) => `<li class="kf-taskrow"><input type="checkbox" data-logdone="${esc(t.id)}" aria-label="Mark done: ${esc(t.text)}"${ro ? " disabled" : ""}><span class="kf-tasktext" title="${esc(t.text)}">${esc(t.text)}</span><span class="kf-taskdue">${due(t)}</span>${ro ? "" : hold(t.id)}</li>`;
  const histRow = (x) => `<li class="kf-logrow"><span class="kf-logwhen">${esc(fmtDate(x.on_date))}</span><span class="kf-logkind">${x.kind === "sent" ? "Email sent" : x.kind === "task" ? "Task done" : LOG_KIND[x.kind]}</span><span class="kf-logtext" title="${esc(x.text)}">${esc(x.text)}</span>${x.ro || ro ? "<span></span>" : hold(x.id)}</li>`;
  const form = `<form class="form kf-inform kf-logform" data-log style="border-top:0;padding-top:0"><div class="fgrid">
      <div class="field"><label for="lg-kind">Kind</label><div class="inp"><select id="lg-kind" name="kind">${Object.entries(LOG_KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div></div>
      <div class="field" data-ondate><label for="lg-on">Date</label><div class="inp"><input id="lg-on" name="on_date" type="date" value="${today}"></div></div>
      <div class="field" data-due hidden><label for="lg-due">Due date</label><div class="inp"><input id="lg-due" name="due_date" type="date"></div></div></div>
    <div class="field"><label for="lg-text" data-textlabel>What happened</label><textarea class="kf-area kf-grow" id="lg-text" name="text" rows="2" maxlength="2000" required></textarea></div>
    <p class="help" style="margin:0">Only people on your account see these. Investors never do. Never enter tax IDs or bank numbers.</p>
    <div class="err" role="alert"></div><div class="actions"><button class="kf-btn" type="submit" data-addlabel>Add</button></div></form>`;
  return `<section class="kf-profile kf-profile-edit">${utCard("Notes and history", tasks.length ? `${tasks.length} open task${tasks.length === 1 ? "" : "s"}` : "", `<div class="kf-callbody">
    ${tasks.length ? `<b class="kf-logh" style="margin-top:0">Open tasks</b><ul class="kf-log">${tasks.map(taskRow).join("")}</ul>` : ""}
    ${form}
    <b class="kf-logh">History</b>${hist.length ? `<ul class="kf-log">${hist.map(histRow).join("")}</ul>` : '<p class="help" style="margin:0 0 8px">No history yet.</p>'}</div>`)}</section>`;
}
function wireLog(investorId) {
  document.querySelectorAll("[data-logdel]").forEach((b) => holdToConfirm(b, async () => { try { await api.deleteLog(b.dataset.logdel); if (!api.DEMO) await reload(); toast("Deleted"); render(true); } catch (x) { toast(x.message); } }));
  document.querySelectorAll("[data-logdone]").forEach((b) => b.addEventListener("change", async () => { try { await api.setLogDone(b.dataset.logdone, b.checked); if (!api.DEMO) await reload(); toast("Task done"); render(true); } catch (x) { toast(x.message); } }));
  const f = $("form[data-log]"); if (!f) return;
  const kind = $("#lg-kind", f), ta = $("#lg-text", f);
  const sync = () => { const t = kind.value === "task"; f.querySelector("[data-due]").hidden = !t; f.querySelector("[data-ondate]").hidden = t; $("[data-textlabel]", f).textContent = t ? "What to do" : "What happened"; $("[data-addlabel]", f).textContent = t ? "Add task" : "Add"; };
  kind.addEventListener("change", sync); sync();
  const grow = () => { ta.style.height = "auto"; ta.style.height = `${Math.max(72, ta.scrollHeight)}px`; };
  ta.addEventListener("input", grow); grow();
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(f), err = $(".err", f), text = String(fd.get("text") || "").trim(), isTask = fd.get("kind") === "task";
    const bad = fieldError(text, false); ta.closest(".field").classList.toggle("kf-badarea", !!bad);
    if (bad) { err.textContent = ""; f.querySelector(".kf-fielderr")?.remove(); const l = document.createElement("p"); l.className = "kf-fielderr"; l.setAttribute("role", "alert"); l.textContent = bad; ta.after(l); return toast("Not saved. Remove the tax ID or bank number first."); }
    try { await api.addLog(investorId, { kind: fd.get("kind"), on_date: isTask ? new Date().toLocaleDateString("en-CA") : fd.get("on_date"), text, due_date: isTask ? fd.get("due_date") || null : null }); if (!api.DEMO) await reload(); toast(isTask ? "Task added" : "Added to history"); render(true); } catch (x) { err.textContent = x.message; }
  });
  ta.addEventListener("input", () => { if (ta.closest(".field").classList.contains("kf-badarea") && !fieldError(ta.value, false)) { ta.closest(".field").classList.remove("kf-badarea"); f.querySelector(".kf-fielderr")?.remove(); } });
}

// Capital calls (gap 2): the owner enters each amount and the due date; one notice per investor lands in Drafts below.
// Each notice goes only when he presses its Send. The app never collects money and keeps no payment details.
const paidIn = (posId, from) => (D.capital_txns || []).filter((t) => t.position_id === posId && t.kind === "contribution" && (!from || t.on_date >= from)).reduce((s, t) => s + (+t.amount || 0), 0);
function callsCard(fund, pos, mails) {
  const calls = (D.capital_calls || []).filter((c) => c.fund_id === fund.id);
  const today = new Date().toLocaleDateString("en-CA");
  const shares = Object.fromEntries(fundAccounts(fund.id, D, fundTerms(fund.id)).rows.map((r) => [r.pos.id, r.share || 0]));
  const rows = pos.map((p) => ({ p, inv: invOf(p.investor_id), unfunded: Math.max(0, (+p.committed || 0) - paidIn(p.id)), pi: shares[p.id] || 0 }));
  let appr = {}; try { appr = JSON.parse((D.settings || {}).call_notices_approved || "{}"); } catch {}
  const form = S.callForm ? `<form class="form kf-inform" data-call><b style="font-size:17px">New capital request</b>
      <div class="fgrid"><div class="field"><label for="cc-on">Request date</label><div class="inp"><input id="cc-on" name="call_date" type="date" required value="${today}"></div></div>
        <div class="field"><label for="cc-due">Requested by</label><div class="inp"><input id="cc-due" name="due_date" type="date" required></div></div></div>
      <div class="fgrid"><div class="field"><label for="cc-who">Name investors call to confirm bank details</label><div class="inp"><input id="cc-who" name="signer" maxlength="80" required value="${esc((D.settings || {})[`call_signer:${fund.id}`] || "")}"></div></div>
        <div class="field"><label for="cc-basis">Section of the fund agreement that allows this request <small>(optional)</small></label><div class="inp"><input id="cc-basis" name="basis" maxlength="60" value="${esc((D.settings || {})[`call_basis:${fund.id}`] || "")}"></div></div></div>
      <div class="field"><label for="cc-why">What it's for <small>(optional)</small></label><div class="inp"><input id="cc-why" name="purpose" maxlength="200" placeholder="For example: the roof at Maple Row"></div></div>
      <div class="field"><label for="cc-total">Split a total <small>(optional)</small></label><div class="kf-inline"><div class="inp"><span class="u">$</span><input id="cc-total" inputmode="decimal"></div><button class="t-btn" type="button" data-split="pi">By Percentage Interest</button><button class="t-btn" type="button" data-split="unfunded">By unfunded commitment</button></div><small class="kf-fnote">Percentage Interest follows how the fund splits everything else. Unfunded commitment is a convention; check your fund agreement.</small></div>
      <table class="ut"><thead><tr><th>Investor</th><th>Class</th><th class="num">Unfunded</th><th class="num">Amount</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><span class="ut-main">${esc(r.inv?.name || "")}</span>${r.inv?.email ? "" : '<span class="ut-sub kf-noemail" hidden>No email on file, so no notice</span>'}</td><td>${esc(r.p.class)}</td><td class="num">${money(r.unfunded)}</td><td class="num"><div class="inp kf-amt"><span class="u">$</span><input name="amt" data-pos="${esc(r.p.id)}" data-unfunded="${r.unfunded}" data-pi="${r.pi}" inputmode="decimal" aria-label="Amount for ${esc(r.inv?.name || "")}"></div></td></tr>`).join("")}
      </tbody></table>
      <p class="help" style="margin:0">This makes one notice per investor with an amount. Each notice says it is a voluntary request. Nothing goes out until you press Send on each one. Investors reply for payment instructions; the app never collects money.</p>
      <div class="err" role="alert"></div><div class="actions"><button class="t-btn" type="button" data-callcancel>Cancel</button><button class="kf-btn" type="submit">Make notices</button></div></form>` : "";
  const state = (l) => { if (!l.email_id) return kc("No email", "mute"); const e = mails.find((x) => x.id === l.email_id); return !e ? kc("Deleted", "mute") : e.status === "sent" ? kc("Sent", "ok") : e.status === "failed" ? kc("Failed", "bad") : kc("Draft", "due"); };
  const list = calls.map((c) => {
    const anySent = c.lines.some((l) => mails.find((x) => x.id === l.email_id)?.status === "sent");
    return `<div class="kf-call"><div class="kf-call-h"><span><b>Requested by ${esc(fmtDate(c.due_date))}</b> · made ${esc(fmtDate(c.call_date))} · ${money(c.total)}${c.purpose ? ` · ${esc(c.purpose)}` : ""}</span>${anySent ? "" : `<button class="t-btn" type="button" data-calldel="${esc(c.id)}">Delete request</button>`}</div>
      <table class="ut"><thead><tr><th>Investor</th><th class="num">Requested</th><th>Notice</th><th class="num">Received since the request</th></tr></thead><tbody>
      ${c.lines.map((l) => { const got = paidIn(l.position_id, c.call_date); return `<tr><td>${esc(invOf(l.investor_id)?.name || "")}</td><td class="num">${money(l.amount)}</td><td>${state(l)}</td><td class="num">${got >= l.amount - 0.005 ? kc("Received", "ok") : `${money(got)} of ${money(l.amount)}`}</td></tr>`; }).join("")}
      </tbody></table></div>`;
  }).join("");
  const hold = appr.approved ? "" : `<p class="kf-hold-note"><b>Attorney review of the notice template is pending.</b> Notices stay drafts until you mark it approved in <a href="#/settings/notices">Settings</a>.</p>`;
  return utCard("Capital requests", calls.length ? `${calls.length}` : "", `<div class="kf-callbody">${hold}${S.callForm ? "" : `<div class="actions" style="margin:0 0 12px"><button class="t-btn" type="button" data-callopen>New capital request</button></div>`}${form}${list || (S.callForm ? "" : '<p class="help" style="margin:0">No capital requests yet. Money that comes in is recorded on the Investors tab, with its document.</p>')}</div>`);
}
function wireCalls(fund, pos) {
  $("[data-callopen]")?.addEventListener("click", () => { S.callForm = true; render(true); });
  $("[data-callcancel]")?.addEventListener("click", () => { S.callForm = false; render(true); });
  document.querySelectorAll("[data-split]").forEach((sb) => sb.addEventListener("click", (e) => {
    const by = e.currentTarget.dataset.split, total = +String($("#cc-total").value).replace(/[$,\s]/g, ""), ins = [...document.querySelectorAll("input[data-pos]")];
    const w = (i) => +(by === "pi" ? i.dataset.pi : i.dataset.unfunded) || 0, base = ins.reduce((s, i) => s + w(i), 0);
    if (!(total > 0)) return ($("form[data-call] .err").textContent = "Enter the total to split.");
    $("#cc-total").value = Math.round(total).toLocaleString("en-US");
    if (!(base > 0)) return ($("form[data-call] .err").textContent = by === "pi" ? "No investor has a Percentage Interest yet. Enter each amount instead." : "No investor has unfunded commitment. Enter each amount instead.");
    const live = ins.filter((i) => w(i) > 0); let left;
    ins.forEach((i) => { if (!(w(i) > 0)) i.value = ""; });
    left = Math.round(total);
    live.forEach((i, k) => { const share = k === live.length - 1 ? left : Math.round(total * w(i) / base); left -= share; i.value = share.toLocaleString("en-US"); i.dispatchEvent(new Event("input")); });
    $("form[data-call] .err").textContent = "";
  }));
  // Amount fields: whole dollars with commas; the no-email note shows only on a row with an amount.
  $("#cc-total")?.addEventListener("blur", (e) => { const v = +String(e.target.value).replace(/[$,\s]/g, ""); if (e.target.value !== "" && Number.isFinite(v)) e.target.value = Math.round(v).toLocaleString("en-US"); });
  document.querySelectorAll("input[data-pos]").forEach((i) => {
    const note = () => { const n = i.closest("tr").querySelector(".kf-noemail"); if (n) n.hidden = !(+String(i.value).replace(/[$,\s]/g, "") > 0); };
    i.addEventListener("input", note);
    i.addEventListener("blur", () => { const v = +String(i.value).replace(/[$,\s]/g, ""); if (i.value !== "" && Number.isFinite(v)) i.value = Math.round(v).toLocaleString("en-US"); note(); });
  });
  $("form[data-call]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target), err = $(".err", e.target);
    const lines = [...document.querySelectorAll("input[data-pos]")].map((i) => ({ position_id: i.dataset.pos, amount: String(i.value).replace(/[$,\s]/g, "") })).filter((l) => l.amount !== "");
    if (lines.some((l) => !Number.isFinite(+l.amount) || +l.amount < 0)) return (err.textContent = "Amounts should be dollar figures.");
    if (!lines.some((l) => +l.amount > 0)) return (err.textContent = "Enter an amount for at least one investor.");
    if (String(fd.get("due_date")) < String(fd.get("call_date"))) return (err.textContent = "The due date can't be before the call date.");
    try { const r = await api.createCall(fund.id, { call_date: fd.get("call_date"), due_date: fd.get("due_date"), purpose: String(fd.get("purpose") || "").trim(), signer: String(fd.get("signer") || "").trim(), basis: String(fd.get("basis") || "").trim(), lines: lines.map((l) => ({ ...l, amount: +l.amount })) });
      S.callForm = false; if (!api.DEMO) await reload(); { const d = r?.drafts || 0, k = r?.skipped?.length || 0; toast(`Request made. ${d} notice${d === 1 ? "" : "s"} drafted.${k ? ` ${k} investor${k === 1 ? " has" : "s have"} no email, so no notice was drafted.` : ""}`); } render(true);
    } catch (x) { err.textContent = x.message; }
  });
  document.querySelectorAll("[data-calldel]").forEach((b) => b.addEventListener("click", async () => { try { await api.deleteCall(b.dataset.calldel); if (!api.DEMO) await reload(); toast("Capital request and its drafts deleted"); render(true); } catch (x) { toast(x.message); } }));
}

// Payment file from a modelled distribution: for the owner to pay through the bank himself. No bank numbers; it moves no money.
function paymentCsv(fund, res) {
  const rows = [...(fundPending(fund.id).length ? [["DRAFT: these figures are not final. Check each line before you pay."], []] : []), ["Payee", "Class", "Preferred return", "Capital back", "Profit", "Total", "Memo"]];
  const memo = `${fund.name} distribution ${res.on}`;
  for (const l of res.lines.filter((x) => x.total > 0.005)) rows.push([l.acct.investor.name, l.acct.pos.class, l.pref.toFixed(2), l.capital.toFixed(2), l.profit.toFixed(2), l.total.toFixed(2), memo]);
  if (res.promote > 0.005 && !res.gp_in_lines) rows.push(["GP share of profit", "GP", "0.00", "0.00", res.promote.toFixed(2), res.promote.toFixed(2), memo]);
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `${fund.name.replace(/[^A-Za-z0-9 ._-]/g, "")} - payment file ${res.on}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function recordPaid(res, on, source) {
  for (const l of res.lines) for (const b of ["pref", "capital", "profit"]) if (l[b] > 0.005) await api.addCapital({ position_id: l.acct.pos.id, kind: "distribution", bucket: b, amount: Math.round(l[b] * 100) / 100, on_date: on, source, source_url: "", notes: "Recorded from a Keeps Tally payment file" });
}

function render(keepScroll) {
  if (!D) return;
  const raw = location.hash.slice(1) || "/";
  const [path, qs] = raw.split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  const focusId = document.activeElement?.id;
  if (raw !== lastRoute && !keepScroll) { window.scrollTo(0, 0); if (!raw.includes("/expenses")) S.editMonth = null; }
  lastRoute = raw;
  const [a, b, c] = parts;
  if (!a) D.funds[0] ? fundPage(D.funds[0], true) : fundsPage();
  else if (a === "funds") fundsPage(b);
  else if (a === "fund" && c === "emails") { const f = fundOf(b); !f ? notFound() : emailsPage(f); }
  else if (a === "fund" && c === "documents") { const f = fundOf(b); !f ? notFound() : documentsPage(f); }
  else if (a === "fund" && c === "structure") { const f = fundOf(b); !f ? notFound() : structurePage(f); }
  else if (a === "fund" && c === "report") { const f = fundOf(b); !f ? notFound() : reportPage(f, params.get("q"), params.get("only")); }
  else if (a === "fund") { const f = fundOf(b); if (f && c === "investors" && params.get("add") && canOwn()) S.invAdd = true;   // the first-run guide opens the form at once
    !f ? notFound() : fundPage(f, false, c === "defaults" ? "assumptions" : c || "summary"); }
  else if (a === "position") positionPage(b);
  else if (a === "buildings") buildingsPage();
  else if (a === "b" && c === "edit") { const bb = bOf(b); bb ? buildingEditPage(bb) : notFound(); }
  else if (a === "b") { buildingPage(b, c); const u = params.get("unit"); if (c === "assumptions" && u !== null) { const r = document.querySelectorAll(".urow")[+u]; if (r) { r.classList.add("flash"); r.scrollIntoView({ block: "center" }); r.querySelector("input")?.focus({ preventScroll: true }); } } }
  else if (viewOnly() && (a === "new" || a === "import" || (a === "b" && c === "edit"))) ownersOnly();
  else if (a === "new") newBuildingPage(params.get("fund"));
  else if (a === "import") importPage(params);
  else if (a === "settings") settingsPage(b);
  else if (a === "more") morePage();
  else notFound();
  if (keepScroll && focusId) { const el = document.getElementById(focusId); if (el && el.tagName === "INPUT") { el.focus(); const v = el.value; try { el.setSelectionRange(v.length, v.length); } catch {} } }
  document.title = `${(document.querySelector("h1")?.textContent || "Keeps Tally")} · Keeps Tally`;
  glideAll();
}
new MutationObserver(scrubViewer).observe(document.getElementById("app"), { childList: true, subtree: true });
window.addEventListener("hashchange", () => { const k = S.keepFocus; S.keepFocus = false; render(k); });
window.addEventListener("beforeunload", () => {});
(async () => {
  $("#app").innerHTML = `<main class="wrap"><div class="td-card" style="margin-top:28px"><div class="skel" style="width:40%"></div><div class="skel" style="width:70%;margin-top:14px"></div><div class="skel" style="width:55%;margin-top:14px"></div></div></main>`;
  try { await reload(); render(); }
  catch (e) {
    // Suspended company: the Owner sees the paused page with the note and the download; other staff are told to ask the owner.
    if (e.suspended) { $("#app").innerHTML = `<main class="wrap kf-pwrap"><section class="tile form kf-psign"><h1 class="kf-stitle">${e.owner ? "Your account is paused" : "Ask the owner of your company"}</h1>${e.owner ? `${e.note ? `<p class="kf-sline">${esc(e.note)}</p>` : ""}<p class="help kf-sline">Your records are all still here. Nothing was deleted. Download everything now, or write to <a href="mailto:${esc(e.contact || "hello@keepswatch.com")}">${esc(e.contact || "hello@keepswatch.com")}</a>.</p><div class="actions"><a class="t-btn" href="/api/export" download>Download my data</a></div><p class="help" style="margin:12px 0 0">Your investors can still open their portal.</p>` : `<p class="help kf-sline">Keeps Tally is paused for your company. The owner can tell you more.</p>`}</section></main>`; return; }
    if (e.lapsed) { $("#app").innerHTML = `<main class="wrap kf-pwrap"><section class="tile form kf-psign"><h1 class="kf-stitle">${e.closed ? "This company is closed" : "Your paid period has ended"}</h1><p class="help kf-sline">${e.closed ? "Download your records now. We delete them within 30 days of closing. Backups can keep them up to 30 more days." : "Your records are all still here. Nothing was deleted. Renew to open Keeps Tally again, or download everything now."}</p>
      <div class="actions">${e.pay_url ? `<a class="kf-btn" href="${esc(e.pay_url)}">Renew</a>` : ""}<a class="t-btn" href="/api/export" download>Download my data</a></div>${e.closed ? "" : `<p class="help" style="margin:12px 0 0">Your investors can still open their portal.</p>`}</section></main>`; return; }
    $("#app").innerHTML = `<main class="wrap"><div class="td-card" style="margin-top:28px"><p class="err" style="margin:0 0 8px">${esc(e.message)}</p><a class="t-btn" style="width:auto;padding:0 16px;display:inline-flex;align-items:center" href="">Try again</a></div></main>`; }
})();
