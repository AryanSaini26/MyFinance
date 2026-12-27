#!/bin/bash
set -euo pipefail
base=http://127.0.0.1:8080
curl -fsS --max-time 4 "$base/readyz" >/dev/null
status=$(curl -s --max-time 4 -o /dev/null -w '%{http_code}' -X POST "$base/reconcile")
[[ "$status" == 401 ]]
report=$(printf 'Authorization: Bearer %s\n' "$(cat /data/bearer)" | \
 curl -fsS --max-time 8 -H @- -H "Content-Type: application/json" \
 --data '{"user_id":"10000000-0000-0000-0000-000000000001","account_id":"20000000-0000-0000-0000-000000000001","from":"2027-05-01","to":"2027-05-31","currency":"CAD","opening":100000,"closing":112500}' "$base/reconcile")
[[ "$report" == *'"count":3,'* && "$report" == *'"computed":112500,'* && "$report" == *'"matched":true'* ]]
echo "Private mock verified. PostgreSQL ready, anonymous request denied, 3 posted entries, CAD 1125.00 reconciled."
