// Envía un WhatsApp a Stephany usando CallMeBot (gratis, para notificaciones personales).
// Requiere las variables de entorno CALLMEBOT_PHONE y CALLMEBOT_APIKEY en Netlify.
// Ver instrucciones de activación en el README.

async function notifyStephany(message) {
  const phone = process.env.CALLMEBOT_PHONE;
  const apikey = process.env.CALLMEBOT_APIKEY;

  if (!phone || !apikey) {
    console.error('CALLMEBOT_PHONE o CALLMEBOT_APIKEY no configurados (phone:' + !!phone + ', apikey:' + !!apikey + '). No se pudo enviar:', message);
    return { ok: false, skipped: true };
  }

  console.log('Enviando WhatsApp a numero terminado en', String(phone).slice(-4));
  const url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone) +
    '&text=' + encodeURIComponent(message) +
    '&apikey=' + encodeURIComponent(apikey);

  try {
    const res = await fetch(url);
    const text = await res.text();
    // CallMeBot a veces responde 200 aunque haya un error; revisamos el texto.
    const failed = !res.ok || /error|invalid|not\s+(found|allowed)|apikey|blocked|exceed/i.test(text.slice(0, 600)) && !/message queued|sent/i.test(text);
    console.log('CallMeBot status:', res.status, '| ok:', !failed, '| respuesta:', text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 300));
    return { ok: !failed, response: text };
  } catch (err) {
    console.error('Error enviando notificación WhatsApp:', err);
    return { ok: false, error: String(err) };
  }
}

module.exports = { notifyStephany };
