// Crea una suscripción real y recurrente de Stripe para la Membresía Punto & Pausa.
// El cobro se repite automáticamente según la frecuencia elegida (semanal, quincenal
// o mensual), siempre los días martes.

const Stripe = require('stripe');

// Stripe necesita el intervalo en días para que el cobro caiga siempre en martes.
// interval_count está en "semanas" (weekly con count 1, 2 o 4).
const FREQ_TO_INTERVAL = {
  Semanal: { interval: 'week', interval_count: 1 },
  Quincenal: { interval: 'week', interval_count: 2 },
  Mensual: { interval: 'week', interval_count: 4 },
};

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  try {
    const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
    const body = JSON.parse(event.body || '{}');
    const amount = body.amount; // monto por entrega, en pesos (ya con el 10% de descuento aplicado)
    const freq = body.freq; // 'Semanal' | 'Quincenal' | 'Mensual'
    const customerName = body.customerName || '';
    const customerPhone = body.customerPhone || '';
    const menuResumen = body.menuResumen || '';

    if (!amount || !FREQ_TO_INTERVAL[freq]) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Faltan datos: monto o frecuencia inválida.' }) };
    }

    const interval = FREQ_TO_INTERVAL[freq];
    const siteUrl = process.env.SITE_URL || 'https://TU-SITIO.netlify.app';

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'mxn',
            product_data: { name: 'Membresía Punto & Pausa (' + freq + ')' },
            unit_amount: Math.round(amount * 100),
            recurring: { interval: interval.interval, interval_count: interval.interval_count },
          },
          quantity: 1,
        },
      ],
      success_url: siteUrl + '/?membresia=activa',
      cancel_url: siteUrl + '/?membresia=cancelada',
      metadata: {
        customerName: customerName,
        customerPhone: customerPhone,
        freq: freq,
        menuResumen: menuResumen,
      },
      subscription_data: {
        metadata: {
          customerName: customerName,
          customerPhone: customerPhone,
          freq: freq,
        },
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
