// Busca un cupon (codigo promocional) creado en Stripe: Product catalog > Coupons.
// Stripe se encarga de las reglas: fecha limite, numero de usos, monto minimo.

async function findPromo(stripe, rawCode, subtotalPesos) {
  const code = String(rawCode || '').trim().toUpperCase().slice(0, 40);
  if (!code) return { ok: false, message: 'Escribe un codigo de cupon.' };

  const list = await stripe.promotionCodes.list({ code: code, active: true, limit: 1 });
  const pc = list.data[0];
  const bad = { ok: false, message: 'Este cupon no existe o ya no esta disponible.' };
  if (!pc) return bad;
  if (pc.expires_at && pc.expires_at * 1000 < Date.now()) return bad;

  const cp = pc.coupon;
  if (!cp || cp.valid === false) return bad;
  if (cp.amount_off && String(cp.currency).toLowerCase() !== 'mxn') return bad;
  if (!cp.percent_off && !cp.amount_off) return bad;

  const r = pc.restrictions || {};
  let minimum = null;
  if (r.minimum_amount) {
    if (String(r.minimum_amount_currency).toLowerCase() !== 'mxn') return bad;
    minimum = r.minimum_amount / 100;
  }
  if (minimum && subtotalPesos != null && subtotalPesos < minimum) {
    return {
      ok: false,
      minimum: minimum,
      message: 'Este cupon aplica en compras desde $' + minimum.toLocaleString('es-MX') + '.',
    };
  }

  return {
    ok: true,
    id: pc.id,
    code: pc.code,
    percent_off: cp.percent_off || null,
    amount_off: cp.amount_off ? cp.amount_off / 100 : null,
    minimum: minimum,
    label: cp.percent_off
      ? cp.percent_off + '% de descuento'
      : '$' + (cp.amount_off / 100).toLocaleString('es-MX') + ' de descuento',
  };
}

module.exports = { findPromo };
