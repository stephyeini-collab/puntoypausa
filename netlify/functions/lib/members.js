const { open } = require('./store');
const { hid } = require('./auth');
async function saveMembership(event, email, m) {
  if (!email) return;
  const store = open(event, 'pp-members'), subIdx = open(event, 'pp-sub');
  const key = hid(email);
  const list = (await store.get(key)) || [];
  const i = list.findIndex(x => x.id === m.id);
  if (i >= 0) list[i] = Object.assign(list[i], m); else list.unshift(m);
  await store.set(key, list);
  if (m.id) await subIdx.set(m.id, { key });
}
async function endMembership(event, subId) {
  const store = open(event, 'pp-members'), subIdx = open(event, 'pp-sub');
  const ref = await subIdx.get(subId);
  if (!ref) return;
  const list = (await store.get(ref.key)) || [];
  list.forEach(x => { if (x.id === subId) { x.status = 'canceled'; x.endedAt = new Date().toISOString(); } });
  await store.set(ref.key, list);
}
async function listMemberships(event, email) { return (await open(event, 'pp-members').get(hid(email))) || []; }
module.exports = { saveMembership, endMembership, listMemberships };
