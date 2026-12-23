#!/usr/bin/env bash
# Menyiapkan Swarm, secret, dan image, lalu menjalankan stack.
set -euo pipefail
cd "$(dirname "$0")/.."

# 1. Aktifkan Docker Swarm bila belum aktif
[ "$(docker info --format '{{.Swarm.LocalNodeState}}')" = active ] || docker swarm init ${ADVERTISE_ADDR:+--advertise-addr "$ADVERTISE_ADDR"}

# 2. Buat password acak sekali saja (folder .secrets tidak masuk git)
mkdir -p .secrets
for s in db_password jwt_secret admin_password grafana_password; do
  [ -s ".secrets/$s" ] || od -An -N12 -tx1 /dev/urandom | tr -d ' \n' > ".secrets/$s"
done

# 3. Build image
export REGISTRY="${REGISTRY:-rawatkulit}" TAG="${TAG:-1.0}"
for s in auth product order payment notification; do
  docker build -q ${BUILD_ARGS:-} --build-arg SERVICE=$s -t "$REGISTRY/$s:$TAG" services
done
docker build -q -t "$REGISTRY/web:$TAG" web
docker build -q ${BUILD_ARGS:-} -t "$REGISTRY/tests:$TAG" -f tests/Dockerfile .

# 4. Lokasi soket containerd berbeda antar instalasi Docker; dibutuhkan cAdvisor
if docker run --rm -v /run:/r:ro alpine test -S /r/containerd/containerd.sock; then export CONTAINERD_SOCK=/run/containerd/containerd.sock
else export CONTAINERD_SOCK=/run/docker/containerd/containerd.sock; fi

# 5. Deploy
docker stack deploy --resolve-image never --detach=true -c docker-stack.yml rawatkulit
echo "Toko    : https://localhost         (admin / $(cat .secrets/admin_password))"
echo "Grafana : https://localhost/grafana (admin / $(cat .secrets/grafana_password))"
