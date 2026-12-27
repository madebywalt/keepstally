#!/usr/bin/env bash
# The family data rule in code: deleteClosedAccount removes every row of a closed company from
# every table that has an account_id column (found in sqlite_master), its DOCS files, its sessions and its only-here
# people; account 1 and open accounts are refused; only counts are kept. FAILS when a new table is not covered.
# Local D1 and KV only, SAMPLE rows only.
set -u
W="${W:-npx wrangler}"; B=http://127.0.0.1:8792
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
q() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'];print(r[0]['v'] if r else '')"; }
rows() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;print(json.dumps(json.load(sys.stdin)[0]['results']))"; }
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
# Coverage: every table must have account_id or be named in NO_ACCOUNT_ID (src/deletion.js).
allowed=$(node -e 'import("./src/deletion.js").then(m=>console.log(Object.keys(m.NO_ACCOUNT_ID).join(" ")))')
tabs=$(rows "SELECT m.name AS t, (SELECT COUNT(*) FROM pragma_table_info(m.name) WHERE name='account_id') AS a FROM sqlite_master m WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'")
miss=$(python3 -c "import json,sys;t=json.loads(sys.argv[1]);al=set(sys.argv[2].split());print(' '.join(r['t'] for r in t if not r['a'] and r['t'] not in al))" "$tabs" "$allowed")
[ -z "$miss" ] && ok "every table has account_id or is listed in NO_ACCOUNT_ID" || bad "tables not covered by the delete: $miss"
withid=$(python3 -c "import json,sys;print(' '.join(r['t'] for r in json.loads(sys.argv[1]) if r['a'] and r['t']!='deletions'))" "$tabs")
# A closed SAMPLE company with a row in EVERY account_id table (made by copying account 1's rows where a table has them).
$W d1 execute keepstally --local --command "INSERT INTO accounts (id, name, portal_allowed, created_at, plan_status, closed_at) VALUES (7,'Gone Co (SAMPLE)',0,'x','closed','2026-01-01T00:00:00Z'); INSERT INTO users (id,email,name,created_at) VALUES ('user-gone-0001','gone@example.test','SAMPLE','x'),('user-both-0001','both@example.test','SAMPLE','x'); INSERT INTO members (account_id,user_id,role,added_at) VALUES (7,'user-gone-0001','owner','x'),(7,'user-both-0001','viewer','x'),(1,'user-both-0001','viewer','x'); INSERT INTO user_codes (id,user_id,code_hash,created_at,expires_at) VALUES ('code-gone-01','user-gone-0001','h','x','x');" >/dev/null 2>&1
info=$(rows "SELECT m.name AS t, p.name AS c, p.pk AS pk, p.type AS ty FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type='table' AND m.name IN ($(echo $withid | sed "s/\([a-z_]*\)/'\1'/g; s/ /,/g"))")
fks=$(rows "SELECT m.name AS t, f.\"from\" AS c, f.\"table\" AS p FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type='table' AND m.name IN ($(echo $withid | sed "s/\([a-z_]*\)/'\1'/g; s/ /,/g"))")
uq=$(rows "SELECT m.name AS t, ii.name AS c FROM sqlite_master m JOIN pragma_index_list(m.name) il JOIN pragma_index_info(il.name) ii WHERE m.type='table' AND il.\"unique\" = 1 AND m.name IN ($(echo $withid | sed "s/\([a-z_]*\)/'\1'/g; s/ /,/g"))")
python3 - "$info" "$fks" "$uq" > /tmp/kt-del-seed.sql <<'PY'
import json,sys
cols={}; fk={}; par={}
for r in json.loads(sys.argv[3]):
    if r['c'] and r['c']!='account_id': fk.setdefault(r['t'],set()).add(r['c'])
for r in json.loads(sys.argv[1]): cols.setdefault(r['t'],[]).append(r)
for r in json.loads(sys.argv[2]):
    fk.setdefault(r['t'],set()).add(r['c']); par.setdefault(r['t'],set()).add(r['p'])
order=[]; seen=set()
def visit(t):
    if t in seen: return
    seen.add(t)
    for p in par.get(t,()):
        if p in cols and p!=t: visit(p)
    order.append(t)
for t in cols: visit(t)
for t in order:
    if t in ('members','deletions'): continue
    cs=cols[t]; names=[c['c'] for c in cs if c['c']!='account_id']; sel=[]
    for c in cs:
        n=c['c']
        if n=='account_id': continue
        if c['pk']>0 or n in fk.get(t,()): sel.append(f"CASE WHEN {n} IS NULL THEN NULL WHEN typeof({n})='integer' THEN {n}+100000 ELSE {n}||'-gone' END")
        else: sel.append(n)
    print(f"INSERT INTO {t} (account_id{''.join(','+n for n in names)}) SELECT 7{''.join(','+x for x in sel)} FROM {t} WHERE account_id=1 LIMIT 1;")
