# IPTV en la nube (M3U + EPG)

Generador automatico de una unica lista M3U (`lista.m3u`) y guia EPG ejecutado por GitHub Actions cada 15 minutos. No requiere PC encendido ni guarda videos.

## URLs publicadas (GitHub Pages)

Reemplaza `USUARIO` por tu usuario de GitHub:

- Reproductor web (carga la lista automaticamente): `https://USUARIO.github.io/iptv-lista/`
- Catalogo ordenado por region y pais: `https://USUARIO.github.io/iptv-lista/catalogo.html`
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
- `generador-secretos.json` (ignorado por git): solo si quieres un `GITHUB_TOKEN` propio u otras credenciales; en Actions se usa el token automatico.

## Limites

- Fuentes publicas: TV abierta, dominio publico y Creative Commons. No incluye estrenos comerciales.
- Si un enlace pide credenciales (401/403) se excluye; no se intenta forzar acceso.
- GitHub Actions puede retrasar la ejecucion unos minutos en la hora programada.
