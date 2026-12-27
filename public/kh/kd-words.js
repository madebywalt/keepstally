/* Generated from keeps-design 08316d9. Edit it in keeps-design, not here. */
// Keeps Design: the words for status facts and data age.
// Pattern: "State · one fact". Days: "1 day", "6 days"; ahead: "today", "tomorrow", "in 3 days".
// Dates: "Dec 3" (the year only when it isn't this year). Ago: "2 min ago", "3 hours ago", "3 days ago"; a date after 30 days.
(function () {
  const DAY = 864e5;
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const toDate = (x) => (x instanceof Date ? x : typeof x === "number" ? new Date(x) : new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(x)) ? x + "T12:00:00" : x));
  const W = {
    days: (k) => n(Math.max(0, Math.round(k)), "day", "days"),
    ahead: (k) => (k <= 0 ? "today" : k === 1 ? "tomorrow" : `in ${W.days(k)}`),
    date: (x) => { const d = toDate(x); if (isNaN(d)) return ""; const o = { month: "short", day: "numeric" }; if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric"; return d.toLocaleDateString("en-US", o); },
    month: (x) => { const d = toDate(x); return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", year: "numeric" }); },
    ago: (x) => {
      const ms = Date.now() - toDate(x).getTime(); if (!(ms >= 0)) return W.date(x);
      const m = Math.floor(ms / 6e4); if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
      const h = Math.floor(m / 60); if (h < 24) return `${n(h, "hour", "hours")} ago`;
      const d = Math.floor(h / 24); return d < 30 ? `${n(d, "day", "days")} ago` : W.date(x);
    },
    since: (x) => Math.max(0, Math.floor((Date.now() - toDate(x).getTime()) / DAY)),
    // One status: state, an optional fact, and a tone (ok, due, bad or mute) for the chip's colour.
    status: (state, fact) => (fact ? `${state} · ${fact}` : state),
    // Data age for the line under a page title. kind "synced" or "entry"; at = last good time; failed = the last sync failed.
    // staleAfter (ms): when older, the phrase turns amber. Defaults: synced 24 hours, entry 30 days.
    age: ({ kind = "synced", at, failed = false, staleAfter, href } = {}) => {
      const s = document.createElement(href && failed ? "a" : "span"); s.className = "kd-age";
      if (href && failed) s.href = href;
      if (failed) { s.classList.add("bad"); s.textContent = at ? `Sync failed · Last good ${W.date(at)}` : "Sync failed"; return s; }
      if (!at) return null;
      const old = Date.now() - toDate(at).getTime() > (staleAfter || (kind === "entry" ? 30 * DAY : DAY));
      s.textContent = kind === "entry" ? `Last entry · ${W.date(at)}` : `Synced · ${W.ago(at)}`;
      if (old) s.classList.add("due");
      return s;
    },
    // Sidebar or tab count: nothing at zero, "99+" above 99, red only when one of the items is overdue.
    count: (k, overdue, label) => {
      if (!(k > 0)) return null;
      const b = document.createElement("b"); b.className = `nav-count kd-count${overdue ? " bad" : ""}`;
      b.textContent = k > 99 ? "99+" : String(k); if (label) b.setAttribute("aria-label", label); return b;
    }
  };
  window.kdWords = W;
})();
