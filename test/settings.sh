#!/usr/bin/env bash
# Settings (Standard - Keeps settings): each Save survives a reload; Owner and look-only Viewer on the server. SAMPLE only.
set -u
W="${W:-npx wrangler}"; B=http://127.0.0.1:8794
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
c() { curl -s --noproxy '*' -o /tmp/kt-st.json -w "%{http_code}" -X "$1" -H "content-type: ${4:-application/json}" -H "origin: http://127.0.0.1:8794" ${3:+--data-binary "$3"} "$B$2"; }
sp() { curl -s --noproxy '*' $B/api/data | python3 -c "import json,sys;d=json.load(sys.stdin)['settings_page'];print(json.dumps(d))"; }
start() { $W dev --local --ip 127.0.0.1 --port 8794 --local-upstream localhost --var DEV_NO_AUTH:1 --var DEV_ACCOUNT:${2:-1} --var DEV_ROLE:$1 > /tmp/kt-st.log 2>&1 & P=$!; for i in $(seq 1 40); do curl -s -o /dev/null --noproxy '*' $B/api/session && break; sleep 1; done; }
stop() { kill $P 2>/dev/null; wait $P 2>/dev/null; }
rm -rf .wrangler/state
$W d1 migrations apply keepstally --local >/dev/null 2>&1
$W d1 execute keepstally --local --file test/cross-account-seed.sql >/dev/null 2>&1
$W d1 execute keepstally --local --command "INSERT INTO users (id, email, created_at) VALUES ('dev', 'dev@localhost', 'x')" >/dev/null 2>&1   # the local dev person
start owner
[ "$(c PUT /api/settings/company '{"name":"Sample Co SAMPLE","phone":"412 555 0199","email":"co@example.com","address":"1 Sample Way"}')" = 200 ] && ok "Your company: Save" || bad "company save: $(cat /tmp/kt-st.json)"
n0=$(sp | python3 -c "import json,sys;print(json.load(sys.stdin)['company']['name'])")
[ "$(c PUT /api/settings/company '{"name":"x","email":"not an email"}')" = 400 ] && ok "Your company: a bad email is refused" || bad "bad email allowed"
[ "$(c PUT /api/me '{"name":"Sample Person"}')" = 200 ] && ok "About you: Save" || bad "me save"
printf '\x89PNG\r\n\x1a\nSAMPLE' > /tmp/kt-logo.png
[ "$(curl -s --noproxy '*' -o /tmp/kt-st.json -w "%{http_code}" -X POST -H "content-type: image/png" -H "origin: http://127.0.0.1:8794" --data-binary @/tmp/kt-logo.png $B/api/settings/logo)" = 200 ] && ok "Logo: Save" || bad "logo save: $(cat /tmp/kt-st.json)"
[ "$(curl -s --noproxy '*' -o /tmp/kt-st.json -w "%{http_code}" -X POST -H "content-type: image/png" -H "origin: http://127.0.0.1:8794" --data-binary 'GIF89a' $B/api/settings/logo)" = 400 ] && ok "Logo: a file that isn't a PNG is refused" || bad "fake png allowed"
stop; start owner
sp | python3 -c "import json,sys;d=json.load(sys.stdin);c=d['company'];assert c['name']=='Sample Co SAMPLE' and c['name_here'] and c['phone']=='412 555 0199' and c['email']=='co@example.com' and c['address']=='1 Sample Way' and c['logo'];assert d['me']['name']=='Sample Person';assert d['plan']['state']=='none'" && ok "after a reload: contact details, logo and your name are still there; account 1 Owner set its own company name; account 1 shows No bill" || bad "not saved: $(sp)"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code} %{content_type}" $B/api/settings/logo)" = "200 image/png" ] && ok "the logo is served as an image" || bad "logo get"
[ "$(curl -s --noproxy '*' -o /tmp/kt-st.json -w "%{http_code}" $B/api/export)" = 200 ] && python3 -c "import json;d=json.load(open('/tmp/kt-st.json'));assert d['app']=='keeps-tally' and d['account_id']==1 and 'funds' in d and all('file_key' not in r for r in d.get('documents',[])) and 'user_sessions' not in d" && ok "Your data: the Owner downloads every table, no file keys or sessions" || bad "export"
[ "$(curl -s --noproxy '*' -o /tmp/kt-st.zip -w "%{http_code} %{content_type}" "$B/api/export?format=csv")" = "200 application/zip" ] && python3 -c "
import zipfile,csv,io;z=zipfile.ZipFile('/tmp/kt-st.zip');assert z.testzip() is None;n=z.namelist();assert 'README.txt' in n and 'funds.csv' in n and 'positions.csv' in n and 'user_sessions.csv' not in n
r=list(csv.DictReader(io.StringIO(z.read('documents.csv').decode())));assert r and 'file_key' not in r[0];f=list(csv.DictReader(io.StringIO(z.read('funds.csv').decode())));assert any(x['id']=='fund-one' for x in f)" && ok "Your data: the spreadsheet download (one CSV per table, zipped) opens, with no file keys or sessions" || bad "csv export"
[ "$(c DELETE /api/settings/logo)" = 200 ] && [ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/settings/logo)" = 404 ] && ok "Logo: Remove" || bad "logo delete"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code} %{redirect_url}" $B/settings/team)" = "302 http://localhost:8794/#/settings/team" ] || [ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/settings)" = 302 ] && ok "/settings opens the Settings page" || bad "/settings: $(curl -s --noproxy '*' -o /dev/null -w "%{http_code} %{redirect_url}" $B/settings)"
stop; start viewer
for r in "PUT /api/settings/company" "PUT /api/me" "POST /api/settings/logo" "DELETE /api/settings/logo"; do [ "$(c ${r% *} ${r#* } '{"name":"x"}')" = 403 ] || bad "viewer: $r allowed"; done; ok "look-only: every settings change is refused on the server"
[ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" $B/api/export)" = 403 ] && [ "$(curl -s --noproxy '*' -o /dev/null -w "%{http_code}" "$B/api/export?format=csv")" = 403 ] && ok "look-only: no download, JSON or spreadsheets" || bad "viewer export"
sp | python3 -c "import json,sys;d=json.load(sys.stdin);assert d['company']['name']" && ok "look-only: the rows still show their values" || bad "viewer sp"
stop; start owner 2
sp | python3 -c "import json,sys;d=json.load(sys.stdin);assert d['plan']['state']=='keeps_watch' and 'keepswatch.com/billing?app=keepstally' in d['plan']['url']" && ok "another company's Plan shows the Keeps Watch billing link" || bad "plan other"
n2=$(sp | python3 -c "import json,sys;print(json.load(sys.stdin)['company']['name'])"); c PUT /api/settings/company '{"name":"Renamed SAMPLE","phone":"1"}' >/dev/null
[ "$(sp | python3 -c "import json,sys;d=json.load(sys.stdin)['company'];print(d['name'], d['name_here'])")" = "$n2 False" ] && ok "another company can't rename itself here (its name comes from Keeps Watch)" || bad "account 2 renamed"
stop
rm -rf .wrangler/state
exit $fail
