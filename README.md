# IPTV personal (M3U + EPG + reproductor web)

Generador sin dependencias (Node) que arma una lista M3U, la guía EPG, `catalogo.json` y un reproductor web. Proyecto de uso personal; no guarda videos.

## Direcciones (GitHub Pages)

- Reproductor web: https://jmbozo.github.io/iptv-lista/ (modo TV con `?tv=1`)
- Lista completa: https://jmbozo.github.io/iptv-lista/lista.m3u
- Lista ordenada para TiviMate: https://jmbozo.github.io/iptv-lista/lista-tivimate.m3u
- Guía EPG: `epg/chile.xml.gz` y `epg/mundo.xml.gz`
- Informe de la última ronda: `generador-informe.json`; sistema en vivo: `sistema.html`

## Cómo usarlo

- **TiviMate / apps IPTV (recomendado en TV):** agrega `lista-tivimate.m3u` como lista M3U. Viene con grupos en orden (Chile, cine premium, noticias, deportes…, películas por año, una carpeta por serie) y la guía EPG incluida.
- **Navegador:** el reproductor tiene pestañas En vivo, Películas, Series (con temporadas y capítulos), Documentales y Estrenos. Las series pasan solas al capítulo siguiente.
- **Android TV:** modo TV con control remoto (se activa solo en TV o con `?tv=1`). `android-tv/` contiene una app mínima que abre la web en modo TV; se compila con `android-tv\compilar.ps1` (JDK 17 y SDK de Android 34).

## Cómo funciona

- `generador-m3u.cjs`: descubre listas públicas (GitHub, GitLab, Codeberg, Gitea, Internet Archive, iptv-org y otras), valida cada enlace (HLS/TS/MP4, códecs y señuelos), estabiliza cada canal o película buscando un servidor estable de respaldo, y publica `lista.m3u`, `catalogo.json` e informe. Pruebas: `node tests.cjs`.
- `tivimate.cjs`: genera `lista-tivimate.m3u` desde `catalogo.json`. Lo llama el generador al final de cada ronda.
- `actualizar-epg.cjs`: descarga las guías XMLTV a `epg/`.
- `index.html`, `tv.js`, `tv.css`, `versiones.js`, `audio-archivo*.js`: reproductor web.
- `generador-bloqueo.json`: idiomas, países y señuelos excluidos. `prioridades.json`: pesos de prioridad. `generador-fuentes.txt`: listas propias (`Grupo|URL` o solo la URL).
- `proxy-worker.js` y `relay/`: proxy opcional para canales que el navegador no abre por CORS o HTTP. Su dirección va en `config.js`.

## Ciclo automático

`.github/workflows/actualizar.yml` ejecuta una ronda cada 5 minutos y en cada push. Si GitHub Actions no está disponible para la cuenta, una tarea de Windows (`ronda.ps1`) hace lo mismo desde un PC: prueba, genera, publica a `main`.

## Límites

- Solo contenido en español, latino o subtitulado; sin árabe, uzbeko, kazajo ni otros idiomas ajenos.
- Solo listas públicas y APIs abiertas. Los enlaces que piden credenciales se excluyen; no se fuerza ningún acceso.
- Los canales `.ts` directos con video MPEG-2 solo se oyen en el navegador; TiviMate los reproduce.
