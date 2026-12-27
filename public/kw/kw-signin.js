// <keeps-signin>: the shared sign-in part each Keeps app puts on its own page (Keeps Design: SignIn).
// Two ways in: Face ID / Touch ID (passkey) or an emailed code. No passwords.
// It talks to Keeps Watch, gets a one-use pass (one app, 60 seconds) and fires a "keeps-pass" event.
// The app's server then redeems the pass with its app secret and makes its own session.
// "Create account" shows when this product's switch is on. It is a link to our own page, /start?app=<app>. The form itself opens only there.
// One sign-in across the apps: with a state attribute the form sends the browser to Keeps Watch (POST /go/in), which signs the person
// in there too and posts the pass to the app's own /keepswatch/open. No "keeps-pass" event then. Without state nothing changes.
// Attributes: app (app id), app-name ("Keeps Tally"), app-word ("tally"), app-color (house colour), api (Keeps Watch address; empty = same site).
(() => {
  const FACE = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9.5v1.5M15 9.5v1.5M12 9.5v3.2h-1M9 15.5c.9.8 1.9 1.2 3 1.2s2.1-.4 3-1.2"/></svg>';
  const HOUSE = (c) => `<svg class="h" viewBox="0 0 24 24" aria-hidden="true"><path style="fill:${c}" d="M12 2 2 10.5V22h20V10.5z"/></svg>`;
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

  // What Face ID / Touch ID is called on this device.
  function device() {
    const ua = navigator.userAgent || "", pl = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    if (/iPhone|iPad|iPod|Mac/i.test(pl + ua) && !/Android/i.test(ua)) return { name: "Face ID or Touch ID", short: "Face ID" };
    if (/Win/i.test(pl + ua)) return { name: "Windows Hello", short: "Windows Hello" };
    if (/Android/i.test(ua)) return { name: "Fingerprint or screen lock", short: "fingerprint or screen lock" };
    return { name: "Passkey", short: "a passkey" };
  }
  // A name a person knows for this device, e.g. "Mac · Chrome".
  function deviceLabel() {
    const ua = navigator.userAgent || "", pl = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    const os = /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad" : /Android/i.test(ua) ? "Android" : /Mac/i.test(pl + ua) ? "Mac" : /Win/i.test(pl + ua) ? "Windows" : /Linux/i.test(pl + ua) ? "Linux" : "Device";
    const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
    return `${os} · ${br}`;
  }
  // Face ID / Touch ID shows only when this browser can do it AND Keeps Watch has it turned on (/v1/status "passkeys").
  const canPasskey = () => !!(window.KeepsWatchUI && window.KeepsWatchUI.passkeysOn) && !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
  async function post(api, path, body) {
    // No cookies across sites: the sign-in part never needs them.
    const r = await fetch(api + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}), credentials: api ? "omit" : "same-origin" });
    const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.message || "Something went wrong. Try again."); e.code = j.error; throw e; } return j;
  }
  async function makePasskey(api, optsPath, savePath, extra) {
    const o = await post(api, optsPath, extra); const pk = o.publicKey;
    const cred = await navigator.credentials.create({ publicKey: { ...pk, challenge: unb64u(pk.challenge), user: { ...pk.user, id: unb64u(pk.user.id) }, excludeCredentials: (pk.excludeCredentials || []).map((c) => ({ ...c, id: unb64u(c.id) })) } });
    return post(api, savePath, { ...extra, challengeId: o.challengeId, label: deviceLabel(),
      credential: { id: cred.id, type: cred.type, response: { clientDataJSON: b64u(cred.response.clientDataJSON), attestationObject: b64u(cred.response.attestationObject) } } });
  }
  // Light is the default for everyone; dark is a choice kept on this browser.
  const MOON = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const SUN = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>';
  function setTheme(t) { document.documentElement.dataset.theme = t === "dark" ? "dark" : "light"; store.set("kw_theme", document.documentElement.dataset.theme); document.dispatchEvent(new Event("kw-theme")); }
  if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = store.get("kw_theme") === "dark" ? "dark" : "light";
  window.KeepsWatchUI = Object.assign(window.KeepsWatchUI || {}, { device, deviceLabel, canPasskey, makePasskey, esc, FACE, MOON, SUN, setTheme });

  // The apps and their own sites. On the Keeps Watch page the houses link there. While new accounts are closed, an app shows "Visit Keeps Tally" to its own site; with no app, "See the whole family" goes to keepskeeps.com.
  const FAMILY = [["house", "Keeps House", "#8FE3B4"], ["tally", "Keeps Tally", "#CF4E76"], ["level", "Keeps Level", "#6FA3E8"], ["community", "Keeps Community", "#B3A1F2"]];
  const siteOf = (word) => FAMILY.some((f) => f[0] === word) ? `https://keeps${word}.com` : "https://keepskeeps.com";
  const visit = (word) => { const f = FAMILY.find((x) => x[0] === word); return f ? `Visit ${f[1]}` : "See the whole family"; };
  const out = (word, inner, cls = "") => `<a${cls ? ` class="${cls}"` : ""} href="${siteOf(word)}" target="_blank" rel="noopener">${inner}</a>`;

  // The bot check on "Create account" (Cloudflare Turnstile). Its script loads only when that form opens.
  let botScript = null;
  const loadBot = () => botScript || (botScript = new Promise((yes, no) => {
    if (window.turnstile) return yes(window.turnstile);
    const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true;
    s.onload = () => window.turnstile ? yes(window.turnstile) : no(new Error("bot")); s.onerror = () => no(new Error("bot")); document.head.append(s);
  }).catch((e) => { botScript = null; throw e; }));
  const CHECKING = `<p class="foot kw-checking" role="status">Checking that you're a person.</p>`;
  // The price comes from Keeps Watch as finished texts (it asks the signup service). There is no price in this file.
  const COUNT = { units: "How many units?", funds: "How many funds?" }, okCount = (v) => /^[1-9]\d{0,3}$/.test(v), okCode = (v) => /^[A-Z0-9]{6,16}$/.test(v);
  const priceHtml = (q, count) => !q ? `<p class="sub">Getting the price.</p>` : q.need ? `<p class="sub">Enter the number of ${count} to see the price.</p>`
    : !q.price ? `<p class="err-line" role="alert">We can't show the price right now. <button type="button" class="linkbtn" data-requote>Try again</button></p>`
    : `${q.price.offer ? `<span class="chip ok">${esc(q.price.offer)}</span>` : ""}${(q.price.no_bill ? [] : q.price.lines).map((l) => `<p class="kw-line"><span>${esc(l.label)}</span><span>${esc(l.amount)}</span></p>`).join("")}<p class="kw-line today"><span>You pay today</span><b>${esc(q.price.today)}</b></p>${q.price.then ? `<p class="sub">${esc(q.price.then)}</p>` : ""}`;
  const codeSay = (r, v) => r === "ok" ? ["ok", "Code added."] : r === "unknown" ? ["no", "We don't know this code. You can still pay without it."] : r === "slow" ? ["no", "Too many codes. Wait 1 hour and try again. You can still pay."] : v && !okCode(v) ? ["no", "A code has 6 to 16 letters and digits."] : ["", ""];
  const BOT_FAIL = "We couldn't check that you're a person. Reload the page and try again.";

  class KeepsSignin extends HTMLElement {
    connectedCallback() {
      this.app = this.getAttribute("app") || "keepswatch";
      this.appName = this.getAttribute("app-name") || "Keeps Watch";
      this.appWord = this.getAttribute("app-word") || "watch";
      this.appColor = this.getAttribute("app-color") || "var(--ink)";
      this.invite = this.getAttribute("invite") || ""; // the account site's /join/ page only
      this.starting = this.getAttribute("start") || ""; // our /start page only: the product that the person starts
      this.front = this.getAttribute("front") || ""; // our /open page only: the product that the person opens
      this.own = this.app === "keepswatch" && !this.invite && !this.starting && !this.front; // Keeps Watch's own page, not an app's sign-in form
      this.api = (this.getAttribute("api") || "").replace(/\/$/, "");
      this.hop = this.getAttribute("state") || "";
      this.botKey = this.getAttribute("bot-key") || "";
      this.signupsClosed = !this.starting; // in an app: until Keeps Watch says that this product is open
      this.state = { view: "signin", email: "", vals: {} };
      if (this.invite) this.state.view = "joinwait";
      if (this.hasAttribute("noapp")) { this.preset = true; Object.assign(this.state, { view: "noapp", email: this.getAttribute("noapp") }); }
      if (this.starting) { this.preset = true; this.state.view = this.getAttribute("view") || "create"; }
      const pv = this.getAttribute("preview");
      if (pv) { // Demo screens page only: one screen with made-up data and no network.
        this.preview = true;
        const SAMPLE = { name: "Kim Sample", email: "kim@example.test", company: "Sample House" };
        const map = { signin: { view: "signin" }, error: { view: "code", err: "That code isn't right.", vals: { code: "419" } }, code: { view: "code", vals: { code: "419" } },
          pay: { view: "pay" }, "pay-ok": { view: "pay", referral: "FRIEND2026", ref: "ok" }, "pay-no": { view: "pay", referral: "WRONG123", ref: "unknown" }, "pay-free": { view: "pay", quote: { price: { lines: [{ label: "x", amount: "x" }], today: "$0", then: "You won't get a bill for this company.", offer: null, no_bill: true } } }, "pay-off": { view: "pay", quote: { price: null } }, "create-need": { view: "create", quote: { need: true } }, "create-off": { view: "create", quote: { price: null } },
          create: { view: "create" }, bot: { view: "create", botShow: true }, checking: { view: "create", checking: true, vals: SAMPLE }, full: { view: "create", err: "We can't open new accounts right now. Try again tomorrow.", vals: SAMPLE }, botfail: { view: "create", err: BOT_FAIL, vals: SAMPLE }, addpk: { view: "addpk" }, "addpk-required": { view: "addpk", required: true }, pkfail: { view: "pkfail" }, stuck: { view: "stuck" }, noapp: { view: "noapp" }, company: { view: "company", newCompany: "Sample House", companies: this.getAttribute("noun") === "house" ? [{ company_id: "c_a", company: "Oak House", has: "x" }] : [{ company_id: "c_a", company: "Sample Property Co" }, { company_id: "c_b", company: "Second Sample Co", has: "x" }] }, ...(window.KeepsWatchUI.START_SCREENS ? window.KeepsWatchUI.START_SCREENS(this.appName, this.getAttribute("noun"), "o_sample") : {}), done: { view: "done", how: "code", first: "Kim" }, closed: { view: "create" },
          join: { view: "join", inv: { company: "Sample Property Co", by: "Kim Sample", role: "Staff", email: "jo@example.test", terms: true } }, joindead: { view: "joindead", err: "This invite doesn't work anymore. Ask the person who invited you to send a new one." } };
        map.error = { view: "code", err: "That code isn't right or has expired. Send a new one.", codeErr: true };
        Object.assign(this.state, { email: "kim@example.test" }, map[pv] || {});
        { const n = this.getAttribute("units") || this.getAttribute("funds"), cn = this.getAttribute("count"), st = this.state; Object.assign(st, { company: "Sample House", order: "o_sample", count: n || "" }); if (!("quote" in st)) st.quote = window.KeepsWatchUI.SAMPLE_QUOTE ? { ...window.KeepsWatchUI.SAMPLE_QUOTE(n ? `${n} ${cn}` : "One house"), referral: st.ref || null } : null; }
        if (["create", "bot", "checking", "full", "botfail", "create-need", "create-off"].includes(pv)) this.signupsClosed = false;
      }
      this.render();
      if (this.invite && !this.preview) this.openInvite();
      if (!this.preview && !this.preset) fetch(this.api + "/v1/status?app=" + encodeURIComponent(this.front || this.app), { credentials: "omit" }).then((r) => r.json()).then((j) => { window.KeepsWatchUI.passkeysOn = j.passkeys === true; if (j.passkeys === true) this.set({}); if (j.open === false) return this.go("closed"); if (j.signup === true && !this.own && !this.invite) { this.signupsClosed = false; this.set({}); /* set() keeps what the person already typed */ } }).catch(() => {});
    }
    // An invite: read it (this changes nothing), then the name (new people only), then the emailed code.
    async openInvite() {
      try { const inv = await this.call("/v1/invites/look", { token: this.invite }); this.state.email = inv.email; this.go("join", { inv }); }
      catch (e) { this.go("joindead", { err: e.message }); }
    }
    call(path, body) { return post(this.api, path, body); }
    snapshot() { const f = this.querySelector("form"); if (!f) return {}; const v = {}; f.querySelectorAll("input[name]").forEach((i) => { v[i.name] = i.type === "checkbox" ? i.checked : i.value; }); const r = f.querySelector("input[type=radio]:checked"); if (r) v[r.name] = r.value; return v; }
    set(patch) {
      const keep = !patch.view || patch.view === this.state.view;
      const vals = patch.vals || (keep ? { ...this.state.vals, ...this.snapshot() } : {});
      Object.assign(this.state, patch, { vals }); this.render();
    }
    go(view, extra = {}) { this.set({ view, err: "", note: "", codeErr: false, ...extra }); }
    finish(j, firstCode) {
      if (j.first) this.state.firstName = j.first;
      if (j.device_token) store.set("kw_device_" + this.app, j.device_token);
      if (this.starting) { this.go("done", { how: "code", first: this.state.firstName }); return this.dispatchEvent(new CustomEvent("keeps-start", { bubbles: true, detail: { pass: j.pass, start: j.start || null } })); }
      if (j.need === "addpk") return this.go("addpk", { setup: j.setup, required: true });
      // Offer Face ID once after the first code, and after later codes until the person skips it on this browser.
      if (j.setup && canPasskey() && (firstCode || !store.get("kw_pk_later"))) return this.go("addpk", { setup: j.setup, required: false });
      this.done(j.pass, undefined, j.link);
    }
    // The signed-in moment: shown while the app opens; the pass goes to the app at once, nobody waits for the animation.
    done(pass, how, link) {
      if (link) { // to Keeps Watch in this tab; never in an address
        this._pass = null; this.go("done", { how: how || this.state.how || "code", first: this.state.firstName });
        const f = document.createElement("form"); f.method = "post"; f.action = this.api + "/go/in"; f.hidden = true;
        for (const [k, v] of [["link", link], ["state", this.hop]]) { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; f.append(i); }
        clearTimeout(this._slow); this._slow = setTimeout(() => { if (this.state.view === "done") this.go("stuck"); }, 10000);
        document.body.append(f); f.submit(); f.remove(); return;
      }
      this._pass = { pass, at: Date.now(), refused: false };
      this.go("done", { how: how || this.state.how || "code", first: this.state.firstName });
      clearTimeout(this._slow);
      // The app answers the pass: it opens itself, or calls fail(). If nothing happens in 3 seconds, say so plainly.
      this._slow = setTimeout(() => { if (this.state.view === "done") this.go("stuck"); }, 3000);
      this.dispatchEvent(new CustomEvent("keeps-pass", { bubbles: true, detail: { pass, hold: () => clearTimeout(this._slow),
        fail: (msg) => { clearTimeout(this._slow); if (this._pass) this._pass.refused = true; this.go("stuck", { err: msg || "" }); } } }));
    }
    // Try again: send the same pass if it is still fresh and was not refused; otherwise sign in again (one tap with Face ID).
    retry() {
      const p = this._pass;
      if (p && !p.refused && Date.now() - p.at < 45000) return this.done(p.pass, this.state.how);
      this._pass = null; this.go("signin", { vals: { email: this.state.email || "" } });
    }
    async afterPk(added) {
      try { if (!added) store.set("kw_pk_later", new Date().toISOString()); const j = await this.call("/v1/setup/pass", { setup: this.state.setup, link: !!this.hop }); if (j.first) this.state.firstName = j.first; this.done(j.pass, added ? "passkey" : "code", j.link); }
      catch (e) { this.set({ err: e.message }); }
    }
    async passkey() {
      try {
        const o = await this.call("/v1/signin/passkey/options"); const pk = o.publicKey;
        const cred = await navigator.credentials.get({ publicKey: { ...pk, challenge: unb64u(pk.challenge), allowCredentials: (pk.allowCredentials || []).map((c) => ({ ...c, id: unb64u(c.id) })) } });
        const r = cred.response;
        const j = await this.call("/v1/signin/passkey", { challengeId: o.challengeId, app_id: this.app, link: !!this.hop, credential: { id: cred.id, type: cred.type,
          response: { clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature), userHandle: r.userHandle ? b64u(r.userHandle) : null } } });
        if (j.first) this.state.firstName = j.first;
        this.done(j.pass, "passkey", j.link);
      } catch (e) {
        if (["NotAllowedError", "AbortError", "SecurityError", "InvalidStateError"].includes(e.name)) return this.go("pkfail");
        this.set({ err: e.message });
      }
    }
    // Draws the check in the open form. It shows only when Cloudflare wants the person to do something. Each token works once,
    // so every new drawing of the form (also after an error) starts a new one.
    mountBot() {
      const box = this.querySelector("[data-bot]"); if (!box || this.preview) return;
      let done, fail; const bot = this._bot = { token: new Promise((y, n) => { done = y; fail = n; }) }; bot.token.catch(() => {});
      loadBot().then((ts) => { if (!box.isConnected) return;
        const again = () => { bot.token = new Promise((y, n) => { done = y; fail = n; }); bot.token.catch(() => {}); };
        bot.id = ts.render(box, { sitekey: this.botKey, action: "signup", theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light", size: "flexible", appearance: "interaction-only", "response-field": false,
          callback: (t) => done(t), "expired-callback": again, "error-callback": () => { fail(new Error(BOT_FAIL)); return true; } });
      }).catch(() => fail(new Error(BOT_FAIL)));
    }
    // The price on the form and on the pay step. It follows what the person types; the pay button works only while the price on the page is right.
    mountPrice() {
      const box = this.querySelector("[data-price]"); if (!box) return;
      const f = box.closest("form"), count = this.getAttribute("count"), n = count && f.querySelector(`input[name=${count}]`), code = f.querySelector("input[name=referral]"), pay = f.querySelector("[data-pay]"), said = f.querySelector("[data-code-says]");
      const show = (q) => { this._quote = q; box.innerHTML = priceHtml(q, count); if (pay) { pay.disabled = !(q && q.price); const free = !!(q && q.price && q.price.no_bill), at = this.querySelectorAll("[data-stripe]"); pay.textContent = free ? "Continue" : "Continue to payment"; at.forEach((x) => { x.hidden = free; }); } if (said && q) { const [c, t] = codeSay(q.referral, code.value); said.className = `code-says ${c}`; said.textContent = t; } const b = box.querySelector("[data-requote]"); if (b) b.onclick = ask; };
      const ask = async () => {
        const turn = this._turn = (this._turn || 0) + 1; if (n && !okCount(n.value)) return show({ need: true });
        show(null); const body = { ...(n ? { [count]: n.value } : {}) }; let q;
        try { q = pay ? await this.call(`/v1/me/orders/${this.state.order}/price`, { ...body, referral: !code.value || okCode(code.value) ? code.value : undefined }) : await this.call("/v1/start/price", { ...body, product: this.starting, cycle: this.getAttribute("cycle") || undefined}); }
        catch (e) { if (pay && (e.code === "signed_out" || e.code === "order_paid")) return location.reload(); q = { price: null }; }
        if (turn === this._turn && box.isConnected) show(q);
      };
      if (this.preview) return show(this.state.quote || null);
      const soon = (ms) => () => { this._turn = (this._turn || 0) + 1; show(null); clearTimeout(this._ask); this._ask = setTimeout(ask, ms); };
      if (n) n.addEventListener("input", () => { n.value = n.value.replace(/\D/g, "").slice(0, 4); soon(400)(); });
      if (code) code.addEventListener("input", () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16); soon(900)(); });
      const key = n ? n.value : ""; if (!pay && this._quote && this._quoteFor === key) show(this._quote); else ask(); this._quoteFor = key;
    }
    dropBot() { const b = this._bot; this._bot = null; if (b && b.id && window.turnstile) try { window.turnstile.remove(b.id); } catch (e) {} }
    codeCells(bad) { return `<div class="code${bad ? " bad" : ""}" data-code><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 \-]*" required aria-label="6-digit code">${"<span></span>".repeat(6)}</div>`; }
    view() {
      const s = this.state, d = device(), pk = canPasskey();
      const err = s.err ? `<div class="err" role="alert">${esc(s.err)}</div>` : "", note = s.note ? `<div class="ok" role="status">${esc(s.note)}</div>` : "";
      const demo = s.demo ? `<div class="demo" role="note">Demo copy only: no email is sent. Your code is <b>${esc(s.demo)}</b>. The real build never shows this.</div>` : "";
      const head = (t, sub) => `<h1>${t}</h1>${sub ? `<p class="sub">${sub}</p>` : ""}`;
      if (s.view === "signin") return `<div class="lab">${esc(this.appName)}</div>${head("Sign in")}${err}${note}
        ${pk ? `<button type="button" class="btn primary" data-a="passkey">${FACE}Sign in with ${esc(d.name)}</button><div class="or"><span>or use your email</span></div>` : ""}
        <form data-f="start" novalidate><label class="f">Email<input type="email" name="email" autocomplete="username webauthn" required></label>
        <button class="btn${pk ? "" : " primary"}">Continue</button></form>
        ${this.own ? `<details class="kw-start"><summary>New here? <span>Start with a Keeps app</span>.</summary><ul>${FAMILY.map(([w, n]) => `<li>${out(w, `${n}<span aria-hidden="true">&#8599;</span>`)}</li>`).join("")}</ul></details>` : this.signupsClosed ? "" : `<p class="foot">New here? ${this.starting ? `<button type="button" class="linkbtn" data-a="create">Create account</button>` : `<a class="linkbtn" href="${esc(this.api)}/start?app=${encodeURIComponent(this.front || this.app)}">Create account</a>`}</p>`}`;
      const noun = this.getAttribute("noun") || "company", nameField = (v = "") => `<label class="f">${noun === "house" ? "House" : "Company"} name<input type="text" name="company" autocomplete="${noun === "house" ? "off" : "organization"}" maxlength="120" placeholder="Your ${esc(noun)}" value="${esc(v)}" required></label>`;
      const out2 = (attr, t) => `<a href="${esc(this.getAttribute(attr) || "#")}" target="_blank" rel="noopener">${t}</a>`, ours = (p, t) => `<a href="${esc(this.api)}/${p}" target="_blank" rel="noopener">${t}</a>`;
      const agree = `<p class="foot agree">By continuing, you agree to the ${this.starting ? `Keeps Watch ${ours("terms", "Terms")} and ${ours("privacy", "Privacy Policy")}, and the ${esc(this.appName)} ${out2("terms", "Terms")} and ${out2("privacy", "Privacy Policy")}` : `${ours("terms", "Terms")} and the ${ours("privacy", "Privacy Policy")}`}.</p>`;
      const count = this.getAttribute("count"), countField = (v) => count ? `<label class="f">${COUNT[count]}<input type="text" inputmode="numeric" name="${count}" maxlength="4" autocomplete="off" placeholder="1 to 9999" value="${okCount(String(v)) ? v : ""}" required></label>` : "";
      // The pay step: the price for this company, and then Stripe. A plain form: the browser goes to the payment page by itself.
      if (s.view === "pay") return `<div class="lab">${esc(this.appName)} · step 3 of 3</div>${head("Check your order", esc(s.company))}${err}
        <form method="post" action="/start/pay" novalidate><input type="hidden" name="order" value="${esc(s.order)}">${countField(s.count || "")}
        <label class="f">Have a code? (optional)<input type="text" name="referral" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(s.referral || "")}"><small class="code-says" data-code-says role="status"></small></label>
        <div class="kw-price" data-price aria-live="polite"></div>
        <p class="sub" data-stripe>If we can't set you up within one business day, you get all your money back.</p>
        <button class="btn primary" data-pay disabled>Continue to payment</button></form>
        <p class="foot"><span data-stripe>You pay on Stripe's page. </span><a href="/">Finish later</a></p>`;
      // Signed in by code already: no email, no code. A new company, or one that the person owns.
      if (s.view === "company") { const own = s.companies || [], opt = (v, t, line, on) => `<label class="kw-pick"><input type="radio" name="company_id" value="${esc(v)}"${on ? " checked" : ""}><span><b>${esc(t)}</b><small>${line}</small></span></label>`;
        const house = noun === "house", fresh = opt("new", house ? "New house" : "Start a new company", "It has its own people and apps", true), mine = own.map((c) => opt(c.company_id, house ? `Open ${c.company}` : c.company, house ? "You own this house" : c.has ? `Has ${esc(this.appName)} already. Opens it.` : "You own this company")).join("");
        return `<div class="lab">${esc(this.appName)}</div>${head(own.length ? (house ? "Open your house, or start a new one" : "Choose a company") : `Start ${esc(this.appName)}`, own.length && !house ? `Where do you want to use ${esc(this.appName)}?` : "")}${err}
        <form data-f="company" novalidate>${own.length ? `<div class="kw-picks" role="radiogroup" aria-label="${house ? "House" : "Company"}">${house ? mine + fresh : fresh + mine}</div>` : `<input type="hidden" name="company_id" value="new">`}
        <div class="kw-newname">${nameField(s.newCompany)}</div>${agree}
        <button class="btn primary">Continue</button></form>
        <p class="foot">Signed in as ${esc(s.email)} <button type="button" class="linkbtn" data-a="out">Use another email</button></p>`; }
      // One plain message with at most one button (the pages around a payment).
      if (s.view === "msg") return `<div class="lab">${esc(s.lab || this.appName)}</div>${head(esc(s.title), esc(s.sub || ""))}${s.bar ? `<div class="bar wait" role="status" aria-label="Please wait"><i></i></div>` : ""}${err}
        ${s.act ? `<form method="post" action="${esc(s.act)}"><input type="hidden" name="order" value="${esc(s.order)}">${s.app ? `<input type="hidden" name="app" value="${esc(s.app)}">` : ""}<button class="btn primary">${esc(s.btn)}</button></form>` : ""}${s.links ? `<ul class="kw-links">${s.links.map(([h, t, line]) => `<li><a href="${esc(h)}">${line ? `<span>${esc(t)}<small>${esc(line)}</small></span>` : `${esc(t)}<span aria-hidden="true">&#8599;</span>`}</a></li>`).join("")}</ul>` : ""}
        ${s.go ? `<a class="btn${s.go[3] ? "" : " low"}${s.go[2] ? " primary" : ""}" href="${esc(s.go[0])}">${esc(s.go[1])}</a>` : ""}
        ${s.back ? `<p class="foot"><a href="${esc(s.back)}">Go to ${esc(this.appName)}</a></p>` : ""}${s.home ? `<p class="foot"><a href="/">Go to your account</a></p>` : ""}`;
      if (s.view === "noapp") return `<div class="lab">${esc(this.appName)}</div>${head(`${esc(this.appName)} isn't on for you yet.`, `Ask an owner or admin of your company to give you ${esc(this.appName)}.`)}
        <p class="foot">Signed in as ${esc(s.email)}</p><button type="button" class="btn low" data-a="another">Use another email</button>`;
      if (s.view === "joinwait") return `<div class="lab">Keeps Watch</div>${head("Opening your invite")}`;
      if (s.view === "joindead") return `<div class="lab">Keeps Watch</div>${head("This invite is closed")}${err}<p class="foot">Have an account? <a href="/">Sign in</a></p>`;
      if (s.view === "join") { const i = s.inv; return `<div class="lab">Keeps Watch · You're invited</div>${head(`Join ${esc(i.company)}`, `${esc(i.by)} invited you to join as ${esc(i.role)}.`)}${err}
        <form data-f="join" novalidate>${i.has_account ? "" : `<label class="f">Your name<input type="text" name="name" autocomplete="name" maxlength="120" placeholder="First and last name" required></label>`}
        <div class="f"><span id="kw-inv-email">Email</span><div class="kw-fixed" role="group" aria-labelledby="kw-inv-email"><span>${esc(i.email)}</span><small>From your invite</small></div></div>
        ${i.terms ? `<p class="foot agree">By continuing, you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>` : ""}
        <button class="btn primary">Continue</button></form>`; }
      if (s.view === "code") return `<div class="lab">${esc(this.appName)}, step 2 of ${this.starting ? 3 : 2}</div>${head("Check your email")}<p class="who-line"><span>${esc(s.email)}</span>${this.invite ? "" : `<button type="button" class="linkbtn" data-a="change">Change</button>`}</p>
        <p class="sub" style="margin-top:-6px">${this.invite || s.signup ? "We sent it a 6-digit code. It works for 10 minutes." : "If that email has a Keeps account, we sent it a 6-digit code. It works for 10 minutes."}</p>${demo}
        <form data-f="code" novalidate>${note}${this.codeCells(s.codeErr)}${s.err ? `<p class="err-line" role="alert">${esc(s.err)}</p>` : ""}
        ${this.hasAttribute("no-remember") ? "" : `<label class="remember"><input type="checkbox" name="remember" value="1"${s.vals && "remember" in s.vals ? "" : " checked"}><span>Remember this device for 30 days<small>Don't check this on a shared computer.</small></span></label>`}
        <button class="btn primary">${this.starting && s.signup ? "Continue" : "Sign in"}</button></form>
        <p class="foot"><button type="button" class="linkbtn" data-a="resend">Send a new code</button><span class="hint">No code? Check the spelling of your email, then your spam folder.</span></p>`;
      if (s.view === "create" && this.signupsClosed) return `${head("New accounts aren't open yet.")}<p class="foot">${out(this.appWord, visit(this.appWord))}</p>
        <div class="links"><span>Already have an account? <button type="button" data-a="signin">Sign in</button></span></div>`;
      if (s.view === "create") return `<div class="lab">${esc(this.appName)} · step 1 of 3</div>${head("Create your account")}${err}
        <form data-f="create" novalidate><label class="f">Your name<input type="text" name="name" autocomplete="name" maxlength="120" placeholder="First and last name" required></label>
        <label class="f">Email<input type="email" name="email" autocomplete="email" placeholder="you@company.com" required></label>
        ${nameField()}${countField(s.count || this.getAttribute(this.getAttribute("count") || "") || "")}
        <div class="kw-price" data-price aria-live="polite"></div>${this.getAttribute("ref") ? `<p class="codeline"><span>Your code: <b>${esc(this.getAttribute("ref"))}</b></span><small class="code-says">We check this code before you pay.</small></p>` : ""}
        <div class="kw-bot" data-bot>${s.botShow ? `<div class="kw-bot-sample">Cloudflare's check shows here, only when it needs the person.</div>` : ""}</div>${s.checking ? CHECKING : ""}
        <label class="remember"><input type="checkbox" name="news" value="1"><span>Send me news about Keeps by email<small>You can change this in your account.</small></span></label>
        ${agree}
        <button class="btn primary"${s.checking ? " disabled" : ""}>Continue</button></form>
        <p class="foot">Have an account? <button type="button" class="linkbtn" data-a="signin">Sign in</button></p>`;
      if (s.view === "addpk" && s.required) return `<div class="big warn">${FACE}</div><div class="lab">Your company</div>${head(`Add ${esc(d.name)}`, `Your company requires ${esc(d.name)} to sign in. Add it to continue.`)}${err}
        <button type="button" class="btn primary" data-a="addpk">${FACE}Add ${esc(d.name)}</button>
        <p class="foot">Not now? <button type="button" class="linkbtn" data-a="change">Sign out</button></p>`;
      if (s.view === "addpk") return `<div class="big">${FACE}</div>${head(`Add ${esc(d.name)}`, "Sign in with a glance or a touch.")}${err}
        <ul class="facts"><li>No waiting for an email.</li><li>It only works on real Keeps sites.</li><li>Your face or fingerprint never leaves your device.</li></ul>
        <button type="button" class="btn primary" data-a="addpk">${FACE}Add ${esc(d.name)}</button>
        ${s.required ? "" : `<button type="button" class="btn skip" data-a="later">Skip for now</button><p class="later-line">You can add it later in your account.</p>`}`;
      if (s.view === "pkfail") return `${head(`${esc(d.name)} didn't open.`)}${err}
        <button type="button" class="btn primary" data-a="passkey">${FACE}Try again</button><button type="button" class="btn" data-a="usecode">Email me a code</button>`;
      if (s.view === "closed") return `${head("Sign-in isn't open yet", "Keeps Watch is almost ready. Check back soon.")}`;
      const tick = `<span class="tick" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17l9-10"/></svg></span>`;
      if (s.view === "done") return `<div class="done"><div class="done-row">${tick}<span class="lab">Signed in with ${s.how === "passkey" ? esc(d.short === "Face ID" ? "Face ID" : d.name) : "a code"}</span></div>${head(`Welcome${this.invite || s.signup ? "" : " back"}${s.first ? `, ${esc(s.first)}` : ""}`)}
        <p class="sub" role="status">${this.starting ? "Next: payment." : `Opening ${esc(this.appName)}.`}</p><div class="bar" aria-hidden="true"><i></i></div></div>`;
      if (s.view === "stuck") return `${head(`${esc(this.appName)} didn't open.`, s.err ? "" : "It's taking longer than it should.")}${err}
        <button type="button" class="btn primary" data-a="retry">Try again</button>`;
      return "";
    }
    render() {
      this.dropBot();
      const word = (w, c, cls = "") => `<span class="wm${cls}">keeps<b>${esc(w)}</b>${HOUSE(c)}</span>`;
      const panelColor = /var\(--ink\)/.test(this.appColor) ? "var(--panel-ink)" : this.appColor;
      // The family panel: a street of the four Keeps houses.
      // This app's house is large and full colour; the others small and quiet. With no app chosen (Keeps Watch itself) all four are equal.
      // The street never shows which apps an account has: it is the same for every visitor.
      const cur = FAMILY.some((f) => f[0] === this.appWord) ? this.appWord : null;
      const roof = (c, px, op) => `<svg viewBox="0 0 24 24" width="${px}" height="${px}" aria-hidden="true"><path fill="${c}"${op ? ` opacity="${op}"` : ""} d="M12 2 2 10.5V22h20V10.5z"/></svg>`;
      const street = `<div class="kw-street${cur ? "" : " all"}" role="${this.own ? "group" : "img"}" aria-label="The Keeps family: House, Tally, Level and Community">${FAMILY.map(([w, n, c]) => {
        const me = w === cur, px = cur ? (me ? 176 : 96) : 120;
        if (this.own) return `<a class="st" href="${siteOf(w)}" target="_blank" rel="noopener" aria-label="${n}"><div class="sky">${roof(c, px)}</div><span class="gl"></span><span class="wm">keeps<b>${w}</b><span class="go" aria-hidden="true">&#8599;</span></span></a>`;
        return `<div class="st${me ? " cur" : ""}"><div class="sky">${roof(c, px, cur && !me ? ".42" : "")}</div><span class="gl"></span><span class="wm">keeps<b>${w}</b></span></div>`; }).join("")}</div>`;
      const mini = `<span class="kw-mini" aria-hidden="true">${FAMILY.map(([w, , c]) => roof(c, w === cur ? 20 : 14, cur && w !== cur ? ".42" : "")).join("")}</span>`;
      const panel = `<aside class="kw-panel"><span class="kw-bandwm" aria-label="${esc(this.appName)}">${word(this.appWord, panelColor)}</span>
        <div class="kw-pitch"><span class="lab">The Keeps family</span><h2>One sign-in for every Keeps app.</h2><p>Keeps is a family of apps for running buildings, funds, construction jobs and shared houses.</p></div>
        ${street}
        <div class="kw-trust"><span class="lab">Protected by</span>${word("watch", "var(--panel-ink)")}<p>${canPasskey() ? "No passwords to steal. Your face or fingerprint never leaves your device." : "There are no passwords to steal. We email you a code that works once."} <a href="${esc(this.api)}/security" target="_blank" rel="noopener">How it works</a></p></div></aside>`;
      const dark = document.documentElement.dataset.theme === "dark";
      // No light/dark button on sign-in screens: they open in light, or in the mode chosen on this device.
      const theme = this.hasAttribute("theme-toggle") ? `<button type="button" class="sq kw-theme" data-theme-toggle aria-label="${dark ? "Use light mode" : "Use dark mode"}" title="${dark ? "Light mode" : "Dark mode"}">${dark ? SUN : MOON}</button>` : "";
      const STEP = { signin: "Sign in", code: "Step 2 of 2", create: "New account", addpk: "Face ID", pkfail: "Sign in", done: "Signed in", closed: "Sign in", noapp: "Sign in", company: "New account", msg: "New account", pay: "New account", join: "Invite", joinwait: "Invite", joindead: "Invite" };
      const band = `<span class="kw-step">${esc(this.getAttribute("step") || STEP[this.state.view] || "")}</span>`;
      const footTrust = `<p class="kw-foot-trust">Protected by ${word("watch", "var(--ink)")}</p>`;
      const bandTheme = theme ? theme.replace('class="sq kw-theme"', 'class="sq kw-theme band"') : "";
      this.innerHTML = `<div class="kw-split">${panel.replace("</aside>", `<span class="kw-bandr">${band}${mini}${bandTheme}</span></aside>`)}<section class="kw-form">${theme}<div class="kw-inner">${this.view()}${footTrust}</div>${this.own ? `<nav class="kw-about" aria-label="About Keeps Watch"><a href="/security">Security</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></nav>` : ""}</section></div>`;
      this.querySelectorAll("[data-theme-toggle]").forEach((t) => t.addEventListener("click", () => { window.KeepsWatchUI.setTheme(dark ? "light" : "dark"); this.render(); }));
      const v = this.state.vals || {};
      this.querySelectorAll("input[name]").forEach((i) => { if (!(i.name in v)) return; if (i.type === "checkbox") i.checked = !!v[i.name]; else if (i.type === "radio") i.checked = i.value === v[i.name]; else i.value = v[i.name]; });
      if (this.state.view === "create") this.mountBot();
      this.mountPrice(); // after the fields have their values
      const code = this.querySelector("[data-code]");
      if (code) { const inp = code.querySelector("input"), cells = code.querySelectorAll("span");
        let last = 0; const up = (ev) => { inp.value = inp.value.replace(/\D/g, "").slice(0, 6); const jump = inp.value.length - last; last = inp.value.length; cells.forEach((c, i) => { c.textContent = inp.value[i] || ""; c.classList.toggle("cur", document.activeElement === inp && i === Math.min(inp.value.length, 5)); });
          if (ev && ev.type === "input" && jump > 1 && inp.value.length === 6 && inp.form && !this.preview) inp.form.requestSubmit(); };
        ["input", "focus", "blur"].forEach((e) => inp.addEventListener(e, up)); code.addEventListener("click", () => inp.focus({ preventScroll: true })); if (!this.preview) inp.focus({ preventScroll: true }); up(); }
      this.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", async () => {
        if (this.preview) return;
        const a = b.dataset.a;
        if (a === "passkey") return this.passkey();
        if (a === "addpk") { try { await makePasskey(this.api, "/v1/setup/passkey/options", "/v1/setup/passkey", { setup: this.state.setup }); return this.afterPk(true); }
          catch (e) { return this.set({ err: e.name === "NotAllowedError" ? `${device().name} didn't open. Try again.` : e.message }); } }
        if (a === "later") return this.afterPk(false);
        if (a === "resend") return this.call("/v1/codes/resend", { challenge: this.state.challenge, bind: this.state.bind })
          .then((j) => this.set({ challenge: j.challenge, bind: j.bind, demo: j.demo_code, err: "", note: "A new code is on its way." })).catch((e) => this.set({ err: e.message, note: "" }));
        if (a === "retry") return this.retry();
        if (a === "out") return this.dispatchEvent(new CustomEvent("keeps-out", { bubbles: true }));
        if (a === "another" && this.preset) return this.dispatchEvent(new CustomEvent("keeps-another", { bubbles: true }));
        if (a === "another") return this.go("signin", { vals: {}, email: "" });
        if (a === "change" && this.starting && this.state.signup) return this.go("create", { vals: this.state.typed || {} });
        if (a === "change" || a === "usecode") { this.go("signin", { vals: { email: this.state.email } }); const i = this.querySelector("input[name=email]"); if (i) i.focus(); return; }
        this.go(a, a === "signin" || a === "create" ? { vals: { email: this.state.email } } : {});
      }));
      const f = this.querySelector("form");
      if (!f) return;
      if (this.preview) return f.addEventListener("submit", (e) => e.preventDefault());
      if (!f.dataset.f) return; // a plain form: the browser sends it
      f.addEventListener("submit", async (ev) => {
        ev.preventDefault(); const d = Object.fromEntries(new FormData(f)); f.querySelectorAll("button").forEach((x) => (x.disabled = true));
        try {
          const v = f.dataset.f;
          if (v === "start") { this.state.email = d.email; const j = await this.call("/v1/signin/start", { email: d.email, app_id: this.app, device_token: store.get("kw_device_" + this.app), link: !!this.hop });
            if (j.pass || j.link) return this.finish(j, false); this.go("code", { signup: false, challenge: j.challenge, bind: j.bind, demo: j.demo_code, first: false }); }
          if (v === "create") { this.state.email = d.email;
            const btn = f.querySelector("button.primary"), wait = setTimeout(() => { if (f.isConnected) btn.insertAdjacentHTML("beforebegin", CHECKING); }, 400);
            let bot; try { bot = await this._bot.token; } finally { clearTimeout(wait); }
            const more = Object.fromEntries(["units", "funds"].filter((k) => d[k]).map((k) => [k, d[k]]));
            this.state.typed = { name: d.name, email: d.email, company: d.company, news: !!d.news, ...more };
            const j = await this.call("/v1/signup/start", { product: this.starting, ...more, cycle: this.getAttribute("cycle") || undefined, referral: this.getAttribute("ref") || undefined, email: d.email, name: d.name, company: d.company, news: !!d.news, bot });
            this.go("code", { challenge: j.challenge, bind: j.bind, demo: j.demo_code, first: true, signup: true }); }
          if (v === "company") { const j = await this.call("/v1/me/orders", { product: this.starting, ...Object.fromEntries(["units", "funds", "cycle"].map((k) => [k, (this.state.typed || {})[k] || this.getAttribute(k) || undefined])), referral: this.getAttribute("ref") || undefined, company_id: d.company_id, company: d.company }); return this.dispatchEvent(new CustomEvent("keeps-order", { bubbles: true, detail: j })); }
          if (v === "join") { const j = await this.call("/v1/invites/start", { token: this.invite, name: d.name }); return this.go("code", { challenge: j.challenge, bind: j.bind, demo: j.demo_code, first: false }); }
          if (v === "code") this.finish(await this.call(this.invite ? "/v1/invites/accept" : "/v1/signin/code", { token: this.invite || undefined, challenge: this.state.challenge, bind: this.state.bind, code: d.code, app_id: this.app, remember: !!d.remember, label: deviceLabel(), link: !!this.hop && !this.invite }), this.state.first);
        } catch (e) {
          if (e.code === "no_app") return this.go("noapp"); // the code was right, but no company gave this person the app
          if (f.dataset.f === "code") { this.set({ err: e.message, codeErr: true, vals: { ...this.snapshot(), code: "" } }); return; }
          this.set({ err: e.message });
        }
      });
    }
  }
  customElements.define("keeps-signin", KeepsSignin);
})();
