#!/usr/bin/env bash
# Look-only Viewer: the server refuses EVERY change, every download and the
# portal preview for a Viewer. Local D1, SAMPLE only.
set -u
W="${W:-npx wrangler}"; B=http://127.0.0.1:8790
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
c() { curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X "$1" -H "content-type: application/json" -H "origin: http://localhost" ${3:+-d "$3"} "$B$2"; }
q() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'];print(r[0]['v'] if r else '')"; }
start() { $W dev --local --ip 127.0.0.1 --port 8790 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:1 --var DEV_ROLE:$1 > /tmp/kt-lo.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $B/api/session && break; sleep 1; done; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
$W d1 execute keepstally --local --command "INSERT INTO users (id, email, name, created_at) VALUES ('user-view-0001','viewer@example.test','SAMPLE Viewer','x'); INSERT INTO members (account_id, user_id, role, added_at) VALUES (1,'user-view-0001','viewer','x'); INSERT INTO documents (id, account_id, title, file_key, created_at) VALUES ('doc-one-00001',1,'SAMPLE','doc/1/doc-one-00001','x');" >/dev/null 2>&1
before=$(q "SELECT (SELECT COUNT(*) FROM funds)||'/'||(SELECT COUNT(*) FROM investors)||'/'||(SELECT COUNT(*) FROM capital_txns)||'/'||(SELECT COUNT(*) FROM emails)||'/'||(SELECT COUNT(*) FROM members)||'/'||(SELECT COUNT(*) FROM invites) AS v")
start viewer
[ "$(c GET /api/data)" = 200 ] && ok "Viewer sees the staff pages' data" || bad "viewer can't read"
n=0; refused=0
while read -r M R D; do n=$((n+1)); code=$(c "$M" "$R" "${D:-{\}}"); if [ "$code" = 403 ]; then refused=$((refused+1)); else bad "$M $R answered $code"; fi; done <<'ROUTES'
POST /api/funds {"id":"f-x","name":"x"}
PUT /api/funds/fund-one/defaults
PUT /api/funds/fund-one/terms
POST /api/funds/fund-one/calls
PUT /api/buildings/bldg-one
PUT /api/buildings/bldg-one/plan
PUT /api/buildings/bldg-one/actuals
DELETE /api/buildings/bldg-one/actuals/2026-01
POST /api/loans
PUT /api/loans/loan-one-0001
PUT /api/loans/loan-one-0001/balance {"balance":1,"as_of":"2026-12-01"}
POST /api/investors
PUT /api/investors/inv-one-0001
PUT /api/investors/inv-one-0001/profile
PUT /api/investors/inv-one-0001/portal {"on":true}
POST /api/investors/inv-one-0001/log
PUT /api/log/log-one-00001
DELETE /api/log/log-one-00001
POST /api/positions
PUT /api/positions/pos-one-0001
POST /api/capital
DELETE /api/capital/cap-one-0001
DELETE /api/calls/call-one-0001
POST /api/documents
PUT /api/documents/doc-one-00001
PUT /api/documents/doc-one-00001/sign
POST /api/documents/doc-one-00001/signed
DELETE /api/documents/doc-one-00001
POST /api/emails {"to":"x@example.test"}
POST /api/emails/eml-one-00001/send
DELETE /api/emails/eml-one-00001
PUT /api/settings/call-notices
POST /api/sync/keeps-house
POST /api/sync/repairs
POST /api/people/invites {"email":"x@example.test","role":"viewer"}
POST /api/people/invites/inv-one-00001/send
DELETE /api/people/invites/inv-one-00001
PUT /api/people/user-view-0001/perms {"loan_balances":true}
PUT /api/people/user-one-0001 {"role":"viewer"}
DELETE /api/people/user-one-0001
POST /api/admin/invites/inv-one-00001/send
DELETE /api/admin/invites/inv-one-00001
ROUTES
[ "$refused" = "$n" ] && ok "every change refused: $refused of $n write routes answer 403 (data, messages, emails, invites, calls, documents, signing, settings, syncs, People, perms)" || bad "only $refused of $n refused"
[ "$(c GET /api/documents/doc-one-00001/file)" = 403 ] && ok "no file downloads" || bad "file download allowed"
[ "$(c GET /api/export)" = 403 ] && ok "no data export (the coming full export included)" || bad "export allowed"
[ "$(c GET /api/portal-preview/inv-one-0001)" = 403 ] && ok "no portal preview" || bad "portal preview allowed"
grep -q '"perms":\[\]' <(curl -s --noproxy '*' $B/api/session) && ok "'Update loan balances' is off for it" || bad "viewer has perms"
stop
after=$(q "SELECT (SELECT COUNT(*) FROM funds)||'/'||(SELECT COUNT(*) FROM investors)||'/'||(SELECT COUNT(*) FROM capital_txns)||'/'||(SELECT COUNT(*) FROM emails)||'/'||(SELECT COUNT(*) FROM members)||'/'||(SELECT COUNT(*) FROM invites) AS v")
[ "$before" = "$after" ] && ok "nothing in the database changed ($after)" || bad "rows changed: $before -> $after"
rm -rf .wrangler/state
exit $fail
