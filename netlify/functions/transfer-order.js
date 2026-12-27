// Pedidos pagados por transferencia: avisa a Stephany por correo (con el comprobante adjunto) y WhatsApp.
const { notifyStephany } = require('./lib/notify');
const { saveOrder, setStatus } = require('./lib/orders');
const { sendMail } = require('./lib/mail');

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n || 200);
const money = n => '$' + Number(n || 0).toLocaleString('es-MX');

exports.handler = async (event) => {
  const headers = { 'Content-Type': 'application/json' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: JSON.stringify({ ok: false, error: 'Metodo no permitido' }) };
  let b;
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Datos invalidos' }) }; }

  const ref = clean(b.orderRef, 30);
  if (!/^PP-\d{6}-[A-Z0-9]{4}$/.test(ref)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Numero de pedido invalido' }) };
  const stage = b.stage === 'receipt' ? 'receipt' : 'order';

  const name = clean(b.customerName, 120), phone = clean(b.customerPhone, 40), email = clean(b.customerEmail, 120);
  const total = Math.max(0, Math.round(Number(b.total) || 0));

  let message, opts = {};
  if (stage === 'order') {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).map(i =>
      '- ' + clean(i.name, 160) + ' x' + (Math.max(1, Math.floor(Number(i.qty) || 1))) + '  ' + money((Number(i.price) || 0) * (Math.max(1, Math.floor(Number(i.qty) || 1)))) +
      (clean(i.note, 150) ? '\n    Nota: ' + clean(i.note, 150) : ''));
    if (!items.length) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Pedido vacio' }) };
    const disc = Math.max(0, Math.round(Number(b.discount) || 0));
    const tip = Math.max(0, Math.round(Number(b.tip) || 0));
    const diet = clean(b.dietary, 300);
    const hasDiet = !!diet && diet !== 'Ninguna';
    message =
      'Pedido por TRANSFERENCIA (pendiente de comprobante)' + (hasDiet ? ' - CON ALERGIAS/ESPECIFICACIONES' : '') + '\n' +
      'No. de confirmacion: ' + ref + '\n\n' +
      (hasDiet ? '*** ALERGIAS / ESPECIFICACIONES: ' + diet + ' ***\n\n' : (diet ? 'Alergias: ninguna\n\n' : '')) +
      'Cliente: ' + name + '\n' +
      'Tel: ' + phone + '\n' +
      'Email: ' + email + '\n' +
      'Entrega: ' + clean(b.address, 400) + '\n' +
      (b.orderNote ? 'Referencias: ' + clean(b.orderNote, 300) + '\n' : '') +
      '\nProductos:\n' + items.join('\n') + '\n\n' +
      (disc ? 'Descuento: -' + money(disc) + (b.discountCode ? ' (' + clean(b.discountCode, 40) + ')' : '') + '\n' : '') +
      (tip ? 'Propina: ' + money(tip) + '\n' : '') +
      'Total que debe transferir: ' + money(total) + ' MXN\n\n' +
      'El cliente va a adjuntar su comprobante; te llegara en otro correo.';
  } else {
    const f = b.file || {};
    const ext = ALLOWED[f.type];
    if (!ext || typeof f.data !== 'string') return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Archivo no permitido. Usa foto o PDF.' }) };
    const bytes = Math.floor(f.data.length * 3 / 4);
    if (bytes > MAX_FILE_BYTES) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'El archivo pesa demasiado.' }) };
    message =
      'COMPROBANTE de transferencia recibido\n' +
      'No. de confirmacion: ' + ref + '\n\n' +
      'Cliente: ' + name + '\n' +
      'Tel: ' + phone + '\n' +
      'Total del pedido: ' + money(total) + ' MXN\n\n' +
      'Revisa el comprobante adjunto en el correo y confirma que el pago este reflejado antes de entregar.';
    opts.attachments = [{ filename: 'Comprobante-' + ref + '.' + ext, content: f.data }];
  }

  // Guardar para "Mi cuenta" y avisar al cliente (si el correo de tienda está configurado)
  try {
    if (stage === 'order') {
      const cleanItems = (Array.isArray(b.items) ? b.items : []).slice(0, 60).map(i => ({ name: clean(i.name, 160), qty: Math.max(1, Math.floor(Number(i.qty) || 1)), price: Number(i.price) || 0, note: clean(i.note, 150) || undefined }));
      const dietSaved = clean(b.dietary, 300);
      if (email) {
        await saveOrder(event, { ref, email: email.toLowerCase(), method: 'transfer', status: 'pending_payment', items: cleanItems, total, discount: Math.max(0, Math.round(Number(b.discount) || 0)), tip: Math.max(0, Math.round(Number(b.tip) || 0)), address: clean(b.address, 400), customerName: name, customerPhone: phone, dietary: dietSaved });
        await sendMail({ to: email, subject: 'Recibimos tu pedido ' + ref,
          text: 'Hola ' + name + ',\n\nRegistramos tu pedido ' + ref + ' por $' + total.toLocaleString('es-MX') + ' MXN.\n\nPara completarlo, transfiere ese monto a:\nBanco: BBVA\nCLABE: 036180500570867552\nTitular: Stephany Shulamit Eini Calderón\nConcepto: ' + ref + (dietSaved ? '\n\nAlergias y especificaciones registradas: ' + dietSaved : '') + '\n\nDespués adjunta tu comprobante en la página. En cuanto el pago quede reflejado, procederemos a la entrega.\n\nPunto & Pausa' });
      }
    } else if (email) {
      await setStatus(event, ref, 'receipt_sent');
    } else {
      await setStatus(event, ref, 'receipt_sent');
    }
  } catch (e) { console.error('No se pudo guardar el pedido:', e.message); }
  const r = await notifyStephany(message, opts);
  if (!r.ok) return { statusCode: 502, headers, body: JSON.stringify({ ok: false, error: 'No se pudo enviar el aviso' }) };
  return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
};
