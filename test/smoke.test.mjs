// Every browser script must parse as an ES module (catches early errors like a duplicate const, which broke the app once).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const dir = mkdtempSync(join(tmpdir(), "kt-smoke-"));
for (const f of ["app.js", "portal.js", "api.js", "capital.js", "calc.js", "sample.js", "import-sheet.js", "theme.js", "demo.js", "wordmark.js", "signin.js"]) {
  test(`public/${f} parses`, () => {
    const p = join(dir, f.replace(/\.js$/, ".mjs"));
    writeFileSync(p, readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8"));
    assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", p], { stdio: "pipe" }));
  });
}
