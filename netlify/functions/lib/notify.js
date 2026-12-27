// Avisos para Stephany. Intenta dos canales, el que esté configurado:
//  1) Correo con Resend (RESEND_API_KEY y NOTIFY_EMAIL en Netlify)
//  2) WhatsApp con CallMeBot (CALLMEBOT_PHONE y CALLMEBOT_APIKEY en Netlify)

async function sendEmail(message, attachments) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_EMAIL;
  if (!key || !to) return { ok: false, skipped: true };
  const firstLine = String(message).split('\n').find(l => l.trim()) || 'Aviso';
  const orderLine = (String(message).match(/No\. de confirmaci\S+:\s*(\S+)/) || [])[1];
  const subject = 'Punto & Pausa: ' + firstLine + (orderLine ? ' ' + orderLine : '');
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Punto & Pausa <onboarding@resend.dev>',
        to: [to],
        subject,
        text: message,
        ...(attachments && attachments.length ? { attachments } : {})
      })
    });
    const body = await res.text();
    console.log('Resend status:', res.status, '|', body.slice(0, 200));
    return { ok: res.ok };
  } catch (err) {
    console.error('Error enviando correo:', err);
    return { ok: false, error: String(err) };
  }
}

async function sendWhatsApp(message) {
  const phone = process.env.CALLMEBOT_PHONE;
  const apikey = process.env.CALLMEBOT_APIKEY;
  if (!phone || !apikey) return { ok: false, skipped: true };
  const url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone) +
    '&text=' + encodeURIComponent(message) + '&apikey=' + encodeURIComponent(apikey);
  try {
    const res = await fetch(url);
    const text = await res.text();
    const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const tail = clean.slice(-250);
    const failed = !res.ok || (!/queued|will receive|sent/i.test(tail) && /error|invalid|not\s+(found|allowed)|apikey|blocked|exceed|wait|limit/i.test(tail));
    console.log('CallMeBot status:', res.status, '| ok:', !failed, '|', tail);
    return { ok: !failed };
  } catch (err) {
    console.error('Error enviando WhatsApp:', err);
    return { ok: false, error: String(err) };
  }
}

async function notifyStephany(message, opts) {
  const attachments = opts && opts.attachments;
  const [mail, wa] = await Promise.all([sendEmail(message, attachments), sendWhatsApp(message)]);
  if (!mail.ok && !wa.ok) {
    console.error('No se pudo avisar por ningun canal. Mensaje:', message);
  }
  return { ok: mail.ok || wa.ok, mail, wa };
}

module.exports = { notifyStephany };
