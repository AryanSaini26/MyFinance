#!/usr/bin/env bash
set -euo pipefail
docker network create sync-observe
docker run -d --network sync-observe --name tempo -p 127.0.0.1:4318:4318 -p 127.0.0.1:3200:3200 \
  -v "$PWD/observability/tempo.yml:/etc/tempo.yml:ro" grafana/tempo:2.8.2 -config.file=/etc/tempo.yml
docker run -d --network sync-observe --name grafana -p 127.0.0.1:3030:3000 \
  -e GF_SECURITY_ADMIN_PASSWORD -e GF_USERS_ALLOW_SIGN_UP=false -e GF_ANALYTICS_REPORTING_ENABLED=false \
  grafana/grafana:12.2.0
curl -fsS --retry-all-errors --retry 45 --retry-delay 2 http://localhost:3200/ready
curl -fsS --retry-all-errors --retry 45 --retry-delay 2 http://localhost:3030/api/health
