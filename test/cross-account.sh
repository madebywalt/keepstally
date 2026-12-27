#!/usr/bin/env bash
# ISOLATION TEST. Local D1 and KV only, made-up SAMPLE rows only.
# Two made-up companies, account 1 and account 2, each with a fund, building, investor, position, capital entry, loan,
# document (+ DOCS file), email, capital request, note, Owner, invite and a signed-in portal investor.
# It proves each company can neither read nor change the other:
#   1. every route in test/cross-account-routes.txt, with the other company's ids, as Owner AND as Viewer, both ways,
#      answers 403 or 404, and no answer holds any of the other company's names, emails or file contents;
#   2. the route list is complete: every route the router has (test/routes.py reads src/*.js) is either tried in
#      cross-account-routes.txt or explained in cross-account-free.txt, else the test FAILS;
#   3. /api/data, /api/session and the data download hold none of the other company's markers;
#   4. an account_id planted in a request body is ignored; an upload into the other company's fund is refused;
#   5. the portal: each company's investor gets 404 for the other company's document, and their own page holds none of
#      the other company's markers; DOCS files are only read through those checked routes;
#   6. afterwards every row of both companies is byte-for-byte unchanged (a hash of every account_id table).
# keeps-links and keeps-sign: today they serve account 1 only and hold no account column; Tally reaches them only by a
# 43-character random token path (/d/<token>, /s/<token>) on my.; see docs/delete-closed-company.txt for the rule before
# they serve other companies. Exit 1 on any failure.
set -u
ADDR=
W="${W:-npx wrangler}"; PORT=8788; ST=http://127.0.0.1:$PORT; PO=http://localhost:$PORT
fail=0; n=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed-classes.sql >/dev/null 2>&1
$W kv key put --binding DOCS --local "doc/1/doc-one-00001" "ONE-FILE-SAMPLE" >/dev/null 2>&1
$W kv key put --binding DOCS --local "doc/2/doc-two-00002" "TWO-FILE-SAMPLE" >/dev/null 2>&1
$W kv key put --binding DOCS --local "logo/1" "ONE-LOGO-SAMPLE" >/dev/null 2>&1; $W kv key put --binding DOCS --local "logo/2" "TWO-LOGO-SAMPLE" >/dev/null 2>&1
TA=$(printf 'a%.0s' $(seq 64)); TB=$(printf 'b%.0s' $(seq 64))
ids() { if [ "$1" = 1 ]; then echo "fund=fund-one bldg=bldg-one loan=loan-one-0001 inv=inv-one-0001 pos=pos-one-0001 txn=txn-one-0001 doc=doc-one-00001 mail=mail-one-0001 call=call-one-0001 log=log-one-00001 user=user-one-0001 invite=invite-one-01";
  else echo "fund=fund-two bldg=bldg-two loan=loan-two-0002 inv=inv-two-0002 pos=pos-two-0002 txn=txn-two-0002 doc=doc-two-00002 mail=mail-two-0002 call=call-two-0002 log=log-two-00002 user=user-two-0002 invite=invite-two-02"; fi; }
marks() { if [ "$1" = 1 ]; then echo 'Fund One SAMPLE|B1 SAMPLE|Inv One SAMPLE|one@example\.com|owner-one@example\.com|Call back SAMPLE|ONE-FILE-SAMPLE|One Class SAMPLE|One Co Street SAMPLE|one-co@example\.com|ONE-LOGO-SAMPLE'; else echo 'Fund Two SAMPLE|B2 SAMPLE|Inv Two SAMPLE|two@example\.com|owner-two@example\.com|Call back TWO SAMPLE|TWO-FILE-SAMPLE|Two Class SAMPLE|Two Co Street SAMPLE|two-co@example\.com|TWO-LOGO-SAMPLE'; fi; }
TABLES=$($W d1 execute keepstally --local --json --command "SELECT m.name AS t, (SELECT COUNT(*) FROM pragma_table_info(m.name) WHERE name='account_id') AS a FROM sqlite_master m WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'" 2>/dev/null | python3 -c "import json,sys;print(' '.join(r['t'] for r in json.load(sys.stdin)[0]['results'] if r['a']))")
[ -n "$TABLES" ] || { echo "FAIL could not list the account tables"; exit 1; }
snap() { for t in $TABLES; do echo "SELECT '$t' AS t, * FROM $t WHERE account_id=$1 ORDER BY 2,3;"; done > /tmp/kt-x-snap.sql; $W d1 execute keepstally --local --json --file /tmp/kt-x-snap.sql 2>/dev/null | python3 -c "import json,sys,hashlib;print(hashlib.sha256(json.dumps([r['results'] for r in json.load(sys.stdin)],sort_keys=True).encode()).hexdigest())"; }
S1=$(snap 1); S2=$(snap 2)

