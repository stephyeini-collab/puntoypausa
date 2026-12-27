// Crea una sesión de Stripe Checkout para un pago único (carrito normal: Frozen Packs,
// Lunch Box, Catering, Tables & Boards, Shabbat, etc.). El frontend llama a esta función
// con la lista de productos del carrito, y esta función regresa una URL de Stripe a la
// que se redirige al cliente para pagar con tarjeta o Apple Pay.

const Stripe = require('stripe');
const { findPromo } = require('./lib/coupons');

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
    const customerEmail = body.customerEmail || '';
    const address = body.address || '';
    const dietary = String(body.dietary || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);

    // Número de confirmación: lo genera la página; si viene mal o vacío, lo generamos aquí.
    let orderRef = String(body.orderRef || '');
    if (!/^PP-[0-9]{6}-[A-Z0-9]{4}$/.test(orderRef)) {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      let r = '';
      for (let i = 0; i < 4; i++) r += abc[Math.floor(Math.random() * abc.length)];
      orderRef = 'PP-' + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + r;
    }

    if (!Array.isArray(items) || items.length === 0) {
      return { statusCode: 400, body: JSON.stringify({ error: 'El carrito está vacío.' }) };
    }

    const noteOf = function (it) { return String((it && it.note) || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 150); };
    const line_items = items.map(function (it) {
      const n = noteOf(it);
      return {
        price_data: {
          currency: 'mxn',
          product_data: n ? { name: it.name, description: 'Nota: ' + n } : { name: it.name },
          unit_amount: Math.round(it.price * 100), // Stripe usa centavos
        },
        quantity: it.qty || 1,
      };
    });

    // Descuento. Un solo descuento por pedido.
    // 1) Si trae codigo de cupon, se valida aqui con Stripe (no se confia en la pagina).
    // 2) Si no, se aplica el descuento automatico de cumpleanos o lealtad (maximo 10%).
    const subtotalPesos = items
      .filter(function (it) { return !/^Propina/.test(String(it.name)); })
      .reduce(function (s, it) { return s + Number(it.price) * (it.qty || 1); }, 0);
    const couponCode = String(body.couponCode || '').trim().toUpperCase().slice(0, 40);
    const clientDiscount = Math.max(0, Number(body.clientDiscount) || 0);
    let discounts;
    let couponMeta = '';
    if (couponCode) {
      const promo = await findPromo(stripe, couponCode, subtotalPesos);
      if (!promo.ok) {
        return { statusCode: 400, body: JSON.stringify({ error: promo.message }) };
      }
      discounts = [{ promotion_code: promo.id }];
      couponMeta = promo.code;
    } else if (clientDiscount > 0) {
      const amt = Math.min(Math.round(clientDiscount), Math.floor(subtotalPesos * 0.10));
      if (amt > 0) {
        const c = await stripe.coupons.create({
          amount_off: amt * 100,
          currency: 'mxn',
          duration: 'once',
          max_redemptions: 1,
          name: 'Descuento Punto y Pausa',
        });
        discounts = [{ coupon: c.id }];
        couponMeta = 'AUTO-' + amt;
      }
    }

    // Notas por platillo: viajan en la metadata de Stripe (cada valor admite 500 caracteres)
    const noteLines = items.filter(function (it) { return noteOf(it); })
      .map(function (it) { return String(it.name).slice(0, 60) + '||' + noteOf(it); });
    const noteChunks = ['', '', ''];
    let ci = 0;
    noteLines.forEach(function (l) {
      if (noteChunks[ci] && (noteChunks[ci] + '\n' + l).length > 480) ci++;
      if (ci > 2) return;
      noteChunks[ci] = noteChunks[ci] ? noteChunks[ci] + '\n' + l : l.slice(0, 480);
    });

    const siteUrl = process.env.SITE_URL || 'https://TU-SITIO.netlify.app';

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: line_items,
      discounts: discounts,
      success_url: siteUrl + '/?pago=exito&ref=' + orderRef,
      client_reference_id: orderRef,
      customer_email: customerEmail || undefined,
      cancel_url: siteUrl + '/?pago=cancelado',
      metadata: {
        orderRef: orderRef,
        customerName: customerName,
        customerPhone: customerPhone,
        customerEmail: customerEmail,
        address: address.slice(0, 450),
        orderNote: orderNote.slice(0, 450),
        dietary: dietary,
        itemNotes: noteChunks[0],
        itemNotes2: noteChunks[1],
        itemNotes3: noteChunks[2],
        coupon: couponMeta,
      },
      payment_intent_data: {
        description: 'Pedido ' + orderRef,
        metadata: { orderRef: orderRef },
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
