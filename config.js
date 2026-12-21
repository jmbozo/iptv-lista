// Configuracion del reproductor.
// Proxys en orden de intento: primero relay local (PC + tunel Cloudflare, IP Chile), luego Worker.
window.IPTV_PROXY = 'https://iptv-proxy.jmbacevedo.workers.dev/?url=';
window.IPTV_PROXIES = [
  'https://experiment-gnome-seekers-circuit.trycloudflare.com/?url=',
  'https://iptv-proxy.jmbacevedo.workers.dev/?url='
];
