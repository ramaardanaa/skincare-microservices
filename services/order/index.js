// order-service: pesanan dan statusnya.
import { createApp, start, connectDb, connectRedis, currentUser, adminOnly, callService, fail } from '../common.js';

const PRODUCT = 'http://product-service:3000';

const db = await connectDb('orders', (db) => db.query(`CREATE TABLE IF NOT EXISTS orders(
  id serial PRIMARY KEY, username text NOT NULL, product text NOT NULL, qty int NOT NULL, total int NOT NULL,
  status text NOT NULL DEFAULT 'MENUNGGU_PEMBAYARAN', created_at timestamptz DEFAULT now())`));
const redis = connectRedis();
const app = createApp();

// Siarkan perubahan status ke Redis. Bila gagal, pesanan tetap sah.
const notify = (order) => redis.publish('order-status', JSON.stringify(order)).catch((e) => console.error('notifikasi gagal:', e.message));

app.get('/api/orders', async (req, res) => {
  const { name, role } = currentUser(req);
  res.json((await db.query('SELECT * FROM orders WHERE $1 OR username=$2 ORDER BY id DESC LIMIT 50', [role === 'admin', name])).rows);
});

app.post('/api/orders', async (req, res) => {
  const { productId, qty } = req.body ?? {};
  if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty < 1) throw fail(400, 'productId dan qty tidak valid');
  const product = await callService(`${PRODUCT}/internal/reserve`, { productId, qty }); // 1. kurangi stok
  try {
    const { rows: [order] } = await db.query( // 2. simpan pesanan; harga diambil dari product-service, bukan dari browser
      'INSERT INTO orders(username,product,qty,total) VALUES($1,$2,$3,$4) RETURNING *',
      [currentUser(req).name, product.name, qty, product.price * qty]);
    notify(order);
    res.status(201).json(order);
  } catch (e) {
    await callService(`${PRODUCT}/internal/release`, { productId, qty }); // batal: kembalikan stok
    throw e;
  }
});

// Pindah status hanya bila status sekarang sesuai, sehingga pesanan tidak bisa dibayar dua kali.
async function moveStatus(id, from, to, username) {
  const { rows: [order] } = await db.query(
    'UPDATE orders SET status=$3 WHERE id=$1 AND status=$2 AND ($4::text IS NULL OR username=$4) RETURNING *', [id, from, to, username]);
  if (!order) throw fail(409, `Pesanan tidak ditemukan atau statusnya bukan ${from}`);
  notify(order);
  return order;
}

app.post('/api/orders/:id/ship', adminOnly, async (req, res) => res.json(await moveStatus(Number(req.params.id) || 0, 'DIBAYAR', 'DIKIRIM', null)));

// Dipanggil payment-service setelah pembayaran berhasil.
app.post('/internal/paid', async (req, res) => res.json(await moveStatus(req.body.orderId, 'MENUNGGU_PEMBAYARAN', 'DIBAYAR', req.body.username)));

start(app);
