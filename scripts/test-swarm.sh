#!/usr/bin/env bash
# Uji Swarm: GET /api/products dikirim terus-menerus sambil container diganggu.
set -euo pipefail
cd "$(dirname "$0")/.."
S=rawatkulit_product-service
TOKEN=$(curl -sk https://localhost/api/auth/login -H 'content-type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$(cat .secrets/admin_password)\"}" | sed 's/.*"token":"\([^"]*\)".*/\1/')
OUT=$(mktemp)
load() { : > "$OUT"; while :; do curl -sk -m 5 -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" https://localhost/api/products >> "$OUT" || true; sleep 0.05; done; }
begin() { load & LOAD=$!; sleep 2; }
finish() { sleep 2; kill $LOAD; wait $LOAD 2>/dev/null || true; echo "   $(wc -l < "$OUT" | tr -d ' ') request, $(grep -vc '^200$' "$OUT" || true) gagal"; }
healthy() { docker ps -q -f "label=com.docker.swarm.service.name=$S" -f health=healthy | wc -l | tr -d ' '; }

echo "S1 Self-healing: satu container product-service dimatikan paksa"
begin; T=$(date +%s); docker kill "$(docker ps -q -f label=com.docker.swarm.service.name=$S | head -1)" >/dev/null; sleep 1
until [ "$(healthy)" = 2 ]; do sleep 0.5; done; echo "   kembali 2 container sehat dalam $(( $(date +%s) - T )) detik"; finish

echo "S2 Scaling: 2 -> 4 -> 2 container"
begin; docker service scale -d=false $S=4 >/dev/null 2>&1; echo "   container sehat: $(healthy)"; docker service scale -d=false $S=2 >/dev/null 2>&1; finish

echo "S3 Rolling update product-service"
begin; docker service update -d=false --force $S >/dev/null 2>&1
until [ "$(docker service inspect $S --format '{{.UpdateStatus.State}}')" = completed ]; do sleep 1; done; echo "   status: completed"; finish

echo "S4 Redis dimatikan paksa saat ada pesanan"
R=$(docker ps -q -f label=com.docker.swarm.service.name=rawatkulit_redis); docker kill "$R" >/dev/null
echo "   buka katalog: HTTP $(curl -sk -m 5 -o /dev/null -w '%{http_code}' https://localhost/api/products -H "Authorization: Bearer $TOKEN")"
echo "   buat pesanan: HTTP $(curl -sk -m 5 -o /dev/null -w '%{http_code}' https://localhost/api/orders -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"productId":1,"qty":1}')"
T=$(date +%s); until [ -n "$(docker ps -q -f label=com.docker.swarm.service.name=rawatkulit_redis)" ]; do sleep 0.5; done; echo "   Redis hidup kembali dalam $(( $(date +%s) - T )) detik"
