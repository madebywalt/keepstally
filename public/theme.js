// Apply the saved appearance (Auto / Light / Dark) before first paint, as in Keeps House. External so the CSP needs no inline script.
(function () {
  var a = "light";
  try { a = localStorage.getItem("keepsfunds.appearance") || "light"; } catch (e) {} // light is the default
  if (a === "light" || a === "dark") document.documentElement.setAttribute("data-theme", a);
})();