PY
$W d1 execute keepstally --local --file /tmp/kt-del-seed.sql > /tmp/kt-del-seed.log 2>&1 || { echo "seed:"; tail -3 /tmp/kt-del-seed.log; }
$W kv key put --binding DOCS --local "logo/7" "SAMPLE-LOGO" >/dev/null 2>&1; $W kv key put --binding DOCS --local "logo/1" "SAMPLE-LOGO" >/dev/null 2>&1
$W kv key put --binding DOCS --local "doc/7/doc-gone-01" "SAMPLE" >/dev/null 2>&1; $W kv key put --binding DOCS --local "doc/1/doc-keep-01" "SAMPLE" >/dev/null 2>&1
cnt() { for t in $withid; do echo "SELECT '$t' AS t, COUNT(*) AS n FROM $t WHERE account_id=$1;"; done > /tmp/kt-del-cnt.sql; $W d1 execute keepstally --local --json --file /tmp/kt-del-cnt.sql 2>/dev/null | python3 -c "import json,sys;print(' '.join(f\"{r['results'][0]['t']}={r['results'][0]['n']}\" for r in json.load(sys.stdin)))"; }
sum7() { cnt 7 | tr ' ' '\n' | awk -F= '{s+=$2} END {print s+0}'; }
sig1() { cnt 1; }
b7=$(sum7 7); a1=$(sig1)
[ "$b7" -gt 10 ] && ok "closed SAMPLE company has $b7 rows across the account tables" || bad "seed too small ($b7)"
$W dev --local --ip 127.0.0.1 --port 8792 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:1 > /tmp/kt-del.log 2>&1 & P=$!
for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $B/api/session && break; sleep 1; done
dc() { curl -s --noproxy '*' -o /tmp/kt-del.json -w "%{http_code}" -X POST $B/dev/delete-closed/$1; }
[ "$(dc 1)" = 400 ] && ok "account 1 is refused" || bad "account 1 not refused"
$W d1 execute keepstally --local --command "INSERT INTO accounts (id, name, portal_allowed, created_at, plan_status) VALUES (8,'Open Co (SAMPLE)',0,'x','active')" >/dev/null 2>&1
[ "$(dc 8)" = 400 ] && ok "an open account is refused" || bad "open account not refused"
$W d1 execute keepstally --local --command "INSERT INTO accounts (id, name, portal_allowed, created_at, plan_status, closed_at, signup_ref) VALUES (9,'Billed Co (SAMPLE)',0,'x','closed','2026-01-01T00:00:00Z','cs_test_SAMPLE_del')" >/dev/null 2>&1
[ "$(dc 9)" = 400 ] && grep -q "stop billing" /tmp/kt-del.json && ok "a closed company the sign-up service wasn't told about is not deleted (billing first)" || bad "billing-pending company deleted: $(cat /tmp/kt-del.json)"
[ "$(dc 7)" = 200 ] && ok "closed company deleted" || { bad "delete failed: $(cat /tmp/kt-del.json)"; }
kill $P 2>/dev/null; wait $P 2>/dev/null
[ "$(sum7 7)" = 0 ] && ok "0 rows left in every table with account_id" || bad "rows left: $(sum7 7)"
[ "$(q "SELECT COUNT(*) AS v FROM accounts WHERE id=7")" = 0 ] && ok "account row gone" || bad "account row left"
[ "$(q "SELECT COUNT(*) AS v FROM users WHERE id='user-gone-0001'")$(q "SELECT COUNT(*) AS v FROM user_codes WHERE user_id='user-gone-0001'")" = 00 ] && ok "only-here person and their codes gone" || bad "person left"
[ "$(q "SELECT COUNT(*) AS v FROM users WHERE id='user-both-0001'")" = 1 ] && ok "a person also in account 1 keeps their user row" || bad "shared person deleted"
$W kv key list --binding DOCS --local --prefix "doc/7/" 2>/dev/null | grep -q doc-gone && bad "DOCS file left" || ok "DOCS files under doc/7/ gone"
$W kv key list --binding DOCS --local --prefix "logo/7" 2>/dev/null | grep -q '"logo/7"' && bad "company logo left" || ok "the company logo (logo/7) gone"
$W kv key list --binding DOCS --local --prefix "logo/1" 2>/dev/null | grep -q '"logo/1"' && ok "account 1's logo kept" || bad "account 1's logo deleted"
$W kv key list --binding DOCS --local --prefix "doc/1/" 2>/dev/null | grep -q doc-keep && ok "account 1's DOCS file kept" || bad "account 1 file deleted"
[ "$(sig1)" = "$a1" ] && ok "account 1 unchanged in every table" || bad "account 1 changed"
rec=$(q "SELECT before_json||'|'||after_json AS v FROM deletions WHERE account_id=7")
python3 -c "import json,sys;b,a=sys.argv[1].split('|');b=json.loads(b);a=json.loads(a);assert sum(b.values())>10 and sum(a.values())==0;assert all(isinstance(v,int) for v in b.values())" "$rec" && ok "deletions keeps counts only (before > 0, after 0)" || bad "deletions record: $rec"
rm -rf .wrangler/state
exit $fail
