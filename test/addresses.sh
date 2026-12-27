#!/usr/bin/env bash
# Company addresses. Local D1 only, made-up companies only. A company's investors go to my-<slug>;
# an older company with no address name gets one on first use; account 1 keeps my. and the database refuses it an address.
# Exit 1 on failure.
set -u
W="${W:-npx wrangler}"; S="sample-signup-secret-0123456789abcdef0123"
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
q() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['v'])"; }
start() { $W dev --local --ip 127.0.0.1 --port 8791 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:$1 --var SIGNUP_SECRET:$S --var COMPANY_DOMAIN:keepstally.com > /tmp/kt-na.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:8791/api/session && break; sleep 1; done; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
B=http://127.0.0.1:8791
pv() { curl -s --noproxy '*' -o /tmp/kt-na.json -w "%{http_code}" -X "$1" -H "content-type: application/json" -H "authorization: Bearer $2" -d "$4" "$B$3"; }
start 1
BODY='{"signup_ref":"cs_test_SAMPLE_001","company":"Harbor Lane Capital (SAMPLE)","owner_email":"owner@harbor-lane.example.test","paid_through":"2099-01-31"}'
pv POST $S /provision/api/accounts "$BODY" >/dev/null; ID=$(python3 -c "import json;print(json.load(open('/tmp/kt-na.json'))['account_id'])")
D2='{"signup_ref":"cs_test_SAMPLE_001","company":"Harbor Lane Capital (SAMPLE)","owner_email":"intruder@example.test","paid_through":"2099-01-31"}'
pv POST $S /provision/api/accounts "$D2" >/dev/null
[ "$(q "SELECT COUNT(*) AS v FROM members WHERE account_id=$ID AND role='owner'")" = 1 ] && [ "$(q "SELECT COUNT(*) AS v FROM users WHERE email='intruder@example.test'")" = 0 ] && ok "a repeat create with another owner_email adds no second Owner" || bad "second Owner added"
LONG=$(printf 'a%.0s' $(seq 35))
for k in 1 2; do pv POST $S /provision/api/accounts "{\"signup_ref\":\"cs_test_SAMPLE_02$k\",\"company\":\"$LONG bbbb\",\"owner_email\":\"l$k@example.test\",\"paid_through\":\"2099-01-31\"}" >/dev/null; done
python3 -c "import json,sys;sys.path.insert(0,'.');s=json.load(open('/tmp/kt-na.json'))['slug'];import re;assert re.fullmatch(r'a{35}-2',s),s" && ok "a clash after a dash gets a working name (no '--2')" || bad "dash clash: $(cat /tmp/kt-na.json)"
pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_030","company":"My My Co","owner_email":"m@example.test","paid_through":"2099-01-31"}' >/dev/null
node -e "import('./src/hosts.js').then(h=>{const s=JSON.parse(require('fs').readFileSync('/tmp/kt-na.json')).slug;process.exit(h.slugOk(s)&&!/^(my|app|www)-/.test(s)?0:1)})" && ok "'My My Co' gets a name that works ($(python3 -c "import json;print(json.load(open('/tmp/kt-na.json'))['slug'])"))" || bad "my-my: $(cat /tmp/kt-na.json)"
pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_kw1","company":"KW Co (SAMPLE)","owner_email":"kw1@example.test","paid_through":"2099-01-31","kw_company_id":"c_kwco_sample"}' >/dev/null
KID=$(python3 -c "import json;print(json.load(open('/tmp/kt-na.json')).get('account_id',''))")
[ "$(q "SELECT kw_company_id AS v FROM accounts WHERE id=$KID")" = "c_kwco_sample" ] && ok "provisioning saves the company's Keeps Watch id" || bad "kw_company_id not saved"
[ "$(pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_kw2","company":"KW Two (SAMPLE)","owner_email":"kw2@example.test","paid_through":"2099-01-31","kw_company_id":"c_kwco_sample"}')" = 409 ] && ok "a second account for the same Keeps Watch company is refused (409)" || bad "duplicate kw company allowed"
[ "$(pv POST $S /provision/api/accounts '{"signup_ref":"cs_test_SAMPLE_kw3","company":"KW Three (SAMPLE)","owner_email":"kw3@example.test","paid_through":"2099-01-31","kw_company_id":"bad id"}')" = 400 ] && ok "a malformed Keeps Watch id is refused (400)" || bad "bad kw id allowed"
$W d1 execute keepstally --local --command "UPDATE accounts SET kw_company_id='c_x_sample' WHERE id=1" > /tmp/kt-na.g 2>&1; grep -q "account 1 is mapped by KW_COMPANIES only" /tmp/kt-na.g && ok "the database refuses a Keeps Watch id on account 1" || bad "account 1 got a kw id"
stop
# Investors' address: my-<slug> for a company, my. for account 1; a company made with no name yet gets one on first use.
$W d1 execute keepstally --local --command "INSERT INTO accounts (id, name, portal_allowed, created_at, plan_status) VALUES (40,'Old Co (SAMPLE)',1,'x','exempt')" >/dev/null 2>&1
start 40; curl -s --noproxy '*' -o /tmp/kt-na.json $B/api/data
python3 -c "import json;d=json.load(open('/tmp/kt-na.json'));assert d['portal_host']=='my-old-co-sample.keepstally.com',d['portal_host']" && ok "an older company with no name gets one, and its investors go to my-old-co-sample" || bad "portal host: $(head -c 200 /tmp/kt-na.json)"
stop; start 1; curl -s --noproxy '*' -o /tmp/kt-na.json $B/api/data
python3 -c "import json;d=json.load(open('/tmp/kt-na.json'));assert not str(d['portal_host'] or '').startswith('my-')" && ok "account 1's investors stay on my. (no my- address)" || bad "account 1 portal host"
stop
$W d1 execute keepstally --local --command "UPDATE accounts SET slug='owner-co' WHERE id=1" > /tmp/kt-na.g 2>&1; grep -q "account 1 has no own address" /tmp/kt-na.g && [ -z "$(q "SELECT IFNULL(slug,'') AS v FROM accounts WHERE id=1")" ] && ok "the database refuses an address for account 1" || bad "account 1 got an address"
rm -rf .wrangler/state
exit $fail
