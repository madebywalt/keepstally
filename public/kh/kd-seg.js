/* Generated from keeps-design 08316d9. Edit it in keeps-design, not here. */
// Keeps Design: gliding pill for .kd-seg grouped controls.
// Call kdGlide() after every render (and it runs on load and resize). The pill slides from the
// old choice to the new one; reduced motion jumps. On phones the current item scrolls into view.
(function () {
  const SEL = '[aria-current="page"], [aria-pressed="true"], [aria-selected="true"], [aria-checked="true"]';
  const last = new Map();
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function kdGlide(root) {
    (root || document).querySelectorAll(".kd-seg").forEach((c, n) => {
      const cur = c.querySelector(":scope > " + SEL.split(", ").join(", :scope > "));
      const items = [...c.children].filter((x) => x.matches("a, button"));
      items.forEach((x) => { if (!x.dataset.kdLabel) x.dataset.kdLabel = x.textContent.trim(); if (x.tagName === "BUTTON") x.tabIndex = x === cur ? 0 : -1; });
      if (!c._kdKeys) { c._kdKeys = true; c.addEventListener("keydown", keys); }
      let g = c.querySelector(":scope > .kd-glide");
      if (!cur) { if (g) g.remove(); c.classList.remove("kd-glided"); return; }
      if (!g) { g = document.createElement("span"); g.className = "kd-glide"; g.setAttribute("aria-hidden", "true"); c.prepend(g); }
      c.classList.add("kd-glided");
      const key = c.id || (c.getAttribute("aria-label") || "seg") + ":" + n;
      const to = { l: cur.offsetLeft, t: cur.offsetTop, w: cur.offsetWidth, h: cur.offsetHeight };
      const from = last.get(key);
      const place = (r) => { g.style.transform = `translate(${r.l}px, ${r.t}px)`; g.style.width = r.w + "px"; g.style.height = r.h + "px"; };
      if (from && !reduced() && (from.l !== to.l || from.w !== to.w)) { g.style.transition = "none"; place(from); g.getBoundingClientRect(); g.style.transition = ""; place(to); }
      else { g.style.transition = "none"; place(to); requestAnimationFrame(() => (g.style.transition = "")); }
      last.set(key, to);
      if (c.scrollWidth > c.clientWidth + 2) {
        if (cur.offsetLeft < c.scrollLeft || cur.offsetLeft + cur.offsetWidth > c.scrollLeft + c.clientWidth) c.scrollLeft = Math.max(0, cur.offsetLeft - (c.clientWidth - cur.offsetWidth) / 2);
        const edge = () => { c.classList.toggle("kd-cut-r", c.scrollLeft + c.clientWidth < c.scrollWidth - 2); c.classList.toggle("kd-cut-l", c.scrollLeft > 2); };
        edge(); if (!c._kdEdge) { c._kdEdge = true; c.addEventListener("scroll", edge, { passive: true }); }
      } else c.classList.remove("kd-cut-r", "kd-cut-l");
    });
  }
  // Left/Right (and Home/End) move the choice, as in a tab list.
  function keys(e) {
    const c = e.currentTarget, items = [...c.children].filter((x) => x.matches("a, button") && !x.disabled);
    const i = items.indexOf(document.activeElement); if (i < 0) return;
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    const next = items[(j + items.length) % items.length];
    next.focus(); next.click();
  }
  window.kdGlide = kdGlide;
  addEventListener("resize", () => { last.clear(); kdGlide(); });
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => kdGlide()); else kdGlide();
})();
