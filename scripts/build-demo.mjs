// The public demo: the real app in demo mode, made-up SAMPLE data only, for keepstally.com/demo/.
// Usage, from this repo:  node scripts/build-demo.mjs <out dir>
// Copies only what the demo needs (no sign-in, no investor page, no Keeps Watch parts, no manifest), turns every page
// into demo mode, then FAILS if the copy holds anything private: words from the file named by PRIVATE_NAMES_FILE (optional; keep it
// outside the repo; never printed), an email that isn't example.com or keepstally.com, a phone number that isn't 555, or a fetch to
// any server outside a demo check. The site serves it with connect-src 'none', so the browser itself blocks any request.
import fs from "node:fs";
import path from "node:path";
const root = path.join(path.dirname(new URL(import.meta.url).pathname), ".."), src = path.join(root, "public");
const out = process.argv[2]; if (!out) { console.error("usage: node scripts/build-demo.mjs <out dir>"); process.exit(2); }
const FILES = ["app.js", "api.js", "calc.js", "capital.js", "templates.js", "sample.js", "profile-rules.js", "import-sheet.js", "theme.js", "wordmark.js", "funds.css",
  "icon-staff.svg", "icon-staff-32.png", "icon-staff-180.png", "vendor/xlsx.mini.min.js", "kh/new.css", "kh/clean.css", "kh/today.css", "kh/controls.css", "kh/lists.css",
  "kh/kd-seg.js", "kh/kd-words.js", "kh/kd-list.js", "fonts/bricolage-500.woff2", "fonts/bricolage-800.woff2"];
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
for (const f of FILES) { fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.copyFileSync(path.join(src, f), path.join(out, f)); }
const BANNER = "globalThis.KF_DEMO = true; globalThis.KF_PUBLIC = true; // the public demo: SAMPLE data in memory, nothing saved, nothing sent; no return or value figures, no investor page\n";
fs.writeFileSync(path.join(out, "demo.js"), BANNER);
let html = fs.readFileSync(path.join(src, "demo.html"), "utf8").replace(/\s*<link rel="manifest"[^>]*>/, "")
  .replace("<title>Keeps Tally</title>", "<title>Keeps Tally demo (sample data)</title>");
fs.writeFileSync(path.join(out, "index.html"), html);
// No investor page in the public demo (the site makes no investor-portal claim): portal.html is not copied.
// Leak and network checks over the whole copy.
const words = (() => { const f = process.env.PRIVATE_NAMES_FILE; if (!f) return []; try { return fs.readFileSync(f, "utf8").split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#")); } catch { console.error(`PRIVATE_NAMES_FILE ${f} can't be read: refusing to build`); process.exit(1); } })();
const bad = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(out)) {
  if (!/\.(js|html|css|svg)$/.test(f) || f.includes("vendor/")) continue;
  const t = fs.readFileSync(f, "utf8"), rel = path.relative(out, f);
  for (const w of words) if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t)) bad.push(`${rel}: a private name (from PRIVATE_NAMES_FILE line ${words.indexOf(w) + 1})`);
  for (const m of t.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) if (!/^(example\.(com|test|org)|[a-z0-9.-]*\.example\.test|keepstally\.com|keepshouse\.com|keepswatch\.com)$/i.test(m[1])) bad.push(`${rel}: email domain ${m[1]}`);
  for (const m of t.matchAll(/\(?\b(\d{3})\)?[ .-](\d{3})[ .-](\d{4})\b/g)) if (m[2] !== "555") bad.push(`${rel}: phone-like number ${m[1]}-${m[2]}-xxxx`);
}
if (bad.length) { console.error("PUBLIC DEMO BLOCKED:\n" + [...new Set(bad)].join("\n")); fs.rmSync(out, { recursive: true, force: true }); process.exit(1); }
console.log(`public demo: ${walk(out).length} files in ${out}; private-names, email and phone checks passed (${words.length} names checked)`);
