/* Generated from keeps-design 08316d9. Edit it in keeps-design, not here. */
// Keeps Design: list head details. Opt in on a list card:
//   <div class="ut-card" data-kd-list="units-by-building" data-kd-noun="unit|units" data-kd-views>
//     <div class="rp-head"><h2 class="ut-title">…</h2></div> … <table class="ut">…</table></div>
// 1. Facts line on the head's baseline: "42 units · sorted by days late"; filtered: "6 of 42 units".
// 2. Table / Cards switch (data-kd-views): a .kd-seg at the right end; the choice is kept per list on this device.
//    Under 720px it hides and the list shows cards.
// 3. Row height button: Comfortable (44px, default) or Compact (36px); table view on desktop only.
// Lists are often rebuilt on every render, so this runs again on any new card and keeps the saved choices.
(function () {
  const KEY = (id, what) => `kd.list.${id}.${what}`;
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // Row height icons: the icon shows the current state. Comfortable: lines apart, arrows pushing out. Compact: lines together, arrows pushing in.
  const ICON = { comfortable: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4.67h16M4 19.33h16M12 8v8M9.5 10.5 12 8l2.5 2.5M9.5 13.5 12 16l2.5-2.5"/></svg>', compact: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.67h16M4 15.33h16M12 1.5v4.5M9.5 3.5 12 6l2.5-2.5M12 22.5V18M9.5 20.5 12 18l2.5 2.5"/></svg>' };

  // Record rows only: not the header, detail rows, or total lines (tr.kf-total, tr.sum, tr[data-kd-total]).
  function rows(t) { return [...t.querySelectorAll(":scope > tr, :scope > tbody > tr")].filter((r) => !r.querySelector(":scope > th") && !r.matches(".ut-more, .kf-total, .sum, [data-kd-total]")); }
  // Cards view and phone cards show each cell's column name; fill data-label from the header where the app didn't.
  function labels(t) {
    const hs = [...(t.querySelector("thead tr") || t.querySelector("tr")).children].map((h) => h.textContent.trim());
    t.querySelectorAll("tbody tr, :scope > tr").forEach((r) => { if (r.querySelector(":scope > th")) return; [...r.children].forEach((c, i) => { if (c.dataset.label == null) c.dataset.label = hs[i] || ""; }); });
  }
  // Empty values: a lone dash (en or em) becomes an en dash that a screen reader speaks as "none".
  function dashes(t) {
    t.querySelectorAll("td, td .ut-main, td b").forEach((n) => {
      if (n.children.length || n.dataset.kdNone) return; const v = (n.textContent || "").trim(); if (v !== "–" && v !== "—") return;
      n.dataset.kdNone = "1"; n.classList.add("kd-none"); n.textContent = "";
      const d = document.createElement("span"); d.setAttribute("aria-hidden", "true"); d.textContent = "–";
      const sr = document.createElement("span"); sr.className = "sr"; sr.textContent = "none"; n.append(d, sr);
    });
  }
  function facts(card, t) {
    const [one, many] = (card.dataset.kdNoun || "item|items").split("|");
    const all = rows(t), shown = all.filter((r) => !r.hidden && r.style.display !== "none");
    const n = (k) => `${k} ${k === 1 ? one : many || one}`;
    const parts = [shown.length < all.length ? `${shown.length} of ${n(all.length)}` : n(all.length)];
    const th = t.querySelector('th[aria-sort="ascending"], th[aria-sort="descending"]');
    if (th) parts.push(`sorted by ${th.textContent.trim().toLowerCase()}`);
    if (card.dataset.kdNote) parts.push(card.dataset.kdNote);
    return parts.join(" · ");
  }
  // Groups of one list (one card per building) share one set of tools: the first card shows them, every card follows.
  const same = (card) => [...document.querySelectorAll(`.ut-card[data-kd-list="${card.dataset.kdList || "list"}"]`)];
  function setView(card, view) {
    same(card).forEach((c) => c.classList.toggle("kd-cards", view === "cards"));
    card.querySelectorAll(".kd-views > button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === view)));
    if (window.kdGlide) window.kdGlide(card);
  }
  function setRows(card, size) {
    same(card).forEach((c) => c.classList.toggle("kd-compact", size === "compact"));
    const b = card.querySelector(".kd-rowh"); if (!b || b.dataset.s === size) return; b.dataset.s = size;
    const next = size === "compact" ? "Comfortable rows" : "Compact rows";
    b.setAttribute("aria-label", next); b.title = next; b.innerHTML = ICON[size === "compact" ? "compact" : "comfortable"];
  }
  function enhance(card) {
    const t = card.querySelector("table.ut"), head = card.querySelector(":scope > .rp-head"); if (!t || !head) return;
    const id = card.dataset.kdList || "list";
    if (!card._kd) {
      card._kd = true;
      const title = head.querySelector(".ut-title");
      // The old count note becomes part of the facts line.
      const sum = head.querySelector(":scope > .rp-sum");
      if (sum && !/^\d+$/.test(sum.textContent.trim()) && !card.dataset.kdNote) card.dataset.kdNote = sum.textContent.trim();
      if (sum) sum.remove();
      const f = el("span", "kd-facts"); f.setAttribute("aria-live", "polite");
      const group = el("span", "kd-titlegroup"); if (title) { title.replaceWith(group); group.append(title); } else head.prepend(group); group.append(f);
      const tools = el("span", "kd-listtools");
      const rb = el("button", "kd-rowh"); rb.type = "button";
      rb.addEventListener("click", () => { const s = card.classList.contains("kd-compact") ? "comfortable" : "compact"; put(KEY(id, "rows"), s); setRows(card, s); });
      tools.append(rb);
      if (card.hasAttribute("data-kd-views")) {
        const seg = el("span", "kd-seg kd-sm kd-views"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Show as");
        [["table", "Table"], ["cards", "Cards"]].forEach(([v, label]) => {
          const b = el("button", null, label); b.type = "button"; b.dataset.v = v;
          b.addEventListener("click", () => { put(KEY(id, "view"), v); setView(card, v); });
          seg.append(b);
        });
        tools.append(seg);
      }
      head.append(tools);
      if (same(card)[0] !== card) tools.hidden = true;
      const upd = () => { labels(t); dashes(t); f.textContent = facts(card, t); };
      new MutationObserver(upd).observe(t, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "aria-sort", "style"] });
      upd();
      setRows(card, get(KEY(id, "rows"), "comfortable"));
      if (card.hasAttribute("data-kd-views")) setView(card, get(KEY(id, "view"), "table"));
    }
  }
  const run = () => document.querySelectorAll(".ut-card[data-kd-noun]").forEach((c) => { if (!c._kd) enhance(c); });
  new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
  window.kdList = { refresh: run };
})();
