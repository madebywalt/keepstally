// Owner sign-in and invite acceptance for hosted accounts. Same one-time email code as
// the investor portal: no passwords. Built from existing parts only. Words live in W.
// Demo (SAMPLE only): signin.html?demo=1 | code | error | invite | expired
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const params = new URLSearchParams(location.search);
const demo = params.get("demo"), token = params.get("invite") || (demo === "invite" || demo === "expired" ? "demo" : "");

// ---- words ----
const W = {
  signInTitle: "Sign in",
  signInLine: "We'll email you a one-time code. No password needed.",
  email: "Email",
  sendCode: "Send me a code",
  codeTitle: "Enter the code",
  codeLine: (email) => `We sent a 6-digit code to ${email}. It works for 10 minutes.`,
  code: "6-digit code",
  newCode: "Send a new code",
  newCodeSent: "A new code is on its way.",
  otherEmail: "Use a different email",
  badCode: "That code didn't work. Check it, or send a new one.",
  noEmail: "Enter your email address.",
  inviteTitle: (org, role) => `Join ${org} as ${role === "viewer" ? "a Viewer" : "an Owner"}`,
  inviteLine: (by) => `${by} invited you.`,
  accept: "Accept and sign in",
  goneTitle: "This invite no longer works",
  goneLine: "It may have expired or been used. Ask the person who invited you for a new one.",
  useCode: "Sign in with a Keeps Tally code instead",
  useKw: "Sign in with Keeps Watch instead",
  newHere: "New here?", createAccount: "Create account",
  noApp: "Keeps Tally isn't on for you yet. Ask an owner or admin of your company to give you Keeps Tally.",
  testCode: (c) => `Test copy only: no email is sent. Your code is ${c}.`,
};

const mark = `<span class="kh-mark" role="img" aria-label="Keeps Tally">keeps<span class="kt-word" aria-hidden="true">tally</span><svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M12 2 2 10.5V22h20V10.5z"/></svg></span>`;
const shell = (inner) => `<main class="wrap kf-pwrap">${demo ? `<div class="demo-bar">Demo with made-up SAMPLE data.</div>` : ""}<div class="kf-ptop">${mark}</div><section class="tile form kf-psign">${inner}</section></main>`;
let EMAIL = "", INVITE = null, KW = null, TESTCODE = "", SIGNUP = null;

