const crypto = require('crypto');
const { open } = require('./store');

const hid = email => crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 40);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 64, { N: 16384 });
  return salt.toString('hex') + ':' + h.toString('hex');
}
function checkPassword(pw, stored) {
  try {
    const [s, h] = String(stored).split(':');
    const calc = crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 64, { N: 16384 });
    return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
  } catch (e) { return false; }
}
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

async function secret(event) {
  const cfg = open(event, 'pp-config');
  let s = await cfg.get('secret');
  if (!s) { s = { v: crypto.randomBytes(32).toString('hex') }; await cfg.set('secret', s); s = (await cfg.get('secret')) || s; }
  return s.v;
}
const b64 = b => Buffer.from(b).toString('base64url');
async function signToken(event, payload) {
  const body = b64(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', await secret(event)).update(body).digest('base64url');
  return body + '.' + sig;
}
async function readToken(event, token) {
  try {
    const [body, sig] = String(token || '').split('.');
    const calc = crypto.createHmac('sha256', await secret(event)).update(body).digest('base64url');
    if (!sig || sig.length !== calc.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(calc))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}
async function authed(event) {
  const h = (event.headers && (event.headers.authorization || event.headers.Authorization)) || '';
  return readToken(event, h.replace(/^Bearer\s+/i, ''));
}
// Límite de intentos: max por ventana
async function hit(event, key, max, windowMs) {
  const rl = open(event, 'pp-rl');
  const k = sha(key).slice(0, 40), now = Date.now();
  let r = await rl.get(k);
  if (!r || now - r.t > windowMs) r = { t: now, n: 0 };
  r.n += 1;
  await rl.set(k, r);
  return r.n <= max;
}
module.exports = { hid, hashPassword, checkPassword, sha, newCode, signToken, authed, hit };
