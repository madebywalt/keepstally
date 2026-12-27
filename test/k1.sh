#!/usr/bin/env bash
# K-1 import. Local D1 and KV only; made-up PDFs and the made-up rows of the two-company seed.
# Proves: only an Owner adds a K-1, and only after confirming the investor; PDF only; the investor must be in the fund;
# the original file name is not kept; nothing is emailed or logged about the file; a K-1 can't be marked Shared; the portal
# setting can't be turned on (legal hold); and an investor never gets a K-1 from the portal, even one marked shared in the
# database, unless BOTH K1_PORTAL_ALLOWED=yes and the Owner's setting are on. Exit 1 on failure.
set -u
W="${W:-npx wrangler}"; PORT=8793; ST=http://127.0.0.1:$PORT; PO=http://localhost:$PORT
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
q() { $W d1 execute keepstally --local --json --command "$1" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'];print(r[0]['v'] if r else '')"; }
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
start() { $W dev --local --ip 127.0.0.1 --port $PORT --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:1 --var DEV_ROLE:$1 ${2:+--var PORTAL_HOST:localhost} ${3:+--var K1_PORTAL_ALLOWED:yes} > /tmp/kt-k1.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $ST/api/session && break; sleep 1; done; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
T=$(mktemp -d); printf '%%PDF-1.4\n%% made-up K-1 for a test (SAMPLE)\nK1-HOLD-SAMPLE\n%%%%EOF\n' > "$T/Jane-Doe-K1-SAMPLE.pdf"; printf 'not a pdf SAMPLE' > "$T/x.pdf"
up() { curl -s --noproxy '*' -o /tmp/kt-k1.json -w "%{http_code}" -X POST -H "origin: http://127.0.0.1:$PORT" -F "file=@$T/$1;type=application/pdf" -F "fund_id=$2" -F "investor_id=$3" -F "tax_year=2025" ${4:+-F "confirmed=$4"} $ST/api/k1; }
mails0=$(q "SELECT COUNT(*) AS v FROM emails")
start viewer
[ "$(up Jane-Doe-K1-SAMPLE.pdf fund-one inv-one-0001 1)" = 403 ] && ok "a Viewer can't add a K-1" || bad "viewer added a K-1"
stop; start owner
[ "$(up Jane-Doe-K1-SAMPLE.pdf fund-one inv-one-0001)" = 400 ] && ok "no confirmed match, nothing saved" || bad "saved without confirming"
[ "$(up x.pdf fund-one inv-one-0001 1)" = 400 ] && ok "a file that isn't a PDF is refused" || bad "non-PDF saved"
[ "$(up Jane-Doe-K1-SAMPLE.pdf fund-one inv-two-0002 1)" = 404 ] && ok "another company's investor is refused" || bad "other company's investor"
[ "$(up Jane-Doe-K1-SAMPLE.pdf fund-two inv-one-0001 1)" = 404 ] && ok "another company's fund is refused" || bad "other company's fund"
[ "$(q "SELECT COUNT(*) AS v FROM documents WHERE doc_type='k1'")" = 0 ] && ok "nothing saved by the refused tries" || bad "refused tries saved rows"
[ "$(up Jane-Doe-K1-SAMPLE.pdf fund-one inv-one-0001 1)" = 200 ] && ok "the Owner adds a K-1 after confirming the investor" || bad "owner upload: $(cat /tmp/kt-k1.json)"
ID=$(python3 -c "import json;print(json.load(open('/tmp/kt-k1.json'))['id'])")
[ "$(q "SELECT doc_type||'|'||tax_year||'|'||shared||'|'||file_name||'|'||investor_id AS v FROM documents WHERE id='$ID'")" = "k1|2025|0|k1-2025.pdf|inv-one-0001" ] && ok "stored as a private K-1 for that investor; the original file name is not kept" || bad "row: $(q "SELECT doc_type||'|'||tax_year||'|'||shared||'|'||file_name AS v FROM documents WHERE id='$ID'")"
[ "$(q "SELECT file_key AS v FROM documents WHERE id='$ID'")" = "doc/1/$ID" ] && ok "the file is in private storage under the company's own key" || bad "file key"
[ "$(q "SELECT COUNT(*) AS v FROM emails")" = "$mails0" ] && ! grep -qiE "jane|doe|resend\.com|/emails" /tmp/kt-k1.log && ok "no email or notice, and the file name is in no log" || bad "mail or name in the log"
[ "$(q "SELECT COUNT(*) AS v FROM user_log WHERE detail LIKE '%Jane%' OR detail LIKE '%Doe%'")" = 0 ] && ok "the activity log holds no file name" || bad "name in user_log"
code=$(curl -s --noproxy '*' -o /tmp/kt-k1.json -w "%{http_code}" -X PUT -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" -d '{"shared":true}' $ST/api/documents/$ID)
[ "$code" = 409 ] && [ "$(q "SELECT shared AS v FROM documents WHERE id='$ID'")" = 0 ] && ok "a K-1 can't be marked Shared (legal hold)" || bad "K-1 shared: $code"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X PUT -H "content-type: application/json" -H "origin: http://127.0.0.1:$PORT" -d '{"on":true}' $ST/api/settings/k1-portal)" = 409 ] && ok "the portal setting can't be turned on" || bad "k1 portal setting turned on"
curl -s --noproxy '*' $ST/api/data | python3 -c "import json,sys;d=json.load(sys.stdin);k=d['settings_page']['k1'];assert k=={'allowed':False,'on':False,'count':1},k" && ok "Settings shows the hold: not allowed, off, 1 stored" || bad "settings k1"
stop
# The portal, as account 1's signed-in investor, with the K-1 forced to shared in the database.
$W d1 execute keepstally --local --command "UPDATE documents SET shared=1 WHERE id='$ID'; INSERT INTO settings (account_id, key, value) VALUES (1,'k1_portal','on') ON CONFLICT (account_id, key) DO UPDATE SET value='on'" >/dev/null 2>&1
$W kv key put --binding DOCS --local "doc/1/doc-one-00001" "ONE-FILE-SAMPLE" >/dev/null 2>&1
TA=$(printf 'a%.0s' $(seq 64))
start owner portal
curl -s --noproxy '*' -o /tmp/kt-k1.json -H "cookie: kf_portal=$TA" "$PO/portal/api/me"; grep -q "doc-one-00001" /tmp/kt-k1.json && ! grep -q "$ID" /tmp/kt-k1.json && ok "portal list: shared fund document shows, the K-1 doesn't (hold, even shared and the Owner's setting on)" || bad "portal list: $(head -c 200 /tmp/kt-k1.json)"
code=$(curl -s --noproxy '*' -o /tmp/kt-k1.json -w "%{http_code}" -H "cookie: kf_portal=$TA" "$PO/portal/api/doc/$ID"); [ "$code" = 404 ] && ! grep -q "K1-HOLD-SAMPLE" /tmp/kt-k1.json && ok "portal download of the K-1: 404" || bad "portal served the K-1: $code"
stop
start owner portal allowed
curl -s --noproxy '*' -o /tmp/kt-k1.json -H "cookie: kf_portal=$TA" "$PO/portal/api/me"; grep -q "$ID" /tmp/kt-k1.json && ok "control: with BOTH switches on (not set today), the investor would see it" || bad "control: gate never opens"
stop
$W d1 execute keepstally --local --command "UPDATE settings SET value='off' WHERE account_id=1 AND key='k1_portal'" >/dev/null 2>&1
start owner portal allowed
curl -s --noproxy '*' -o /tmp/kt-k1.json -H "cookie: kf_portal=$TA" "$PO/portal/api/me"; ! grep -q "$ID" /tmp/kt-k1.json && ok "the operator switch alone opens nothing: the Owner's setting is needed too" || bad "CTO switch alone opened it"
stop
rm -rf "$T" .wrangler/state
exit $fail
