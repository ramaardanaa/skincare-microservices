# RawatKulit

Toko online skincare berbasis microservice di Docker Swarm: 13 service, 15 container, Traefik sebagai API Gateway, komunikasi REST API dan WebSocket. Redis dipakai untuk cache katalog dan Pub/Sub status pesanan.

![Arsitektur](docs/arsitektur.png)

## Menjalankan

Butuh Docker 25 atau lebih baru, bash, dan port 80 serta 443 yang kosong.

```bash
./scripts/up.sh          # aktifkan Swarm, buat password acak, build image, deploy
docker service ls        # tunggu semua REPLICAS penuh (sekitar 1 menit)
./scripts/test.sh        # 16 uji komunikasi antar layanan
./scripts/test-swarm.sh  # container dan Redis dimatikan, scaling, rolling update
./scripts/down.sh        # berhenti; tambah --purge untuk menghapus data
```

- Toko: https://localhost. Daftar akun sendiri sebagai pelanggan, atau masuk sebagai `admin` dengan password di `.secrets/admin_password`.
- Grafana: https://localhost/grafana, user `admin`, password di `.secrets/grafana_password`.
- Browser akan memberi peringatan karena sertifikatnya self-signed.

Setelah mengubah kode: `TAG=1.1 ./scripts/up.sh`.

## Isi repositori

| Path | Isi |
| --- | --- |
| `docker-stack.yml` | Definisi seluruh service di Swarm |
| `services/` | Lima microservice (Node.js), satu file per service |
| `web/` | Halaman toko |
| `config/` | Database awal, Prometheus, Grafana |
| `scripts/`, `tests/` | Deploy dan pengujian |
| `docs/` | Gambar arsitektur, tangkapan layar, hasil uji |

Ikon di gambar arsitektur: [Lucide](https://lucide.dev) (lisensi ISC).
