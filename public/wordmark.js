// Drop "tally" from the wordmark only when it doesn't fit beside the other items in its bar.
// Measured, not a breakpoint: show the full wordmark, and hide the word if the bar then overflows.
(() => {
  let queued = false;
  const fit = () => {
    queued = false;
    document.querySelectorAll(".kf-phonebar, .kf-ptop, .side-brand").forEach((bar) => {
      bar.classList.remove("kt-drop");
      if (bar.scrollWidth > bar.clientWidth + 1) bar.classList.add("kt-drop");
    });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
  addEventListener("resize", queue);
  document.fonts?.ready.then(queue);
  new MutationObserver(queue).observe(document.documentElement, { childList: true, subtree: true });
  queue();
})();
