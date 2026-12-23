// notification-service: mengirim perubahan status pesanan ke browser lewat WebSocket.
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { createApp, start, connectRedis } from '../common.js';

const wss = new WebSocketServer({ server: start(createApp()), path: '/ws' });
wss.on('headers', (headers) => headers.push(`X-Served-By: ${os.hostname()}`));
wss.on('connection', (client, req) => {
  client.user = req.headers['x-user-name']; // sudah diverifikasi Traefik + auth-service
  client.role = req.headers['x-user-role'];
  client.on('error', () => {});
});
setInterval(() => wss.clients.forEach((c) => c.ping()), 30000); // menjaga koneksi tetap hidup

// Browser pelanggan bisa tersambung ke container mana saja. Redis menyiarkan pesan
// ke semua container, lalu tiap container meneruskan ke pemilik pesanan dan admin.
const redis = connectRedis();
redis.once('ready', () => redis.subscribe('order-status', (message) => {
  const order = JSON.parse(message);
  for (const client of wss.clients)
    if (client.user === order.username || client.role === 'admin') client.send(message);
}));
