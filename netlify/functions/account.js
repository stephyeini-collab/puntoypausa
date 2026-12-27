// Cuentas de clientes: registro con verificación por correo, acceso, perfil, pedidos y lealtad.
const { open } = require('./lib/store');
const { hid, hashPassword, checkPassword, sha, newCode, signToken, authed, hit } = require('./lib/auth');
const { sendMail } = require('./lib/mail');
const { listOrders } = require('./lib/orders');
const { listMemberships } = require('./lib/members');

const H = { 'Content-Type': 'application/json' };
const out = (code, o) => ({ statusCode: code, headers: H, body: JSON.stringify(o) });
const fail = (code, error) => out(code, { ok: false, error });
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n || 120);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const CODE_MIN = 15, TOKEN_DAYS = 30;
const PROFILE_FIELDS = { nombre: 120, tel: 30, bday: 12, calle: 160, numExt: 20, numInt: 20, cp: 6, colonia: 120, municipio: 120, estado: 80, ref: 300, dietTags: 200, dietTxt: 300 };

function ip(event) { return (event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['x-forwarded-for'])) || 'ip'; }
function publicUser(u) {
  return { email: u.email, profile: u.profile || {}, photo: u.photo || '', loyalty: u.loyalty || null, createdAt: u.createdAt };
}
async function session(event, user) {
  return signToken(event, { e: user.email, exp: Date.now() + TOKEN_DAYS * 86400000 });
}
async function snapshot(event, user) {
  const [orders, memberships] = await Promise.all([listOrders(event, user.email), listMemberships(event, user.email)]);
  return { user: publicUser(user), orders, memberships };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return fail(405, 'Metodo no permitido');
  let b;
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return fail(400, 'Datos invalidos'); }
  const action = b.action;
  const users = open(event, 'pp-users'), pending = open(event, 'pp-pending'), resets = open(event, 'pp-reset');
  const email = clean(b.email, 200).toLowerCase();

  try {
    // ---------- registro ----------
    if (action === 'signup') {
      if (!EMAIL_RE.test(email)) return fail(400, 'Escribe un correo valido');
      if (String(b.password || '').length < 8) return fail(400, 'La contraseña debe tener al menos 8 caracteres');
      if (!(await hit(event, 'su:' + ip(event), 10, 3600000))) return fail(429, 'Demasiados intentos. Intenta mas tarde.');
      if (await users.get(hid(email))) return fail(409, 'Ya existe una cuenta con ese correo. Entra con tu contraseña.');
      const code = newCode();
      await pending.set(hid(email), { email, nombre: clean(b.nombre, 120), passHash: hashPassword(b.password), codeHash: sha(code), exp: Date.now() + CODE_MIN * 60000, tries: 0 });
      const m = await sendMail({ to: email, subject: 'Tu código de Punto & Pausa: ' + code,
        text: 'Tu código para crear tu cuenta es: ' + code + '\n\nVence en ' + CODE_MIN + ' minutos. Si no fuiste tú, ignora este correo.\n\nPunto & Pausa' });
      if (!m.ok) return fail(503, 'No pudimos enviar el código a tu correo. Intenta más tarde o escríbenos por WhatsApp.');
      return out(200, { ok: true });
    }
    if (action === 'verify') {
      const p = await pending.get(hid(email));
      if (!p || p.exp < Date.now()) return fail(400, 'El código venció. Pide uno nuevo.');
      if (p.tries >= 5) return fail(429, 'Demasiados intentos. Pide un código nuevo.');
      if (sha(clean(b.code, 10)) !== p.codeHash) { p.tries += 1; await pending.set(hid(email), p); return fail(400, 'Código incorrecto'); }
      if (await users.get(hid(email))) return fail(409, 'Ya existe una cuenta con ese correo.');
      const user = { email: p.email, passHash: p.passHash, profile: { nombre: p.nombre }, photo: '', loyalty: null, createdAt: new Date().toISOString() };
      await users.set(hid(email), user);
      await pending.del(hid(email));
      return out(200, Object.assign({ ok: true, token: await session(event, user) }, await snapshot(event, user)));
    }

    // ---------- acceso ----------
    if (action === 'login') {
      if (!(await hit(event, 'li:' + email, 8, 900000)) || !(await hit(event, 'lip:' + ip(event), 40, 900000))) return fail(429, 'Demasiados intentos. Espera 15 minutos.');
      const user = await users.get(hid(email));
      if (!user || !checkPassword(b.password, user.passHash)) return fail(401, 'Correo o contraseña incorrectos');
      return out(200, Object.assign({ ok: true, token: await session(event, user) }, await snapshot(event, user)));
    }
    if (action === 'forgot') {
      if (!(await hit(event, 'fg:' + email, 4, 3600000))) return out(200, { ok: true });
      const user = EMAIL_RE.test(email) && await users.get(hid(email));
      if (user) {
        const code = newCode();
        await resets.set(hid(email), { codeHash: sha(code), exp: Date.now() + CODE_MIN * 60000, tries: 0 });
        await sendMail({ to: email, subject: 'Código para cambiar tu contraseña: ' + code,
          text: 'Tu código para cambiar tu contraseña es: ' + code + '\n\nVence en ' + CODE_MIN + ' minutos. Si no fuiste tú, ignora este correo.\n\nPunto & Pausa' });
      }
      return out(200, { ok: true });
    }
    if (action === 'reset') {
      if (String(b.password || '').length < 8) return fail(400, 'La contraseña debe tener al menos 8 caracteres');
      const r = await resets.get(hid(email)), user = await users.get(hid(email));
      if (!r || !user || r.exp < Date.now()) return fail(400, 'El código venció. Pide uno nuevo.');
      if (r.tries >= 5) return fail(429, 'Demasiados intentos. Pide un código nuevo.');
      if (sha(clean(b.code, 10)) !== r.codeHash) { r.tries += 1; await resets.set(hid(email), r); return fail(400, 'Código incorrecto'); }
      user.passHash = hashPassword(b.password);
      await users.set(hid(email), user);
      await resets.del(hid(email));
      return out(200, Object.assign({ ok: true, token: await session(event, user) }, await snapshot(event, user)));
    }

    // ---------- con sesión ----------
    const t = await authed(event);
    if (!t) return fail(401, 'Tu sesión venció. Entra de nuevo.');
    const user = await users.get(hid(t.e));
    if (!user) return fail(401, 'Cuenta no encontrada');

    if (action === 'me') return out(200, Object.assign({ ok: true }, await snapshot(event, user)));

    if (action === 'update') {
      const p = {};
      Object.keys(PROFILE_FIELDS).forEach(k => { if (b.profile && b.profile[k] != null) p[k] = clean(b.profile[k], PROFILE_FIELDS[k]); });
      user.profile = Object.assign({}, user.profile, p);
      if (b.photo !== undefined) {
        if (b.photo === '') user.photo = '';
        else if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.photo) && b.photo.length < 120000) user.photo = b.photo;
        else return fail(400, 'La foto no es valida o pesa demasiado');
      }
      await users.set(hid(user.email), user);
      return out(200, { ok: true, user: publicUser(user) });
    }
    if (action === 'password') {
      if (!(await hit(event, 'pw:' + user.email, 6, 900000))) return fail(429, 'Demasiados intentos.');
      if (!checkPassword(b.oldPassword, user.passHash)) return fail(400, 'Tu contraseña actual no es correcta');
      if (String(b.password || '').length < 8) return fail(400, 'La contraseña nueva debe tener al menos 8 caracteres');
      user.passHash = hashPassword(b.password);
      await users.set(hid(user.email), user);
      return out(200, { ok: true });
    }
    if (action === 'loyalty') {
      const l = b.loyalty || {};
      const fc = Math.max(0, Math.min(1000, Math.floor(Number(l.frozenCount) || 0)));
      let c = null;
      if (l.coupon && /^[A-Z0-9-]{3,30}$/.test(String(l.coupon.code || ''))) {
        c = { code: l.coupon.code, pct: Math.min(0.1, Number(l.coupon.pct) || 0.1), milestone: Number(l.coupon.milestone) || 0, expiry: Number(l.coupon.expiry) || 0, expiryStr: clean(l.coupon.expiryStr, 40), used: !!l.coupon.used };
      }
      user.loyalty = { frozenCount: fc, coupon: c };
      await users.set(hid(user.email), user);
      return out(200, { ok: true, loyalty: user.loyalty });
    }
    return fail(400, 'Accion desconocida');
  } catch (err) {
    console.error('account error:', err);
    return fail(500, 'Error interno. Intenta de nuevo.');
  }
};
