#!/usr/bin/env bash
# Standalone disposable kind cluster. Does not read or modify a user kubeconfig.
set -euo pipefail
work=$(mktemp -d)
export KUBECONFIG="$work/config"
name="sync-drill-$(date +%s)-$$"
cleanup() {
  if [[ -n "${load_pid:-}" ]]; then kill "$load_pid" || true; fi
  kind delete cluster --name "$name"
  rm -rf "$work"
}
trap cleanup EXIT
kind create cluster --name "$name" --wait 120s
test "$(kubectl config current-context)" = "kind-$name"
docker build -t "local/sync:$name" -f services/sync/Dockerfile .
kind load docker-image "local/sync:$name" --name "$name"
kubectl create deployment pg --image=postgres:16-bookworm
kubectl set env deployment/pg POSTGRES_PASSWORD=disposable
# Use the same cluster-local database service name as disposable Compose.
kubectl expose deployment pg --name=db --port=5432
kubectl rollout status deployment/pg --timeout=120s
for i in {1..60}; do
  if kubectl exec deployment/pg -- pg_isready -U postgres -h 127.0.0.1; then break; fi
  sleep 1
done
for sql in database/migrations/*.sql; do
  kubectl exec -i deployment/pg -- psql -U postgres -v ON_ERROR_STOP=1 <"$sql"
done
kubectl apply -f - <<EOF
apiVersion: apps/v1
kind: Deployment
metadata:
  name: sync
spec:
  replicas: 2
  strategy:
    rollingUpdate: {maxUnavailable: 0, maxSurge: 1}
  selector: {matchLabels: {app: sync}}
  template:
    metadata: {labels: {app: sync}}
    spec:
      containers:
        - name: sync
          image: local/sync:$name
          imagePullPolicy: Never
          env:
            - {name: DATABASE_URL, value: "postgres://postgres:disposable@db:5432/postgres?sslmode=disable"}
            - {name: TOKEN_ENCRYPTION_KEY, value: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}
            - {name: SYNC_SERVICE_SECRET, value: "disposable-cluster-health-checks-only"}
            - {name: PLAID_MODE, value: mock}
          readinessProbe:
            httpGet: {path: /health, port: 8080}
            periodSeconds: 1
            failureThreshold: 2
EOF
kubectl expose deployment sync --port=8080
kubectl rollout status deployment/sync --timeout=120s
kubectl run load --image=busybox:1.36 --restart=Never --command -- sleep 600
kubectl wait --for=condition=Ready pod/load --timeout=120s
kubectl exec load -- wget -qO- http://sync:8080/health
kubectl exec load -- sh -c 'while true; do if wget -T 2 -qO- http://sync:8080/health >/dev/null; then echo ok; else echo miss; fi; sleep 0.2; done' >"$work/load" &
load_pid=$!
# Wall clocks can step backwards during a runner clock correction.
monotonic_ms() { python3 -c 'import time; print(time.monotonic_ns() // 1_000_000)'; }
start=$(monotonic_ms)
kubectl patch deployment sync --type=json -p='[{"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/path","value":"/missing"}]'
for i in {1..60}; do
  if kubectl get events --field-selector reason=Unhealthy -o jsonpath='{.items[*].message}' | grep -q '404'; then break; fi
  sleep 1
done
kubectl get events --field-selector reason=Unhealthy -o jsonpath='{.items[*].message}' | grep -q '404'
detected=$(monotonic_ms)
kubectl rollout undo deployment/sync
kubectl rollout status deployment/sync --timeout=120s
rolled=$(monotonic_ms)
test "$(kubectl get deployment sync -o jsonpath='{.spec.template.spec.containers[0].readinessProbe.httpGet.path}')" = /health
kubectl exec load -- wget -qO- http://sync:8080/health
kill "$load_pid"
wait "$load_pid" || true
unset load_pid
echo "ROLLOUT detect_ms=$((detected-start)) undo_ms=$((rolled-detected)) ok=$(grep -c '^ok' "$work/load") misses=$(grep -c '^miss' "$work/load" || true)"
grep -q '^ok' "$work/load"
! grep -q '^miss' "$work/load"
