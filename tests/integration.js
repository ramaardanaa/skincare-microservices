// Uji integrasi: semua request aplikasi lewat Traefik, seperti browser sungguhan.
// NODE_TLS_REJECT_UNAUTHORIZED=0 hanya karena sertifikat bawaan Traefik self-signed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';

const id = Date.now().toString(36);
const [budi, sari] = [`budi${id}`, `sari${id}`];
const token = {};
const call = async (path, as, body, headers = {}) => {
  const r = await fetch(`https://traefik/api/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(as && { authorization: `Bearer ${token[as]}` }), ...headers } });
  return { status: r.status, by: r.headers.get('x-served-by'), cache: r.headers.get('x-cache'), body: await r.json().catch(() => null) };
};
const login = async (username, password) => { const r = await call('auth/login', null, { username, password }); if (r.status === 200) token[username] = r.body.token; return r.status; };
const socket = async (as) => {
  const ws = new WebSocket('wss://traefik/ws', { headers: { cookie: `token=${token[as]}` } });
  ws.on('upgrade', (r) => { ws.by = r.headers['x-served-by']; }); ws.inbox = []; ws.on('message', (m) => ws.inbox.push(JSON.parse(m)));
  await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  return ws;
};
const until = async (fn, what) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`timeout menunggu ${what}`); };
const stock = async () => (await call('products', budi)).body.find((p) => p.id === product.id).stock;
const prom = async (q) => (await (await fetch(`http://prometheus:9090/api/v1/query?query=${encodeURIComponent(q)}`)).json()).data.result;

let n = 0, failed = 0, product, order, wsBudi, wsSari;
const test = async (proto, name, fn) => {
  const no = `T${String(++n).padStart(2, '0')}`;
  try { console.log(`PASS ${no} [${proto}] ${name} -> ${await fn()}`); }
  catch (e) { failed++; console.log(`FAIL ${no} [${proto}] ${name} -> ${e.message}`); }
};

await test('REST', 'Request tanpa login ditolak middleware autentikasi', async () => {
  const c = []; for (const p of ['products', 'orders', 'payments']) c.push((await call(p)).status);
  assert.deepEqual(c, [401, 401, 401]); return '3 endpoint, semua 401';
});
await test('REST', 'Daftar dan login; password salah ditolak', async () => {
  for (const u of [budi, sari]) { assert.equal((await call('auth/register', null, { username: u, password: 'rahasia123' })).status, 201); assert.equal(await login(u, 'rahasia123'), 200); }
  assert.equal(await login('admin', readFileSync('/s/admin_password', 'utf8').trim()), 200);
  assert.equal(await login(budi, 'salah'), 401); return 'login 200, password salah 401';
});
await test('REST', 'Pelanggan memalsukan header admin tetap ditolak', async () => {
  const r = await call('products', budi, { name: 'x', price: 1, stock: 1 }, { 'X-User-Role': 'admin' }); assert.equal(r.status, 403); return '403';
});
await test('REST', 'Request terbagi ke 2 container product-service', async () => {
  const by = new Set(); for (let i = 0; i < 10; i++) by.add((await call('products', budi)).by); assert.equal(by.size, 2); return `10 request, ${by.size} container`;
});
product = (await call('products', 'admin', { name: `Produk uji ${id}`, price: 50000, stock: 6 })).body;
await test('WebSocket', 'Koneksi tanpa login ditolak', async () => {
  const code = await new Promise((ok) => { const w = new WebSocket('wss://traefik/ws'); w.on('unexpected-response', (_q, r) => ok(r.statusCode)); w.on('open', () => ok('terbuka')); w.on('error', () => {}); });
  assert.equal(code, 401); return '401';
});
wsBudi = await socket(budi); wsSari = await socket(sari);
await test('REST antar service', 'Pesanan dibuat: order-service mengurangi stok di product-service', async () => {
  const r = await call('orders', budi, { productId: product.id, qty: 1 }); assert.equal(r.status, 201); order = r.body;
  assert.equal(order.total, 50000); assert.equal(await stock(), 5); return 'stok 6 menjadi 5';
});
await test('REST antar service', '10 pembeli serentak berebut 5 stok', async () => {
  const c = (await Promise.all(Array.from({ length: 10 }, () => call('orders', sari, { productId: product.id, qty: 1 })))).map((r) => r.status);
  const ok = c.filter((x) => x === 201).length; assert.equal(ok, 5); assert.equal(c.filter((x) => x === 409).length, 5); assert.equal(await stock(), 0); return '5 berhasil, 5 ditolak, stok 0';
});
await test('REST antar service', 'Pesanan orang lain tidak bisa dibayar', async () => {
  const r = await call('payments', sari, { orderId: order.id, method: 'qris' }); assert.equal(r.status, 409); return '409';
});
await test('REST ke WebSocket', 'Bayar: payment -> order -> Redis -> notification -> browser', async () => {
  const t = performance.now(); const r = await call('payments', budi, { orderId: order.id, method: 'qris' }); assert.equal(r.status, 200);
  await until(() => wsBudi.inbox.find((o) => o.id === order.id && o.status === 'DIBAYAR'), 'DIBAYAR'); return `status DIBAYAR diterima, ${(performance.now() - t).toFixed(0)} ms`;
});
await test('REST', 'Pesanan yang sama tidak bisa dibayar dua kali', async () => {
  assert.equal((await call('payments', budi, { orderId: order.id, method: 'qris' })).status, 409); return '409';
});
await test('REST ke WebSocket', 'Admin mengirim pesanan, pembeli mendapat notifikasi', async () => {
  assert.equal((await call(`orders/${order.id}/ship`, budi, {})).status, 403); assert.equal((await call(`orders/${order.id}/ship`, 'admin', {})).status, 200);
  await until(() => wsBudi.inbox.find((o) => o.id === order.id && o.status === 'DIKIRIM'), 'DIKIRIM'); return 'pelanggan 403, admin 200, notifikasi DIKIRIM diterima';
});
await test('WebSocket', 'Notifikasi tidak bocor ke pelanggan lain', async () => {
  assert.ok(wsSari.inbox.length >= 5); assert.ok(wsSari.inbox.every((o) => o.username === sari)); return 'Sari hanya menerima pesanannya sendiri';
});
await test('Redis Pub/Sub', 'Notifikasi sampai ke browser di 2 container notification-service', async () => {
  const all = [wsBudi]; while (new Set(all.map((w) => w.by)).size < 2 && all.length < 10) all.push(await socket(budi));
  const [p] = (await call('products', budi)).body; const o = (await call('orders', budi, { productId: p.id, qty: 1 })).body;
  for (const w of all) await until(() => w.inbox.find((x) => x.id === o.id), 'siaran');
  const by = new Set(all.map((w) => w.by)).size; assert.equal(by, 2); all.slice(1).forEach((w) => w.close()); return `${by} container, ${all.length} browser menerima`;
});
await test('Redis cache', 'Katalog dari cache, dan stok baru langsung terlihat setelah pembelian', async () => {
  const buy = async () => { const [p] = (await call('products', budi)).body; assert.equal((await call('orders', budi, { productId: p.id, qty: 1 })).status, 201); return p; };
  const before = await buy(); const a = await call('products', budi); const b = await call('products', budi);
  assert.deepEqual([a.cache, b.cache], ['MISS', 'HIT']); assert.equal(b.body[0].stock, before.stock - 1);
  return `MISS lalu HIT, stok ${before.stock} menjadi ${b.body[0].stock}`;
});
wsBudi.close(); wsSari.close();
await test('Monitoring', 'Metrik host dari node-exporter', async () => { const [r] = await prom('100*(1-node_memory_MemAvailable_bytes/node_memory_MemTotal_bytes)'); return `memori host ${(+r.value[1]).toFixed(1)}%`; });
await test('Monitoring', 'Metrik container dari cAdvisor', async () => {
  const r = await prom('count by (container_label_com_docker_swarm_service_name) (container_memory_working_set_bytes{container_label_com_docker_swarm_service_name=~"rawatkulit_.+"})');
  assert.equal(r.length, 13); return `${r.length} service terpantau`;
});
console.log(`\n${n - failed}/${n} pengujian lulus`);
process.exit(failed ? 1 : 0);
