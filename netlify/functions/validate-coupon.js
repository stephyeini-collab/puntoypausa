// El carrito llama aqui para saber si un codigo de cupon es valido.
// El descuento real se vuelve a revisar en create-checkout antes de cobrar.

const Stripe = require('stripe');
const { findPromo } = require('./lib/coupons');

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }
  try {
    const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
    const body = JSON.parse(event.body || '{}');
    const r = await findPromo(stripe, body.code, null);
    return { statusCode: 200, body: JSON.stringify(r) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ ok: false, message: 'No se pudo revisar el cupon. Intenta de nuevo.' }) };
  }
};
