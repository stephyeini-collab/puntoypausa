// Almacenamiento de cuentas y pedidos con Netlify Blobs (viene incluido con tu Netlify, no hay que contratar nada).
// Para pruebas locales (PP_MEM=1) usa memoria.
const mem = {};
function open(event, name) {
  if (process.env.PP_MEM) {
    mem[name] = mem[name] || {};
    return {
      async get(k) { const v = mem[name][k]; return v === undefined ? null : JSON.parse(JSON.stringify(v)); },
      async set(k, v) { mem[name][k] = JSON.parse(JSON.stringify(v)); },
      async del(k) { delete mem[name][k]; }
    };
  }
  const { connectLambda, getStore } = require('@netlify/blobs');
  if (event) { try { connectLambda(event); } catch (e) { /* ya conectado */ } }
  const st = getStore(name);
  return {
    get: async k => (await st.get(k, { type: 'json' })) || null,
    set: (k, v) => st.setJSON(k, v),
    del: k => st.delete(k)
  };
}
module.exports = { open };
