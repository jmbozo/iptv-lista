// Configuracion del reproductor.
// Proxys en orden de intento: primero relay local (PC + tunel Cloudflare, IP Chile), luego Worker.
window.IPTV_PROXY = 'https://iptv-proxy.jmbacevedo.workers.dev/?url=';
window.IPTV_PROXIES = [
  'https://iptv-proxy.jmbacevedo.workers.dev/?url='
];
// Relays por region para canales [Geo-blocked] (ej. relay en EE.UU. para "Norteamérica", en Europa para "Europa").
// Ejemplo: window.IPTV_PROXIES_POR_REGION = {"Norteamérica":["https://mi-relay-us.trycloudflare.com/?url="]};
window.IPTV_PROXIES_POR_REGION = {};
