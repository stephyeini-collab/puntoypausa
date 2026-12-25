// Crea una sesión de Stripe Checkout para un pago único (carrito normal: Frozen Packs,
// Lunch Box, Catering, Tables & Boards, Shabbat, etc.). El frontend llama a esta función
// con la lista de productos del carrito, y esta función regresa una URL de Stripe a la
// que se redirige al cliente para pagar con tarjeta o Apple Pay.

const Stripe = require('stripe');

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  try {
    const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
    const body = JSON.parse(event.body || '{}');
    const items = body.items || []; // [{ name, price, qty }]
    const customerName = body.customerName || '';
    const customerPhone = body.customerPhone || '';
    const orderNote = body.orderNote || '';

    if (!Array.isArray(items) || items.length === 0) {
      return { statusCode: 400, body: JSON.stringify({ error: 'El carrito está vacío.' }) };
    }

    const line_items = items.map(function (it) {
      return {
        price_data: {
          currency: 'mxn',
          product_data: { name: it.name },
          unit_amount: Math.round(it.price * 100), // Stripe usa centavos
        },
        quantity: it.qty || 1,
      };
    });

    const siteUrl = process.env.SITE_URL || 'https://TU-SITIO.netlify.app';

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: line_items,
      success_url: siteUrl + '/?pago=exito',
      cancel_url: siteUrl + '/?pago=cancelado',
      metadata: {
        customerName: customerName,
        customerPhone: customerPhone,
        orderNote: orderNote,
      },
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ url: session.url }),
    };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
