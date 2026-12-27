#!/usr/bin/env bash
# Gap 8 (each fund its own classes and steps), server side. Local D1 only, SAMPLE rows only. Exit 1 on any failure.
set -u
W="${W:-npx wrangler}"; B=http://127.0.0.1:8793
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
q() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'];print(r[0]['v'] if r else '')"; }
c() { curl -s --noproxy '*' -o /tmp/kt-g8.json -w "%{http_code}" -X "$1" -H "content-type: application/json" -H "origin: http://127.0.0.1:8793" ${3:+-d "$3"} "$B$2"; }
rm -rf .wrangler/state
# 1. The migration on existing data: apply everything before 0018, add SAMPLE funds and positions, then apply 0018.
mkdir -p /tmp/kt-g8-hold && mv migrations/0018_fund_classes.sql /tmp/kt-g8-hold/
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
kids() { q "SELECT (SELECT group_concat(id||'|'||position_id||'|'||amount, ';') FROM (SELECT * FROM capital_txns ORDER BY id))||'#'||(SELECT group_concat(call_id||'|'||position_id||'|'||amount, ';') FROM (SELECT * FROM capital_call_lines ORDER BY call_id, position_id)) AS v"; }
kb=$(kids)
before=$(q "SELECT group_concat(id||'|'||fund_id||'|'||investor_id||'|'||class||'|'||IFNULL(committed,'')||'|'||status||'|'||account_id, ';') AS v FROM (SELECT * FROM positions ORDER BY id)")
mv /tmp/kt-g8-hold/0018_fund_classes.sql migrations/
$W d1 migrations apply keepstally --local > /tmp/kt-g8-mig.log 2>&1 || { bad "migration 0018 failed: $(grep -i error /tmp/kt-g8-mig.log | head -1)"; }
after=$(q "SELECT group_concat(id||'|'||fund_id||'|'||investor_id||'|'||class||'|'||IFNULL(committed,'')||'|'||status||'|'||account_id, ';') AS v FROM (SELECT * FROM positions ORDER BY id)")
[ -n "$before" ] && [ "$before" = "$after" ] && ok "0018: every position row copied unchanged" || bad "positions changed: $before -> $after"
[ "$(kids)" = "$kb" ] && [ -n "$kb" ] && ok "0018: capital entries and capital request lines put back unchanged" || bad "children changed"
[ "$(q "SELECT COUNT(*) AS v FROM sqlite_master WHERE name LIKE 'tmp_%' OR name='positions_new'")" = 0 ] && ok "0018: no temporary tables left" || bad "temp tables left"
[ "$(q "SELECT group_concat(code, ',') AS v FROM (SELECT code FROM fund_classes WHERE fund_id='fund-one' ORDER BY sort)")" = "A,A+,B,GP" ] && ok "0018: each existing fund gets A, A+, B and GP" || bad "classes"
[ "$(q "SELECT COUNT(*) AS v FROM fund_classes WHERE fund_id='fund-two' AND account_id=2")" = 4 ] && ok "0018: account 2's fund gets its own class rows" || bad "account 2 classes"
$W dev --local --ip 127.0.0.1 --port 8793 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:1 > /tmp/kt-g8.log 2>&1 & P=$!
for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $B/api/session && break; sleep 1; done
# 2. Position classes come from the fund.
[ "$(c POST /api/positions '{"fund_id":"fund-one","investor_id":"inv-one-0001","class":"Z"}')" = 400 ] && grep -q "A, A+, B, GP" /tmp/kt-g8.json && ok "a class the fund doesn't have is refused, and the fund's classes are named" || bad "class Z: $(cat /tmp/kt-g8.json)"
[ "$(c POST /api/positions '{"fund_id":"fund-one","investor_id":"inv-one-0001","class":"B"}')" = 200 ] && ok "a class the fund has is accepted" || bad "class B: $(cat /tmp/kt-g8.json)"
curl -s --noproxy '*' $B/api/data | python3 -c "import json,sys;d=json.load(sys.stdin);assert [c['code'] for c in d['fund_classes'] if c['fund_id']=='fund-one']==['A','A+','B','GP']" && ok "the app gets each fund's classes" || bad "fund_classes in /api/data"
# 3. Version-2 terms.
V2='{"terms":{"version":2,"source":"SAMPLE","unit_price":1000,"fy_end":"12-31","classes":[{"code":"LP","name":"Investors","kind":"preferred","pref_rate":0.07,"pref_schedule":"gp"},{"code":"GP","name":"GP","kind":"gp"}],"tiers":[{"type":"pref","classes":["LP"]},{"type":"capital","classes":["LP"]},{"type":"split","classes":["LP"],"lp_share":0.75}]}}'
[ "$(c PUT /api/funds/fund-one/terms "$(echo "$V2" | sed 's/"unit_price":1000/"unit_price":null/')")" = 400 ] && grep -q "unit price" /tmp/kt-g8.json && ok "incomplete steps are refused in plain words" || bad "no unit price: $(cat /tmp/kt-g8.json)"
[ "$(c PUT /api/funds/fund-one/terms "$V2")" = 400 ] && grep -q "still has positions" /tmp/kt-g8.json && ok "a class with positions can't be removed" || bad "removing used class: $(cat /tmp/kt-g8.json)"
[ "$(c POST /api/funds '{"id":"fund-two","name":"New SAMPLE fund","template":"pref_split"}')" = 200 ] && ok "a client fund id that another company uses is ignored (no 500)" || bad "fund id clash: $(cat /tmp/kt-g8.json)"
NEW=$(python3 -c "import json;print(json.load(open('/tmp/kt-g8.json'))['id'])")
case "$NEW" in fund-two) bad "the client id was used";; new-sample-fund-*) ok "the server made the fund id ($NEW)";; *) bad "odd fund id $NEW";; esac
[ "$(q "SELECT group_concat(code, ',') AS v FROM (SELECT code FROM fund_classes WHERE fund_id='$NEW' ORDER BY sort)")" = "LP,GP" ] && ok "a new fund starts from a template's classes" || bad "template classes"
[ "$(c PUT /api/funds/$NEW/terms "$V2")" = 200 ] && ok "version-2 terms save" || bad "v2 save: $(cat /tmp/kt-g8.json)"
q "SELECT value AS v FROM settings WHERE account_id=1 AND key='fund_terms:$NEW'" | python3 -c "import json,sys;v=json.load(sys.stdin);assert v['version']==2 and v['tiers'][2]['lp_share']==0.75 and 'complete' not in v and set(v)=={'version','source','unit_price','fy_end','classes','tiers','liquidation'}" && ok "stored terms keep only known fields" || bad "stored terms"
[ "$(c PUT /api/funds/$NEW/terms "$(echo "$V2" | sed 's/"tiers":\[/"tiers":[{"type":"evil","classes":["LP"]},/')")" = 400 ] && ok "an unknown kind of step is refused" || bad "unknown step allowed"
[ "$(c POST /api/positions '{"fund_id":"'"$NEW"'","investor_id":"inv-one-0001","class":"LP"}')" = 200 ] && ok "the new fund's own class works for positions" || bad "LP position: $(cat /tmp/kt-g8.json)"
[ "$(c POST /api/buildings '{"id":"bldg-two","fund_id":"fund-one","name":"x","status":"research"}')" = 409 ] && ok "a building id another company uses gives 409, never 500" || bad "building id clash: $(cat /tmp/kt-g8.json)"
[ "$(c POST /api/positions '{"fund_id":"'"$NEW"'","investor_id":"inv-one-0001","class":"A"}')" = 400 ] && ok "another fund's class is refused" || bad "class A in new fund"
kill $P 2>/dev/null; wait $P 2>/dev/null
rm -rf .wrangler/state /tmp/kt-g8-hold
exit $fail
