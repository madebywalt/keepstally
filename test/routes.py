#!/usr/bin/env python3
# Lists every route the app answers, read from the router code itself (src/*.js). Used by test/cross-account.sh to fail
# when a route is added that the isolation test doesn't cover. Output: one "METHOD REGEX" per line.
import re, glob
out = set()
for f in sorted(glob.glob("src/*.js")):
    for line in open(f):
        for m in re.finditer(r'route === "(GET|POST|PUT|DELETE) (/[^"]*)"', line): out.add((m[1], "^" + re.escape(m[2]) + "$"))
        lit = re.search(r'(?:\bp|url\.pathname) === "(/[^"]+)" && (?:m|request\.method) === "(GET|POST|PUT|DELETE)"', line)
        if lit: out.add((lit[2], "^" + re.escape(lit[1]) + "$"))
        lit2 = re.search(r'request\.method === "(GET|POST|PUT|DELETE)" && url\.pathname === "(/[^"]+)"', line)
        if lit2: out.add((lit2[1], "^" + re.escape(lit2[2]) + "$"))
        rx = re.search(r'\.match\(/(\^\\/[^ ]*?\$)/\)\)\s*&&\s*\(?(.*?)\)\s*\{', line)
        if rx:
            body = rx[1].replace("\\/", "/")
            for meth in re.findall(r'=== "(GET|POST|PUT|DELETE)"', rx[2]): out.add((meth, body))
for meth, rxs in sorted(out): print(meth, rxs)
