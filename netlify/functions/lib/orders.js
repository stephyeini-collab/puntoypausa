// Guarda los pedidos para que cada cliente los vea en "Mi cuenta".
const { open } = require('./store');
const { hid } = require('./auth');

const LABELS = {
  paid: 'Pagado',
  pending_payment: 'Pendiente de pago (transferencia)',
  receipt_sent: 'Comprobante recibido, verificando tu pago'
};

async function saveOrder(event, o) {
  if (!o || !o.ref || !o.email) return;
  const orders = open(event, 'pp-orders'), idx = open(event, 'pp-userorders');
  const prev = (await orders.get(o.ref)) || {};
  const rec = Object.assign({}, prev, o, { updatedAt: new Date().toISOString() });
  if (!rec.createdAt) rec.createdAt = rec.updatedAt;
  rec.history = (prev.history || []);
  if (!prev.status || prev.status !== rec.status) rec.history.push({ s: rec.status, ts: rec.updatedAt });
  rec.statusLabel = LABELS[rec.status] || rec.status;
  await orders.set(rec.ref, rec);
  const key = hid(rec.email);
  const list = (await idx.get(key)) || [];
  if (!list.includes(rec.ref)) { list.unshift(rec.ref); await idx.set(key, list.slice(0, 300)); }
}
async function setStatus(event, ref, status) {
  const orders = open(event, 'pp-orders');
  const prev = await orders.get(ref);
  if (!prev) return;
  await saveOrder(event, { ref, email: prev.email, status });
}
async function listOrders(event, email) {
  const orders = open(event, 'pp-orders'), idx = open(event, 'pp-userorders');
  const list = (await idx.get(hid(email))) || [];
  const out = [];
  for (const ref of list.slice(0, 60)) { const o = await orders.get(ref); if (o) { delete o.history; out.push(o); } }
  return out;
}
module.exports = { saveOrder, setStatus, listOrders };