async function call(path, body) {
  if (demo) return demoCall(path, body);
  const r = await fetch(path, { method: body ? "POST" : "GET", credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(out.error || W.badCode); e.status = r.status; throw e; }
  return out;
}
function demoCall(path, body) {
  if (path.startsWith("/auth/api/invite/")) return demo === "expired" ? Promise.reject(Object.assign(new Error("gone"), { status: 404 })) : Promise.resolve({ org: "Sample Fund I", role: "viewer", invited_by: "Avery Sample", email: "jordan@example.com" });
  if (path === "/auth/api/verify") return body.code === "000000" ? Promise.reject(new Error(W.badCode)) : Promise.resolve({ ok: true });
  return Promise.resolve({ ok: true });
}

function emailStep(note = "") {
  $("#app").innerHTML = shell(`<h1 class="kf-stitle">${esc(W.signInTitle)}</h1><p class="help kf-sline">${esc(W.signInLine)}</p>
    <form data-email novalidate><div class="field"><label for="s-email">${esc(W.email)}</label><div class="inp"><input id="s-email" name="email" type="email" autocomplete="email" required value="${esc(EMAIL)}"></div>
      <p class="kf-snote" role="alert">${esc(note)}</p></div>
      <div class="actions"><button class="kf-btn" type="submit">${esc(W.sendCode)}</button></div></form>`);
  $("#s-email").focus();
  $("form[data-email]").addEventListener("submit", async (e) => {
    e.preventDefault(); const v = $("#s-email").value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return emailStep(W.noEmail);
    EMAIL = v;
    try { const r = await call("/auth/api/code", { email: EMAIL, invite: token || undefined }); TESTCODE = r.demo_code || ""; codeStep(); } catch (x) { emailStep(x.message); }
  });
  if (KW) { $(".kf-psign").insertAdjacentHTML("afterend", `<p class="kf-kwback"><button class="kf-tlink" type="button" data-kw>${esc(W.useKw)}</button></p>`); $("[data-kw]").addEventListener("click", kwStep); }
  // Create account: shown only when the operator sets SIGNUP_URL (the shared Keeps sign-up service). No price is shown here.
  if (SIGNUP) $(".kf-psign").insertAdjacentHTML("afterend", `<p class="kf-kwback">${esc(W.newHere)} <a class="kf-tlink" href="${esc(SIGNUP)}" data-signup>${esc(W.createAccount)}</a></p>`);
}

// Keeps Watch (on only when the server says so): its sign-in card, with the emailed code kept as the other way in.
function loadOnce(tag, attrs) { return new Promise((ok, no) => { if (document.querySelector(`${tag}[data-kw]`)) return ok(); const el = document.createElement(tag); Object.assign(el, attrs); el.dataset.kw = "1"; el.onload = ok; el.onerror = no; document.head.appendChild(el); }); }
function alertLine(m) { const b = $(".kf-kwback"); if (b) b.insertAdjacentHTML("beforebegin", `<p class="kf-snote" role="alert" style="text-align:center">${esc(m)}</p>`); }
async function kwStep() {
  await Promise.all([loadOnce("link", { rel: "stylesheet", href: "kw/kw.css" }), loadOnce("script", { src: "kw/kw-signin.js" })]);
  $("#app").innerHTML = `<main class="kf-kwwrap"><keeps-signin app="${esc(KW.app)}" app-name="Keeps Tally" app-word="tally" app-color="#CF4E76" app-url="/" api="${esc(KW.api)}"${KW.state ? ` state="${esc(KW.state)}"` : ""}></keeps-signin>
    <p class="kf-kwback" hidden><button class="kf-tlink" type="button" data-old>${esc(W.useCode)}</button></p></main>`;
  $("[data-old]").addEventListener("click", () => emailStep());
  // Sent back from one-click open because Keeps Watch says this person doesn't have Keeps Tally (403 no_app).
  if (params.get("kw") === "no_app") { $(".kf-kwwrap").insertAdjacentHTML("afterbegin", `<p class="kf-snote" role="alert" style="text-align:center">${esc(W.noApp)}</p>`); $(".kf-kwback").hidden = false; history.replaceState(null, "", location.pathname); }
  // The Keeps Tally code stays as the backup: its link shows only when Keeps Watch doesn't answer.
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  fetch(KW.api + "/v1/status", { credentials: "omit", signal: ctl.signal }).then((r) => r.json()).then((j) => { if (!j || j.open === false) throw 0; })
    .catch(() => { const b = $(".kf-kwback"); if (b) b.hidden = false; }).finally(() => clearTimeout(t));
  $("keeps-signin").addEventListener("keeps-pass", async (e) => {
    try { await call("/auth/api/keepswatch", { pass: e.detail.pass }); location.replace("/"); }
    catch (x) {
      // Tell the card plainly (it shows the line and Try again). A 404 means Keeps Watch sign-in is off here: offer the Keeps Tally code.
      const off = x.status === 404, msg = off ? "Keeps Tally is using its own sign-in right now. We'll email you a code from Keeps Tally instead." : x.message;
      if (e.detail.fail) e.detail.fail(msg); else alertLine(msg);
      // Any refusal keeps the emailed Keeps Tally code in reach, so a member invited here (the owner) is never locked out.
      { const b = $(".kf-kwback"); if (b) { b.hidden = false; if (off) b.querySelector("button").textContent = "Email me a code"; } }
    }
  });
}

function codeStep(note = "", ok = false) {
  $("#app").innerHTML = shell(`<h1 class="kf-stitle">${esc(W.codeTitle)}</h1><p class="help kf-sline">${esc(W.codeLine(EMAIL))}</p>
    <form data-code novalidate><div class="field"><label for="s-code">${esc(W.code)}</label><div class="inp"><input id="s-code" class="kf-codein" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></div>
      <p class="kf-snote${ok ? " ok" : ""}" role="alert">${esc(note || (TESTCODE ? W.testCode(TESTCODE) : ""))}</p></div>
      <div class="kf-slinks"><button class="kf-tlink" type="button" data-new>${esc(W.newCode)}</button><button class="kf-tlink" type="button" data-back>${esc(W.otherEmail)}</button></div></form>`);
  const inp = $("#s-code"); inp.focus();
  let busy = false;
  const go = async () => {
    if (busy) return; busy = true; inp.disabled = true;
    try { await call("/auth/api/verify", { email: EMAIL, code: inp.value, invite: token || undefined }); location.replace(demo ? "demo.html#/" : "/"); }
    catch (x) { busy = false; codeStep(x.message); }
  };
  inp.addEventListener("input", () => { inp.value = inp.value.replace(/\D/g, "").slice(0, 6); if (inp.value.length === 6) go(); });
  $("form[data-code]").addEventListener("submit", (e) => { e.preventDefault(); if (inp.value.length === 6) go(); });
  $("[data-new]").addEventListener("click", async () => { try { const r = await call("/auth/api/code", { email: EMAIL, invite: token || undefined }); TESTCODE = r.demo_code || ""; codeStep(W.newCodeSent + (TESTCODE ? " " + W.testCode(TESTCODE) : ""), true); } catch (x) { codeStep(x.message); } });
  $("[data-back]").addEventListener("click", () => { if (INVITE) inviteStep(); else emailStep(); });
}

function inviteStep() {
  $("#app").innerHTML = shell(`<h1 class="kf-stitle">${esc(W.inviteTitle(INVITE.org, INVITE.role))}</h1><p class="help kf-sline">${esc(W.inviteLine(INVITE.invited_by))}</p>
    <form data-accept novalidate><div class="field"><label for="s-email">${esc(W.email)}</label><div class="inp kf-locked"><input id="s-email" type="email" value="${esc(INVITE.email)}" readonly aria-readonly="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></div>
      <p class="kf-snote" role="alert"></p></div>
      <div class="actions"><button class="kf-btn" type="submit">${esc(W.accept)}</button></div></form>`);
  $("form[data-accept]").addEventListener("submit", async (e) => {
    e.preventDefault(); EMAIL = INVITE.email;
    try { await call("/auth/api/code", { email: EMAIL, invite: token }); codeStep(); } catch (x) { $(".kf-snote").textContent = x.message; }
  });
}

function goneStep() {
  $("#app").innerHTML = shell(`<div class="lab">404</div><h1 class="kf-stitle">${esc(W.goneTitle)}</h1><p class="help kf-sline">${esc(W.goneLine)}</p>`);
}

(async () => {
  if (token) {
    try { INVITE = await call(`/auth/api/invite/${encodeURIComponent(token)}`); inviteStep(); } catch { goneStep(); }
    return;
  }
  if (demo === "code" || demo === "error") { EMAIL = "jordan@example.com"; return codeStep(demo === "error" ? W.badCode : ""); }
  if (!demo) { try { const c = await call("/auth/api/config"); KW = c.keeps_watch || null; SIGNUP = c.signup_url || null; } catch { KW = null; } }
  if (demo === "create") SIGNUP = "#create-account (SAMPLE)";
  if (KW) return kwStep();
  emailStep();
})();
