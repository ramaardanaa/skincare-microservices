#!/usr/bin/env bash
# Uji komunikasi antar layanan. Tambahkan jaringan monitoring untuk memeriksa Prometheus.
set -euo pipefail
cd "$(dirname "$0")/.."
docker run --rm --network rawatkulit_public --network rawatkulit_monitoring \
  -e NODE_TLS_REJECT_UNAUTHORIZED=0 -e NODE_NO_WARNINGS=1 -v "$PWD/.secrets:/s:ro" \
  "${REGISTRY:-rawatkulit}/tests:${TAG:-1.0}"
