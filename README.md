# IPTV en la nube (M3U + EPG)

Generador automatico de una unica lista M3U (`lista.m3u`) y guia EPG ejecutado por GitHub Actions cada 15 minutos. No requiere PC encendido ni guarda videos.

## URLs publicadas (GitHub Pages)

Reemplaza `USUARIO` por tu usuario de GitHub:

- Reproductor web (carga la lista automaticamente): `https://USUARIO.github.io/iptv-lista/`
- Catalogo ordenado por region y pais: `https://USUARIO.github.io/iptv-lista/catalogo.html`

## Proxy CORS/HTTPS (para que todo reproduzca en el navegador)

Algunos canales no reproducen en el navegador por CORS o por enlaces `http://`. La solucion es un proxy propio en Cloudflare Workers (gratis):

1. En `cloudflare.com` crea un Worker nuevo.
2. Pega el contenido de `proxy-worker.js` y despliega.
3. Copia la URL del Worker (ej. `https://tu-worker.workers.dev/?url=`) y pega en `config.js` dentro de `window.IPTV_PROXY`.
4. Haz commit/push de `config.js`; el reproductor usara ese proxy automaticamente y lo reintentara solo si un canal falla por CORS/HTTP.

Tambien puedes escribirlo a mano en el reproductor, en la seccion "Proxy CORS/HTTPS opcional" (se guarda solo en tu navegador).
- Lista completa: `https://USUARIO.github.io/iptv-lista/lista.m3u`
- EPG Chile: `https://USUARIO.github.io/iptv-lista/epg/chile.xml.gz`
- EPG Mundo: `https://USUARIO.github.io/iptv-lista/epg/mundo.xml.gz`
- Estado EPG: `https://USUARIO.github.io/iptv-lista/epg/indice.json`
- Informe ultima ronda: `https://USUARIO.github.io/iptv-lista/generador-informe.json`

## Como funciona

- `generador-m3u.cjs`: busca listas publicas en GitHub, iptv-org, broadcastatlas e Internet Archive; agrega fuentes nuevas (verificadas y no verificadas) como candidatas; valida cada enlace (MP4/HLS/TS) antes de publicar; escribe `lista.m3u` UTF-8 con `#EXTM3U` y `#EXTINF:-1` (`tvg-id`, `tvg-name`, `tvg-logo`, `group-title`).
- `actualizar-epg.cjs`: descarga las guias XMLTV a `epg/`.
- `.github/workflows/actualizar.yml`: se ejecuta cada 15 minutos y en cada push; valida 60 enlaces por ronda, reescribe la unica `lista.m3u` y hace commit de `lista.m3u`, `generador-estado.json`, `generador-informe.json` y `epg/`.
- `generador-fuentes.txt`: agrega tus propias listas M3U/M3U8 con `Grupo|URL` o solo la URL.
- `prioridades.json`: define que se prioriza (orden de regiones, grupos de pelicula, pesos de latino/espanol/subtitulos/anio/https y cuotas TV/peliculas/series por ronda). El generador y el dashboard lo leen automaticamente.
- `generador-secretos.json` (ignorado por git): solo si quieres un `GITHUB_TOKEN` propio u otras credenciales; en Actions se usa el token automatico.

## Limites

- Fuentes publicas: TV abierta, dominio publico y Creative Commons. No incluye estrenos comerciales.
- Si un enlace pide credenciales (401/403) se excluye; no se intenta forzar acceso.
- GitHub Actions puede retrasar la ejecucion unos minutos en la hora programada.
