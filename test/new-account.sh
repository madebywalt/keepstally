#!/usr/bin/env bash
# Create account proof. Local D1 only, made-up company only. A new account made by the sign-up
# service starts empty (no funds, investors, positions, money, loans, documents, notes, settings or syncs), the portal is
# off, nothing is connected, it can't reach another account's rows, and access follows the paid period. Exit 1 on failure.
set -u
W="${W:-npx wrangler}"; S="sample-signup-secret-0123456789abcdef0123"
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
# PART=1 or PART=2 runs it in two halves (a slow machine has a 3-minute limit per run); no PART runs it all.
if [ "${PART:-1}" = 1 ]; then
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
fi
q() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['v'])"; }
# COMPANY_DOMAIN only as account 1: a company with its own address opens only there (test/addresses.sh checks that).
start() { $W dev --local --ip 127.0.0.1 --port 8791 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:$1 --var SIGNUP_SECRET:$S $([ "$1" = 1 ] && echo "--var COMPANY_DOMAIN:keepstally.com") > /tmp/kt-na.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:8791/api/session && break; sleep 1; done; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
B=http://127.0.0.1:8791
pv() { curl -s --noproxy '*' -o /tmp/kt-na.json -w "%{http_code}" -X "$1" -H "content-type: application/json" -H "authorization: Bearer $2" -d "$4" "$B$3"; }
if [ "${PART:-1}" = 1 ]; then
before=$(q "SELECT (SELECT COUNT(*) FROM funds WHERE account_id=1)||','||(SELECT COUNT(*) FROM investors WHERE account_id=1)||','||(SELECT COUNT(*) FROM documents WHERE account_id=1)||','||(SELECT COUNT(*) FROM loans WHERE account_id=1) AS v")
start 1
[ "$(pv POST wrong-secret /provision/api/accounts '{}')" = 401 ] && ok "wrong sign-up secret refused" || bad "wrong secret"
BODY='{"signup_ref":"cs_test_SAMPLE_001","company":"Harbor Lane Capital (SAMPLE)","owner_email":"owner@harbor-lane.example.test","owner_name":"Sam Sample","paid_through":"2099-01-31"}'
[ "$(pv POST $S /provision/api/accounts "$BODY")" = 200 ] && ok "made-up company created" || bad "create"
ID=$(python3 -c "import json;print(json.load(open('/tmp/kt-na.json'))['account_id'])")
[ "$(python3 -c "import json;print(json.load(open('/tmp/kt-na.json'))['slug'])")" = "harbor-lane-capital-sample" ] && ok "the company gets its address name from its name" || bad "slug: $(cat /tmp/kt-na.json)"
python3 -c "import json,re;u=json.load(open('/tmp/kt-na.json'))['url'];assert u=='https://harbor-lane-capital-sample.keepstally.com' and re.fullmatch(r'https://[a-z0-9-]+\.keepstally\.com',u)" && ok "the answer gives url: the exact staff address, no path, no slash (for Keeps Watch)" || bad "url: $(cat /tmp/kt-na.json)"
python3 -c "import json;d=json.load(open('/tmp/kt-na.json'));assert d['investors_url']=='https://my-harbor-lane-capital-sample.keepstally.com'" && ok "the investors' my- address is given apart, not as url" || bad "investors_url"
[ "$(pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_009","company":"X","owner_email":"x@example.test","paid_through":"2099-01-31","slug":"admin"}')" = 400 ] && ok "a reserved address name (admin) is refused" || bad "reserved slug"
[ "$(pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_010","company":"Y","owner_email":"y@example.test","paid_through":"2099-01-31","slug":"my-y"}')" = 400 ] && ok "a name starting with my- is refused" || bad "my- slug"
[ "$(pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_011","company":"Z","owner_email":"z@example.test","paid_through":"2099-01-31","slug":"harbor-lane-capital-sample"}')" = 409 ] && ok "a taken address name gives 409" || bad "taken slug"
[ "$(pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_012","company":"Harbor Lane Capital (SAMPLE)","owner_email":"h2@example.test","paid_through":"2099-01-31"}')" = 200 ] && [ "$(python3 -c "import json;print(json.load(open('/tmp/kt-na.json'))['slug'])")" = "harbor-lane-capital-sample-2" ] && ok "a second company with the same name gets the next free address" || bad "dup name slug: $(cat /tmp/kt-na.json)"
pv POST $S /provision/api/accounts "$BODY" >/dev/null; [ "$(python3 -c "import json;d=json.load(open('/tmp/kt-na.json'));print(d['account_id'],d['existed'])")" = "$ID True" ] && ok "repeating the call makes no second account" || bad "not idempotent"
stop
[ "$(q "SELECT portal_allowed||','||plan_status||','||paid_through AS v FROM accounts WHERE id=$ID")" = "0,active,2099-01-31" ] && ok "portal off, plan active, paid through set" || bad "account row"
[ "$(q "SELECT COUNT(*)||','||MIN(role) AS v FROM members WHERE account_id=$ID")" = "1,owner" ] && ok "one Owner, and nobody else" || bad "members"
[ "$(q "SELECT (SELECT COUNT(*) FROM settings WHERE account_id=$ID)+(SELECT COUNT(*) FROM sync_log WHERE account_id=$ID)+(SELECT COUNT(*) FROM investor_log WHERE account_id=$ID)+(SELECT COUNT(*) FROM capital_calls WHERE account_id=$ID) AS v")" = 0 ] && ok "no settings, syncs, notes or capital requests" || bad "extra rows"
start $ID
curl -s --noproxy '*' $B/api/data > /tmp/kt-na.json
python3 - <<'PY' && ok "the app's data for the new account is empty, and nothing is connected" || bad "data not empty"
import json; d=json.load(open('/tmp/kt-na.json'))
for k in ["funds","buildings","investors","positions","capital_txns","loans","documents","emails","investor_log","capital_calls"]: assert len(d.get(k) or [])==0, (k, d.get(k))
assert not d.get("kh_connected") and not d.get("repairs_connected"), (d.get("kh_connected"), d.get("repairs_connected"))
PY
c() { code=$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X "$1" -H "content-type: application/json" -H "origin: http://localhost" ${3:+-d "$3"} "$B$2"); case "$code" in 404|400) ;; *) bad "new account reached $1 $2 ($code)";; esac; }
eval "$(grep -E '^c (PUT|POST|DELETE|GET) ' test/cross-account.sh)"
ok "cross-account: every route with account 1's ids answers 404 or 400 from the new account"
stop
after=$(q "SELECT (SELECT COUNT(*) FROM funds WHERE account_id=1)||','||(SELECT COUNT(*) FROM investors WHERE account_id=1)||','||(SELECT COUNT(*) FROM documents WHERE account_id=1)||','||(SELECT COUNT(*) FROM loans WHERE account_id=1) AS v")
[ "$before" = "$after" ] && ok "account 1 rows unchanged" || bad "account 1 changed: $before -> $after"
echo "$ID" > /tmp/kt-na.id
fi
[ "${PART:-}" = 1 ] && exit $fail
ID=$(cat /tmp/kt-na.id)
# Cancel rule: access lasts to the end of the paid period.
start 1
[ "$(pv PUT $S /provision/api/accounts/cs_test_SAMPLE_001/billing '{"status":"canceled","amount_cents":7450,"seq":5}')" = 200 ] && ok "cancel recorded, with the final amount from the sign-up service" || bad "cancel"
pv PUT $S /provision/api/accounts/cs_test_SAMPLE_001/billing '{"status":"active","amount_cents":1,"seq":4}' >/dev/null; [ "$(q "SELECT plan_status||'/'||billed_cents||'/'||billing_seq AS v FROM accounts WHERE id=$ID")" = "canceled/7450/5" ] && ok "an older billing message (seq 4) never undoes a newer one (seq 5)" || bad "old seq applied"
[ "$(pv PUT $S /provision/api/accounts/cs_test_SAMPLE_001/billing '{"status":"active"}')" = 400 ] && ok "billing without seq refused" || bad "no seq allowed"
for k in 1 2 3; do pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_RACE","company":"Race Co (SAMPLE)","owner_email":"race@example.test","paid_through":"2099-01-31"}' >/tmp/kt-race-$k.code & RP="${RP:-} $!"; done; wait $RP   # only the three calls, not the dev server
[ "$(cat /tmp/kt-race-1.code /tmp/kt-race-2.code /tmp/kt-race-3.code | tr -d '\n')" = 200200200 ] && [ "$(q "SELECT COUNT(*) AS v FROM accounts WHERE signup_ref='cs_test_SAMPLE_RACE'")" = 1 ] && ok "three calls at once with one new signup_ref: all 200, one account" || bad "race: $(cat /tmp/kt-race-*.code | tr '\n' ' ')"
stop
$W d1 execute keepstally --local --command "INSERT INTO funds (account_id, id, name) VALUES ($ID,'fund-new','SAMPLE fund'); INSERT INTO fund_classes (account_id, fund_id, code, name, kind, sort) VALUES ($ID,'fund-new','A','Class A (SAMPLE)','preferred',0); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<51) INSERT INTO investors (account_id, id, name, created_at) SELECT $ID, 'inv-new-'||i, 'SAMPLE '||i, 'x' FROM n; WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<50) INSERT INTO positions (account_id, id, fund_id, investor_id, class, status, created_at) SELECT $ID, 'pos-new-'||i, 'fund-new', 'inv-new-'||i, 'A', 'active', 'x' FROM n;" > /tmp/kt-na-ins.log 2>&1 || cat /tmp/kt-na-ins.log
start $ID
curl -s --noproxy '*' $B/api/billing | grep -q '"billed_cents":7450' && ok "the app shows the amount the sign-up service sent" || bad "billed amount"
code=$(curl -s --noproxy '*' -o /tmp/kt-na.json -w "%{http_code}" -X POST -H 'content-type: application/json' -H 'origin: http://localhost' -d '{"fund_id":"fund-new","investor_id":"inv-new-51","class":"A"}' $B/api/positions)
[ "$code" = 409 ] && grep -q "write to us" /tmp/kt-na.json && ok "51st investor in a fund: 'write to us', no charge" || bad "investor limit ($code)"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/data)" = 200 ] && ok "after Cancel: still open to the end of the paid period" || bad "closed too early"
stop
$W d1 execute keepstally --local --command "UPDATE accounts SET paid_through='2020-01-31' WHERE id=$ID" >/dev/null 2>&1
start $ID
[ "$(curl -s --noproxy '*' -o /tmp/kt-na.json -w "%{http_code}" $B/api/data)" = 402 ] && grep -q '"lapsed":true' /tmp/kt-na.json && ok "after the paid period: staff pages closed (lapsed)" || bad "still open after the period"
[ "$(curl -s --noproxy '*' -o /tmp/kt-na.json -w "%{http_code}" $B/api/export)" = 200 ] && python3 -c "import json;d=json.load(open('/tmp/kt-na.json'));assert d['app']=='keeps-tally' and len(d['positions'])==50" && ok "lapsed Owner can still download all the data" || bad "export when lapsed"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X POST -H 'content-type: application/json' -H 'origin: http://localhost' -d '{"id":"f-x","name":"x"}' $B/api/funds)" = 402 ] && ok "lapsed: no changes" || bad "lapsed write allowed"
stop
$W dev --local --ip 127.0.0.1 --port 8791 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:$ID --var DEV_ROLE:viewer > /tmp/kt-na.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $B/api/session && break; sleep 1; done
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/export)" = 402 ] && ok "lapsed: a Viewer gets nothing, not even the download" || bad "viewer export when lapsed"
stop
$W d1 execute keepstally --local --command "UPDATE accounts SET plan_status='past_due' WHERE id=$ID" >/dev/null 2>&1
start $ID
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/data)" = 200 ] && ok "past due (Stripe still retrying): stays open" || bad "past due closed"
stop
[ "$(q "SELECT COUNT(*) AS v FROM members WHERE account_id=$ID")" = 1 ] && ok "nothing deleted while lapsed" || bad "rows deleted"
# Close (the family data rule): download first, then close; staff pages and the portal close at once.
start $ID
cl() { curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X POST -H 'content-type: application/json' -H 'origin: http://localhost' -d "{\"confirm\":\"$1\"}" $B/api/account/close; }
[ "$(cl 'wrong name')" = 400 ] && ok "close needs the company's name typed" || bad "closed with the wrong name"
[ "$(cl 'harbor lane capital (sample)')" = 200 ] && ok "Owner closes the company" || bad "close"
stop; start $ID
[ "$(curl -s --noproxy '*' -o /tmp/kt-na.json -w "%{http_code}" $B/api/data)" = 402 ] && grep -q '"closed":true' /tmp/kt-na.json && ok "closed: staff pages shut" || bad "still open after close"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/export)" = 200 ] && ok "closed: the Owner can still download everything" || bad "no download after close"
stop
[ "$(q "SELECT plan_status||'/'||portal_allowed||'/'||(closed_at IS NOT NULL) AS v FROM accounts WHERE id=$ID")" = "closed/0/1" ] && ok "closed: portal off, close time recorded, rows kept until the delete runs" || bad "close record"
start 1
[ "$(cl 'x')" = 400 ] && ok "account 1 (exempt) can't be closed from the app" || bad "account 1 close"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/data)" = 200 ] && ok "account 1 (exempt) stays open" || bad "account 1 closed"
stop
rm -rf .wrangler/state
exit $fail
