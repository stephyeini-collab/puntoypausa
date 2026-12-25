// Envía un WhatsApp a Stephany usando CallMeBot (gratis, para notificaciones personales).
// Requiere las variables de entorno CALLMEBOT_PHONE y CALLMEBOT_APIKEY en Netlify.
// Ver instrucciones de activación en el README.

async function notifyStephany(message) {
  const phone = process.env.CALLMEBOT_PHONE;
  const apikey = process.env.CALLMEBOT_APIKEY;

  if (!phone || !apikey) {
    console.error('CALLMEBOT_PHONE o CALLMEBOT_APIKEY no configurados. No se pudo enviar la notificación:', message);
    return { ok: false, skipped: true };
  }

  const url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone) +
    '&text=' + encodeURIComponent(message) +
    '&apikey=' + encodeURIComponent(apikey);

  try {
    const res = await fetch(url);
    const text = await res.text();
    return { ok: res.ok, response: text };
  } catch (err) {
    console.error('Error enviando notificación WhatsApp:', err);
    return { ok: false, error: String(err) };
  }
}

module.exports = { notifyStephany };
