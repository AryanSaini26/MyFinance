#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../services/sync"
: "${TEST_DATABASE_URL:?Use a migrated, disposable test database}"
[[ "${TEST_DATABASE_URL%%\?*}" == */*_test ]] || exit 2
log=$(mktemp)
echo "Trace: $log"
MF_FAIR=disposable MF_AUTO_RESTART=wall go test -v -count=1 -timeout 15m -run '^Test(FairQueue|FairReplay|AutomaticRestart|LostAcknowledgement)$' ./internal/syncer 2>&1 | tee "$log"
head -1 ../../verification/fair/results.csv > "$log.csv"
sed -n 's/^.*: FAIR //p' "$log" >> "$log.csv"
python3 ../../verification/fair/report.py "$log.csv"