# 2. Coverage: every router route is tried or explained.
python3 - <<'PY' && ok "every route in the router is tried or explained ($(python3 test/routes.py | wc -l | tr -d ' ') routes)" || bad "routes not covered (above)"
import re, subprocess, sys
routes = [l.split(" ", 1) for l in subprocess.run(["python3", "test/routes.py"], capture_output=True, text=True).stdout.splitlines()]
tried = []
for l in open("test/cross-account-routes.txt"):
    l = l.strip()
    if not l or l.startswith("#"): continue
    if l.startswith("@2 "): l = l[3:]
    meth, path = l.split(" ")[0], l.split(" ")[1]
    path = re.sub(r"\{[a-z]+\}", "abcdefgh-x", path)
    tried.append((meth, path))
free = set()
for l in open("test/cross-account-free.txt"):
    if l.strip() and not l.startswith("#"): free.add(tuple(l.split(" | ")[0].strip().split(" ", 1)))
miss = [f"{m} {r}" for m, r in routes if (m, r) not in free and not any(tm == m and re.match(r, tp) for tm, tp in tried)]
for x in miss: print("     not covered:", x)
sys.exit(1 if miss else 0)
PY

start() { $W dev --local --ip 127.0.0.1 --port $PORT --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:$1 --var DEV_ROLE:$2 ${ADDR:+--var COMPANY_DOMAIN:keepstally.com} ${3:+--var PORTAL_HOST:localhost} > /tmp/kt-wdev.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $ST/api/session && break; sleep 1; done; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
leak() { grep -qE "$(marks $1)" "$2"; }
for att in 2 1; do vic=$((3-att)); eval "$(ids $vic | sed 's/ /; /g')"
  for role in owner viewer; do start $att $role; badn=0; cnt=0
    while IFS= read -r line; do
      case "$line" in ""|\#*) continue;; esac
      only=""; case "$line" in "@2 "*) only=2; line=${line#@2 };; esac
      [ -n "$only" ] && [ "$att" != "$only" ] && continue
      line=$(echo "$line" | sed "s/{fund}/$fund/g; s/{bldg}/$bldg/g; s/{loan}/$loan/g; s/{inv}/$inv/g; s/{pos}/$pos/g; s/{txn}/$txn/g; s/{doc}/$doc/g; s/{mail}/$mail/g; s/{call}/$call/g; s/{log}/$log/g; s/{user}/$user/g; s/{invite}/$invite/g")
      M=${line%% *}; rest=${line#* }; R=${rest%% *}; D=""; [ "$rest" != "$R" ] && D=${rest#* }
      code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -X "$M" -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" ${D:+-d "$D"} "$ST$R"); cnt=$((cnt+1)); n=$((n+1))
      case "$code" in 403|404) ;; *) bad "account $att $role: $code $M $R $(head -c 100 /tmp/kt-r.txt)"; badn=$((badn+1));; esac
      leak $vic /tmp/kt-r.txt && { bad "account $att $role: $M $R leaked account $vic data"; badn=$((badn+1)); }
    done < test/cross-account-routes.txt
    [ "$badn" = 0 ] && ok "account $att as $role: all $cnt attempts on account $vic answer 403 or 404, nothing leaked"
    for r in /api/data /api/session /api/export '/api/export?format=csv' /api/settings/logo; do curl -s --noproxy '*' -o /tmp/kt-r.txt "$ST$r"; leak $vic /tmp/kt-r.txt && bad "account $att $role: $r holds account $vic data"; done
    grep -qE "$(marks $att)" <(curl -s --noproxy '*' $ST/api/data) || [ "$role" = viewer ] || bad "account $att sees none of its own rows (test broken)"
    own=$([ "$att" = 1 ] && echo "One Class SAMPLE" || echo "Two Class SAMPLE"); grep -q "$own" <(curl -s --noproxy '*' $ST/api/data) || bad "control: account $att's own class rows are missing from /api/data"
    if [ "$role" = owner ]; then
      curl -s --noproxy '*' -o /dev/null -X POST -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" -d "{\"name\":\"Planted $att SAMPLE\",\"account_id\":$vic}" $ST/api/investors
      code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -X POST -H "origin: http://127.0.0.1:$PORT" -F "fund_id=$fund" -F "title=x" -F "file=@test/cross-account-seed.sql;type=application/pdf" $ST/api/documents)
      case "$code" in 403|404) ok "account $att can't upload into account $vic's fund ($code)";; *) bad "upload into the other fund: $code $(head -c 100 /tmp/kt-r.txt)";; esac
      printf '%%PDF-1.4\n%% made-up (SAMPLE)\n' > /tmp/kt-k1-x.pdf
      code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -X POST -H "origin: http://127.0.0.1:$PORT" -F "fund_id=$fund" -F "investor_id=$inv" -F "tax_year=2025" -F "confirmed=1" -F "file=@/tmp/kt-k1-x.pdf;type=application/pdf" $ST/api/k1)
      case "$code" in 403|404) ! leak $vic /tmp/kt-r.txt && ok "account $att can't file a K-1 to account $vic's fund and investor ($code)";; *) bad "K-1 into the other company: $code $(head -c 100 /tmp/kt-r.txt)";; esac
      ownf=$([ "$att" = 1 ] && echo fund-one || echo fund-two)
      code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -X POST -H "origin: http://127.0.0.1:$PORT" -F "fund_id=$ownf" -F "investor_id=$inv" -F "tax_year=2025" -F "confirmed=1" -F "file=@/tmp/kt-k1-x.pdf;type=application/pdf" $ST/api/k1)
      case "$code" in 403|404) ok "account $att can't file a K-1 in its own fund to account $vic's investor ($code)";; *) bad "K-1 own fund other investor: $code";; esac
      rm -f /tmp/kt-k1-x.pdf
    fi
    stop
  done
