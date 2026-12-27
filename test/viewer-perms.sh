#!/usr/bin/env bash
# The one Viewer permission: 'loan_balances' allows PUT /api/loans/:id/balance and nothing
# else. Local D1 only, SAMPLE rows only. Exit 1 on any failure.
set -u
W="${W:-npx wrangler}"
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
run() { # $1 = DEV_PERMS value
  rm -rf .wrangler/state
  $W d1 migrations apply keepstally --local >/dev/null 2>&1
  $W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
  $W dev --local --ip 127.0.0.1 --port 8789 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:1 --var DEV_ROLE:viewer --var DEV_PERMS:"$1" > /tmp/kt-vp.log 2>&1 & P=$!
  for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:8789/api/session && break; sleep 1; done
}
c() { curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X "$1" -H "content-type: application/json" -H "origin: http://localhost" ${3:+-d "$3"} "http://127.0.0.1:8789$2"; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
run ""
[ "$(c PUT /api/loans/loan-one-0001/balance '{"balance":1000,"as_of":"2026-12-01"}')" = 403 ] && ok "Viewer without the permission: balance refused" || bad "balance allowed without the permission"
stop
run "loan_balances"
[ "$(c PUT /api/loans/loan-one-0001/balance '{"balance":1000,"as_of":"2026-12-01"}')" = 200 ] && ok "Viewer with the permission: balance saved" || bad "balance refused with the permission"
[ "$(c PUT /api/loans/loan-one-0001 '{"freq":"month"}')" = 403 ] && ok "with the permission: loan edit still refused" || bad "loan edit allowed"
[ "$(c POST /api/loans '{"id":"loan-x-1","building_id":"bldg-one"}')" = 403 ] && ok "with the permission: new loan still refused" || bad "new loan allowed"
[ "$(c PUT /api/investors/inv-one-0001 '{"name":"x"}')" = 403 ] && ok "with the permission: other writes still refused" || bad "other write allowed"
[ "$(c PUT /api/people/dev/perms '{"loan_balances":true}')" = 403 ] && ok "a Viewer can't give the permission" || bad "viewer gave a permission"
stop
who=$($W d1 execute keepstally --local --json --command "SELECT set_by||'|'||(set_at IS NOT NULL) AS v FROM loan_balances WHERE loan_id='loan-one-0001' ORDER BY rowid DESC LIMIT 1" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['v'])")
[ "$who" = "dev@localhost|1" ] && ok "the balance row records who and when" || bad "balance row: $who"
rm -rf .wrangler/state
exit $fail
