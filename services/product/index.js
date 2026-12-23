// product-service: katalog dan stok. Katalog di-cache di Redis.
import { createApp, start, connectDb, connectRedis, adminOnly, fail } from '../common.js';

const db = await connectDb('product', async (db) => {
  await db.query('CREATE TABLE IF NOT EXISTS products(id serial PRIMARY KEY, name text UNIQUE NOT NULL, price int NOT NULL, stock int NOT NULL)');
  await db.query(`INSERT INTO products(name,price,stock) VALUES
    ('Gentle Facial Wash',65000,50),('Serum Niacinamide',120000,40),('Moisturizer Ceramide',98000,30),('Sunscreen SPF 50',85000,60)
    ON CONFLICT DO NOTHING`);
});
const redis = connectRedis();
const app = createApp();

// Dipanggil setiap kali produk atau stok berubah. TTL 10 detik menjadi pengaman bila gagal.
const clearCache = () => redis.del('products').catch(() => {});

app.get('/api/products', async (_req, res) => {
  const cached = await redis.get('products').catch(() => null); // Redis mati: lanjut ke database
  if (cached) return res.set('X-Cache', 'HIT').type('json').send(cached);
  const { rows } = await db.query('SELECT * FROM products ORDER BY id');
  redis.set('products', JSON.stringify(rows), { EX: 10 }).catch(() => {});
  res.set('X-Cache', 'MISS').json(rows);
});

app.post('/api/products', adminOnly, async (req, res) => {
  const { name, price, stock } = req.body ?? {};
  if (!name || !(price > 0) || !(stock >= 0)) throw fail(400, 'name, price, dan stock wajib diisi');
  const { rows: [p] } = await db.query('INSERT INTO products(name,price,stock) VALUES($1,$2,$3) RETURNING *', [name, price, stock]);
  await clearCache();
  res.status(201).json(p);
});

// Dipanggil order-service. Selalu ke database, tidak pernah ke cache. Syarat stock >= qty ada di dalam UPDATE,
// jadi dua pembeli bersamaan tidak bisa mengambil stok terakhir yang sama.
app.post('/internal/reserve', async (req, res) => {
  const { productId, qty } = req.body;
  const { rows: [p] } = await db.query('UPDATE products SET stock=stock-$2 WHERE id=$1 AND stock>=$2 RETURNING *', [productId, qty]);
  if (!p) throw fail(409, 'Stok tidak cukup atau produk tidak ada');
  await clearCache();
  res.json(p);
});

// Mengembalikan stok bila pesanan gagal disimpan.
app.post('/internal/release', async (req, res) => {
  await db.query('UPDATE products SET stock=stock+$2 WHERE id=$1', [req.body.productId, req.body.qty]);
  await clearCache();
  res.json({ ok: true });
});

start(app);
