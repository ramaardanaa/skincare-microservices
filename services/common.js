// Fungsi kecil yang dipakai bersama oleh semua service.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import express from 'express';
import pg from 'pg';
import { createClient } from 'redis';

// Docker Swarm memasang secret sebagai file di /run/secrets.
export const secret = (name) => readFileSync(`/run/secrets/${name}`, 'utf8').trim();

export const fail = (status, message) => Object.assign(new Error(message), { status });

let stopping = false;

export function createApp() {
  const app = express();
  app.use((_req, res, next) => { res.set('X-Served-By', os.hostname()); next(); }); // container mana yang menjawab
  app.get('/health', (_req, res) => res.status(stopping ? 503 : 200).json({ status: stopping ? 'berhenti' : 'ok' }));
  app.use(express.json());
  return app;
}

export function start(app) {
  app.use((err, _req, res, _next) => {
    if (!err.status) console.error(err);
    res.status(err.status ?? 500).json({ error: err.status ? err.message : 'Kesalahan server' });
  });
  const server = app.listen(3000, () => console.log('siap di port 3000'));
  // Saat Swarm menghentikan container: tandai tidak sehat dulu, beri Traefik waktu
  // 5 detik untuk mengalihkan request, baru benar-benar berhenti.
  process.on('SIGTERM', () => { stopping = true; setTimeout(() => process.exit(0), 5000); });
  return server;
}

// Header ini diisi Traefik dari jawaban auth-service, bukan oleh browser.
export const currentUser = (req) => ({ name: req.get('X-User-Name'), role: req.get('X-User-Role') });
export const adminOnly = (req, _res, next) => next(currentUser(req).role === 'admin' ? undefined : fail(403, 'Khusus admin'));

// Swarm tidak menunggu database siap, jadi service mencoba ulang sampai berhasil.
export async function connectDb(database, setup) {
  const db = new pg.Pool({ host: 'postgres', user: 'postgres', password: secret('db_password'), database });
  db.on('error', (e) => console.error('koneksi database putus:', e.message));
  for (;;) {
    try { await setup(db); return db; } catch (e) {
      console.log('menunggu database:', e.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

// Redis menyambung ulang sendiri bila putus. Service tetap jalan walau Redis mati.
export function connectRedis() {
  const redis = createClient({ url: 'redis://redis:6379', disableOfflineQueue: true });
  redis.on('error', (e) => console.error('redis:', e.message));
  redis.connect().catch(() => {});
  return redis;
}

// Panggilan REST ke service lain.
export async function callService(url, body) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(3000) });
  } catch { throw fail(503, 'Service lain tidak dapat dihubungi'); }
  const data = await res.json();
  if (!res.ok) throw fail(res.status, data.error);
  return data;
}
