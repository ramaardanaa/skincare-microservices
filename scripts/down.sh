#!/usr/bin/env bash
# Menghentikan stack. Tambahkan --purge untuk menghapus data dan password juga.
docker stack rm rawatkulit
if [ "${1:-}" = --purge ]; then
  sleep 15
  docker volume rm rawatkulit_postgres rawatkulit_prometheus
  rm -rf "$(dirname "$0")/../.secrets"
fi