done
w=$($W d1 execute keepstally --local --json --command "SELECT group_concat(account_id||':'||name, ',') AS v FROM investors WHERE name LIKE 'Planted %'" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['v'])")
[ "$w" = "2:Planted 2 SAMPLE,1:Planted 1 SAMPLE" ] || [ "$w" = "1:Planted 1 SAMPLE,2:Planted 2 SAMPLE" ] && ok "an account_id in the body is ignored: each new row stayed in its own account" || bad "planted account_id: $w"
$W d1 execute keepstally --local --command "DELETE FROM investors WHERE name LIKE 'Planted %'; DELETE FROM user_log; DELETE FROM sync_log" >/dev/null 2>&1
# 6. nothing of either company changed
[ "$(snap 1)" = "$S1" ] && ok "account 1's rows unchanged (every account_id table)" || bad "account 1's rows changed"
[ "$(snap 2)" = "$S2" ] && ok "account 2's rows unchanged (every account_id table)" || bad "account 2's rows changed"
# First-run guide: account 1 never has it; another company's Owner can skip and hide steps only in its own account.
start 1 owner
FR() { curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -X PUT -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" -d '{"skip":[1],"hidden":true}' $ST/api/settings/first-run; }
[ "$(FR)" = 404 ] && curl -s --noproxy '*' $ST/api/data | grep -q '"first_run_on":false' && ok "account 1: no first-run guide (setting refused, first_run_on false)" || bad "account 1 first-run"
stop; start 2 owner
[ "$(FR)" = 200 ] && curl -s --noproxy '*' $ST/api/data | grep -q '"first_run_on":true' && [ "$($W d1 execute keepstally --local --json --command "SELECT COUNT(*) AS v FROM settings WHERE key='first_run' AND account_id=1" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['v'])")" = 0 ] && ok "account 2: its Owner hides the guide in its own account only" || bad "account 2 first-run"
# Review fixes: another company's building and loan ids can't be probed; no bank numbers in its emails.
PO() { curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -X POST -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" -d "$2" $ST$1; }
[ "$(PO /api/buildings '{"id":"bldg-one","fund_id":"fund-two","name":"Probe SAMPLE","status":"research"}')" = 200 ] && ! grep -q '"id":"bldg-one"' /tmp/kt-r.txt && ok "account 2: a building id account 1 uses gets a server-made id, not a 409" || bad "building id probe: $(cat /tmp/kt-r.txt)"
[ "$(PO /api/loans '{"id":"loan-one-0001","fund_id":"fund-two"}')" = 200 ] && ! grep -q '"id":"loan-one-0001"' /tmp/kt-r.txt && ok "account 2: a loan id account 1 uses gets a server-made id" || bad "loan id probe: $(cat /tmp/kt-r.txt)"
[ "$(PO /api/emails '{"fund_id":"fund-two","investor_ids":["inv-two-0002"],"subject":"SAMPLE","body":"Wire to routing 021000021"}')" = 400 ] && ok "account 2: an email with a bank number is refused" || bad "bank number email: $(cat /tmp/kt-r.txt)"
$W d1 execute keepstally --local --command "DELETE FROM buildings WHERE account_id=2 AND name='Probe SAMPLE'; DELETE FROM loans WHERE account_id=2 AND id LIKE 'loan-%' AND id NOT IN ('loan-two-0002')" >/dev/null 2>&1
stop; start 2 viewer
[ "$(FR)" = 403 ] && ok "a Viewer can't change the guide" || bad "viewer first-run"
stop
$W d1 execute keepstally --local --command "DELETE FROM settings WHERE key='first_run'" >/dev/null 2>&1
# 7. Suspended company: account 2 paused from Keeps Watch, account 1 untouched (and account 1 can never be paused).
$W d1 execute keepstally --local --command "UPDATE accounts SET kw_state='suspended', kw_state_note='Paused SAMPLE note' WHERE id=2; UPDATE accounts SET kw_state='suspended' WHERE id=1" >/dev/null 2>&1
start 2 owner
code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" $ST/api/data); [ "$code" = 403 ] && grep -q '"suspended":true' /tmp/kt-r.txt && grep -q "Paused SAMPLE note" /tmp/kt-r.txt && ! leak 2 /tmp/kt-r.txt && ok "suspended: account 2's Owner gets the paused answer with the note, no data" || bad "suspended owner /api/data: $code $(head -c 120 /tmp/kt-r.txt)"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X POST -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" -d '{"name":"x"}' $ST/api/investors)" = 403 ] && ok "suspended: changes refused" || bad "suspended write allowed"
code=$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $ST/api/export); [ "$code" != 403 ] && ok "suspended: the Owner's data download passes the pause ($code)" || bad "suspended export blocked"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $ST/api/session)" = 200 ] && ok "suspended: the app can still load the paused page" || bad "suspended session"
stop; start 2 viewer
code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" $ST/api/data); [ "$code" = 403 ] && grep -q "Ask the owner of your company" /tmp/kt-r.txt && ! grep -q "Paused SAMPLE note" /tmp/kt-r.txt && ok "suspended: other staff are told to ask the owner, and see no note" || bad "suspended viewer: $code $(head -c 120 /tmp/kt-r.txt)"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $ST/api/export)" = 403 ] && ok "suspended: a Viewer gets no download" || bad "suspended viewer export"
stop; start 1 owner
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $ST/api/data)" = 200 ] && ok "account 1 is never paused, even with a suspended state saved" || bad "account 1 paused"
stop
$W d1 execute keepstally --local --command "UPDATE accounts SET kw_state='active', kw_state_note=NULL WHERE id=2; UPDATE accounts SET kw_state=NULL WHERE id=1" >/dev/null 2>&1
start 2 owner
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $ST/api/data)" = 200 ] && ok "active again: account 2 opens, nothing deleted" || bad "account 2 still paused"
stop
# 8. Company addresses: a person of one company who opens the other company's address gets nothing.
# From here account 2 has its own address (two-co); account 1 never gets one.
$W d1 execute keepstally --local --command "UPDATE accounts SET slug = 'two-co' WHERE id = 2" >/dev/null 2>&1
ADDR=1   # addresses on (COMPANY_DOMAIN) from here; before, every company still opens on the local host
H() { curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -H "x-kt-host: $1" ${3:+-H "cookie: kf_portal=$3"} "$ST$2"; }
start 1 owner
code=$(H two-co.keepstally.com /api/data); case "$code" in 401|404) ! leak 2 /tmp/kt-r.txt && ok "account 1's Owner on account 2's address gets $code, nothing leaked" || bad "address leak";; *) bad "account 1 on account 2's address: $code";; esac
code=$(H two-co.keepstally.com /api/export); case "$code" in 401|404) ok "account 1 can't download from account 2's address ($code)";; *) bad "export on other address: $code";; esac
[ "$(H nobody-here.keepstally.com /api/data)" = 404 ] && ok "an address no company has answers 404" || bad "unknown address"
[ "$(H app.keepstally.com /api/data)" = 200 ] && ok "app.keepstally.com still opens account 1" || bad "app. broken"
code=$(H my-two-co.keepstally.com /portal/api/me $TA); case "$code" in 401|404) ok "account 1's investor on my-two-co gets $code" || true;; *) bad "investor of 1 on my-two-co: $code";; esac
code=$(H my-two-co.keepstally.com /portal/api/doc/doc-two-00002 $TA); [ "$code" = 404 ] || [ "$code" = 401 ] && ! leak 2 /tmp/kt-r.txt && ok "account 1's investor can't read account 2's file on my-two-co" || bad "doc on my-two-co: $code"
code=$(H my.keepstally.com /portal/api/me $TB); case "$code" in 401|404) ok "account 2's investor on my.keepstally.com gets $code";; *) bad "investor of 2 on my.: $code";; esac
stop; start 2 owner
[ "$(H two-co.keepstally.com /api/data)" = 200 ] && grep -q "Fund Two SAMPLE" /tmp/kt-r.txt && ok "control: account 2 opens its own address" || bad "account 2 own address"
code=$(H app.keepstally.com /api/data); [ "$code" = 404 ] && ! leak 2 /tmp/kt-r.txt && ok "app. no longer shows account 2 (it has its own address): 404" || bad "account 2 on app. API: $code"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code} %{redirect_url}" -H "x-kt-host: app.keepstally.com" "$ST/")" = "302 https://two-co.keepstally.com/" ] && ok "the front door: account 2 on app. goes on to two-co.keepstally.com" || bad "front door: $(curl -s --noproxy '*' -o /dev/null -w "%{http_code} %{redirect_url}" -H "x-kt-host: app.keepstally.com" "$ST/")"
stop
$W d1 execute keepstally --local --command "UPDATE accounts SET kw_state=NULL WHERE id=2" >/dev/null 2>&1
start 1 owner
H my-two-co.keepstally.com /portal/api/doc/doc-two-00002 $TB >/dev/null; grep -q "TWO-FILE-SAMPLE" /tmp/kt-r.txt && ok "control: account 2's investor reads their own file on my-two-co" || bad "control my-two-co own doc: $(head -c 80 /tmp/kt-r.txt)"
stop
# 5. the portal (my.). The local server sees every request as host 'localhost', so the portal runs on its own here.
$W d1 execute keepstally --local --command "UPDATE accounts SET kw_state='suspended' WHERE id=2" >/dev/null 2>&1   # investors notice nothing
start 1 owner portal
for att in 1 2; do vic=$((3-att)); eval "$(ids $vic | sed 's/ /; /g')"
  # 5. the portal (my.), with this company's signed-in investor
    tok=$([ "$att" = 1 ] && echo $TA || echo $TB)
    own=$([ "$att" = 1 ] && echo doc-one-00001 || echo doc-two-00002)
    if [ "$att" = 2 ]; then   # my. is the operator's own investors only; account 2's investors use my-two-co (section 8)
      code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -H "cookie: kf_portal=$tok" "$PO/portal/api/me"); [ "$code" = 401 ] && ! leak 1 /tmp/kt-r.txt && ok "account 2's investor is refused on my. even with company addresses off" || bad "account 2 investor on my.: $code"
      code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -H "cookie: kf_portal=$tok" "$PO/portal/api/doc/$doc"); [ "$code" = 401 ] && ! leak 1 /tmp/kt-r.txt && ok "account 2's investor: no document of account 1 on my." || bad "portal doc across: $code"
      continue
    fi
    curl -s --noproxy '*' -o /tmp/kt-r.txt -H "cookie: kf_portal=$tok" "$PO/portal/api/doc/$own"; grep -qE "$(marks $att)" /tmp/kt-r.txt && ok "control: account $att's investor gets their own document" || bad "control: own portal document not served (test not reaching the portal)"
    code=$(curl -s --noproxy '*' -o /tmp/kt-r.txt -w "%{http_code}" -H "cookie: kf_portal=$tok" "$PO/portal/api/doc/$doc")
    [ "$code" = 404 ] && ! leak $vic /tmp/kt-r.txt && ok "account $att's investor: account $vic's document is 404 on the portal" || bad "portal doc across: $code"
    curl -s --noproxy '*' -o /tmp/kt-r.txt -H "cookie: kf_portal=$tok" "$PO/portal/api/me"; grep -q '"' /tmp/kt-r.txt && ! leak $vic /tmp/kt-r.txt && ok "account $att's investor page holds nothing of account $vic" || bad "portal me: $(head -c 100 /tmp/kt-r.txt)"
done
stop
echo "     $n attempts in all"
rm -rf .wrangler/state
exit $fail
