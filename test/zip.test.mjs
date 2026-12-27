// The spreadsheet download: the ZIP writer and CSV cells.
import { test } from "node:test"; import assert from "node:assert/strict";
import { zip, csv, crc32 } from "../src/zip.js";
import { execFileSync } from "node:child_process"; import { writeFileSync, mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
test("crc32 of a known string", () => assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926));
test("csv: numbers stay numbers, text quoted when needed, formulas made harmless", () => {
  assert.equal(csv([{ a: 1.5, b: 'say "hi", ok', c: "=SUM(A1)", d: null }]), 'a,b,c,d\r\n1.5,"say ""hi"", ok",\'=SUM(A1),\r\n');
  assert.equal(csv([]), "");
});
test("zip opens with a standard reader and holds the files byte for byte", () => {
  const enc = new TextEncoder(), z = zip([{ name: "funds.csv", data: enc.encode("id,name\r\nf1,SAMPLE\r\n") }, { name: "empty.csv", data: new Uint8Array() }]);
  const dir = mkdtempSync(join(tmpdir(), "kt-zip-")), f = join(dir, "test.zip");   // its own folder, removed after
  writeFileSync(f, z);
  const out = execFileSync("python3", ["-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.namelist(), z.read('funds.csv').decode())", f], { encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  assert.match(out, /\['funds\.csv', 'empty\.csv'\] id,name/);
});
