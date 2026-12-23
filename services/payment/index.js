// payment-service: simulasi pembayaran. Pada sistem nyata, di sinilah payment gateway dipanggil.
import { createApp, start, currentUser, callService, fail } from '../common.js';

const METHODS = ['transfer', 'qris', 'ewallet'];
const app = createApp();

app.post('/api/payments', async (req, res) => {
  const { orderId, method } = req.body ?? {};
  if (!Number.isInteger(orderId) || !METHODS.includes(method)) throw fail(400, 'orderId atau metode pembayaran tidak valid');
  const order = await callService('http://order-service:3000/internal/paid', { orderId, username: currentUser(req).name });
  res.json({ orderId, method, amount: order.total, status: order.status });
});

start(app);
