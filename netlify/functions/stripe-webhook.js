// Stripe llama a esta función automáticamente cada vez que pasa algo importante:
// un pago se completa, una membresía se activa, o un cobro recurrente es rechazado.
// Aquí decidimos qué mensaje de WhatsApp mandarle a Stephany en cada caso.

const Stripe = require('stripe');
const { notifyStephany } = require('./lib/notify');
const { saveOrder } = require('./lib/orders');
const { saveMembership, endMembership } = require('./lib/members');
const { sendMail } = require('./lib/mail');

exports.handler = async function (event) {
  const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
  const sig = event.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let stripeEvent;
  try {
    stripeEvent = stripe.webhooks.constructEvent(event.body, sig, webhookSecret);
  } catch (err) {
    console.error('Firma de webhook inválida:', err.message);
    return { statusCode: 400, body: 'Webhook signature verification failed' };
  }

  try {
    switch (stripeEvent.type) {

      // Pago único completado (Frozen Packs, Lunch Box, Catering, etc.)
      case 'checkout.session.completed': {
        const session = stripeEvent.data.object;
        if (session.mode === 'payment') {
          const m = session.metadata || {};
          const name = m.customerName || 'Cliente';
          const amount = (session.amount_total / 100).toLocaleString('es-MX');
          let itemsText = '';
          let itemsList = [];
          // Alergias / especificaciones y notas por platillo (vienen en la metadata)
          const diet = String(m.dietary || '').trim();
          const hasDiet = !!diet && diet !== 'Ninguna';
          const notesMap = {};
          [m.itemNotes, m.itemNotes2, m.itemNotes3].filter(Boolean).join('\n').split('\n').forEach(function (l) {
            const k = l.indexOf('||'); if (k > 0) notesMap[l.slice(0, k)] = l.slice(k + 2);
          });
          const noteFor = function (n) { return notesMap[String(n || '').slice(0, 60)] || ''; };
          const hasNotes = Object.keys(notesMap).length > 0;
          try {
            const li = await stripe.checkout.sessions.listLineItems(session.id, { limit: 50 });
            itemsText = li.data.map(function (it) { const nt = noteFor(it.description); return '- ' + it.description + ' x' + it.quantity + (nt ? '\n    Nota: ' + nt : ''); }).join('\n');
            itemsList = li.data.map(function (it) { const nt = noteFor(it.description); const o = { name: it.description, qty: it.quantity, price: ((it.price && it.price.unit_amount) || 0) / 100 }; if (nt) o.note = nt; return o; });
          } catch (e) { console.error('No se pudieron leer los productos:', e.message); }
          // Guardar el pedido para "Mi cuenta" y avisar al cliente por correo (si está configurado)
          try {
            const cEmail = (m.customerEmail || (session.customer_details && session.customer_details.email) || '').toLowerCase();
            const oRef = m.orderRef || session.client_reference_id;
            if (cEmail && oRef) {
              await saveOrder(event, { ref: oRef, email: cEmail, method: 'card', status: 'paid', items: itemsList,
                total: session.amount_total / 100, discount: ((session.total_details && session.total_details.amount_discount) || 0) / 100,
                address: m.address || '', customerName: name, customerPhone: m.customerPhone || '', dietary: diet });
              await sendMail({ to: cEmail, subject: 'Recibimos tu pedido ' + oRef,
                text: 'Hola ' + name + ',\n\nGracias por tu pedido en Punto & Pausa. Recibimos tu pago.\n\nNo. de pedido: ' + oRef + '\nTotal: $' + amount + ' MXN\n\nProductos:\n' + itemsText + (diet ? '\n\nAlergias y especificaciones: ' + diet : '') + '\n\nTe contactaremos por WhatsApp para confirmar tu entrega. Puedes ver tu pedido en Mi cuenta: https://puntoypausa.com\n\nPunto & Pausa' });
            }
          } catch (e) { console.error('No se pudo guardar el pedido:', e.message); }
          await notifyStephany(
            'Nuevo pedido pagado' + (hasDiet ? ' - CON ALERGIAS/ESPECIFICACIONES' : (hasNotes ? ' - con notas' : '')) + '\n' +
            'No. de confirmacion: ' + (m.orderRef || session.client_reference_id || 'sin numero') + '\n\n' +
            (hasDiet ? '*** ALERGIAS / ESPECIFICACIONES: ' + diet + ' ***\n\n' : (diet ? 'Alergias: ninguna\n\n' : '')) +
            'Cliente: ' + name + '\n' +
            'Tel: ' + (m.customerPhone || '') + '\n' +
            'Email: ' + (m.customerEmail || (session.customer_details && session.customer_details.email) || '') + '\n' +
            'Entrega: ' + (m.address || '') + '\n' +
            (m.orderNote ? 'Referencias: ' + m.orderNote + '\n' : '') +
            '\nProductos:\n' + itemsText + '\n\n' +
            (session.total_details && session.total_details.amount_discount > 0
              ? 'Descuento: -$' + (session.total_details.amount_discount / 100).toLocaleString('es-MX') + ' MXN' + (m.coupon ? ' (' + m.coupon + ')' : '') + '\n'
              : '') +
            'Monto: $' + amount + ' MXN'
          );
        } else if (session.mode === 'subscription') {
          const name = session.metadata && session.metadata.customerName ? session.metadata.customerName : 'Cliente';
          const freq = session.metadata && session.metadata.freq ? session.metadata.freq : '';
          try {
            const mEmail = ((session.customer_details && session.customer_details.email) || '').toLowerCase();
            await saveMembership(event, mEmail, { id: session.subscription, freq: freq, since: new Date().toISOString(), status: 'active', name: name });
          } catch (e) { console.error('No se pudo guardar la membresía:', e.message); }
          await notifyStephany(
            '🎉 Nueva membresía activada\n\n' +
            'Cliente: ' + name + '\n' +
            'Frecuencia: ' + freq + '\n\n' +
            'El cobro automático ya quedó configurado.'
          );
        }
        break;
      }

      // Cobro recurrente de membresía exitoso (renovación normal cada martes)
      case 'invoice.paid': {
        const invoice = stripeEvent.data.object;
        if (invoice.billing_reason === 'subscription_cycle') {
          const amount = (invoice.amount_paid / 100).toLocaleString('es-MX');
          const custEmail = invoice.customer_email || '';
          await notifyStephany(
            '💳 Cobro de membresía exitoso\n\n' +
            'Cliente: ' + custEmail + '\n' +
            'Monto: $' + amount + ' MXN\n\n' +
            'Entrega programada como siempre.'
          );
        }
        break;
      }

      // ⚠️ EL CASO QUE PEDISTE: el cobro de membresía fue rechazado
      case 'invoice.payment_failed': {
        const invoice = stripeEvent.data.object;
        const custEmail = invoice.customer_email || 'Cliente sin correo registrado';
        const amount = (invoice.amount_due / 100).toLocaleString('es-MX');
        await notifyStephany(
          '⚠️ PAGO DE MEMBRESÍA RECHAZADO\n\n' +
          'Cliente: ' + custEmail + '\n' +
          'Monto: $' + amount + ' MXN\n\n' +
          'El cliente necesita actualizar su método de pago. No se debe entregar el pedido de esta semana hasta confirmar el pago.\n\n' +
          'Dale seguimiento por WhatsApp para ayudarle a actualizar su tarjeta.'
        );
        break;
      }

      // La suscripción se canceló (por falta de pago repetida, o porque el cliente canceló)
      case 'customer.subscription.deleted': {
        const sub = stripeEvent.data.object;
        try { await endMembership(event, sub.id); } catch (e) { console.error('No se pudo cerrar la membresía:', e.message); }
        const name = sub.metadata && sub.metadata.customerName ? sub.metadata.customerName : 'Cliente';
        await notifyStephany(
          '🔴 Membresía cancelada\n\n' +
          'Cliente: ' + name + '\n\n' +
          'Ya no se le hará ningún cobro adicional.'
        );
        break;
      }

      default:
        // Otros eventos de Stripe que no nos interesan, los ignoramos.
        break;
    }

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (err) {
    console.error('Error procesando el webhook:', err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
