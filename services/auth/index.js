// auth-service: daftar, login, dan verifikasi token untuk Traefik.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createApp, start, secret, connectDb, fail } from '../common.js';

const KEY = secret('jwt_secret');
const hash = (password, salt) => crypto.scryptSync(password, salt, 32).toString('hex');

const addUser = (db, username, password, role) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return db.query('INSERT INTO users VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [username, hash(password, salt), salt, role]);
};

const db = await connectDb('auth', async (db) => {
  await db.query('CREATE TABLE IF NOT EXISTS users(username text PRIMARY KEY, hash text NOT NULL, salt text NOT NULL, role text NOT NULL)');
  await addUser(db, 'admin', secret('admin_password'), 'admin');
});
const app = createApp();

app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body ?? {};
  if (!/^[a-z0-9]{3,20}$/.test(username ?? '') || typeof password !== 'string' || password.length < 8)
    throw fail(400, 'Username 3-20 huruf kecil/angka, password minimal 8 karakter');
  const { rowCount } = await addUser(db, username, password, 'pelanggan');
  if (!rowCount) throw fail(409, 'Username sudah dipakai');
  res.status(201).json({ username });
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body ?? {};
  const { rows: [user] } = await db.query('SELECT * FROM users WHERE username=$1', [String(username)]);
  if (!user || hash(String(password), user.salt) !== user.hash) throw fail(401, 'Username atau password salah');
  const token = jwt.sign({ name: user.username, role: user.role }, KEY, { expiresIn: '8h' });
  res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
  res.json({ username: user.username, role: user.role, token });
});

app.post('/api/auth/logout', (_req, res) => res.clearCookie('token').json({ ok: true }));

// Traefik (ForwardAuth) memanggil ini sebelum meneruskan request ke service lain.
app.get('/verify', (req, res) => {
  const token = req.get('Authorization')?.replace('Bearer ', '') ?? req.get('Cookie')?.match(/token=([^;]+)/)?.[1];
  try {
    const user = jwt.verify(token, KEY, { algorithms: ['HS256'] });
    res.set({ 'X-User-Name': user.name, 'X-User-Role': user.role }).json({ username: user.name, role: user.role });
  } catch { throw fail(401, 'Silakan login'); }
});

start(app);
