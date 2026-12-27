// Correos a clientes. Necesita MAIL_FROM (un remitente de tu dominio verificado en Resend),
// por ejemplo: Punto & Pausa <pedidos@puntoypausa.com>
async function sendMail({ to, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from || !to) return { ok: false, skipped: true };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text })
    });
    const body = await res.text();
    console.log('Correo a cliente:', res.status, body.slice(0, 160));
    return { ok: res.ok };
  } catch (e) { console.error('Error correo cliente:', e); return { ok: false }; }
}
module.exports = { sendMail };
