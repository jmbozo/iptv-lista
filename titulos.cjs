// Motor de titulos: deja un nombre legible para mostrar (sin extension, etiquetas de idioma, calidad u opcion, ni año repetido).
// El enlace y el titulo original no se tocan: esto solo cambia lo que ve la persona. Funciones puras.
'use strict'
const EXT = /\.(mp4|mkv|avi|webm|m4v|ts|m3u8?)\s*$/i
const CALIDAD = /\b(?:\d{3,4}p|full\s*hd|fhd|uhd|4k|hd|hdcam|hdts|dvdscr|screener|hdrip|bdrip|brrip|dvdrip|webrip|web-dl|bluray|blu-ray|hdtv|x264|x265|h264|h265|hevc|aac|ac3|10bit)\b/gi
// Etiquetas de calidad/estado de las listas de canales: (1080p) (HD) [Geo-blocked] [Not 24/7] (Op. 4) Opc 2 (fonte 2) (2563 viewers)
const PAREN_RUIDO = /\s*\((?:\d{3,4}p|hd|sd|fhd|uhd|4k|op(?:c|ci[oó]n|tion)?[\.\-\s]*#?\d+|inestable|no disponible|prueba|test|(?:fonte|fuente|source|feed|alt|alternativ[oa]|backup|servidor|server)\s*#?\d*|\d+\s*viewers?|geo[\s\-_]*(?:blocked|bloqueado)|not\s*24\/7|offline|online)\)/gi
const OPCION = /\s+op(?:c|ci[oó]n|tion|\.)?[\s\-]*#?\d{1,2}\b/gi
const FUERTES = 'sub(?:titulad[oa]s?)?|espa[ñn\\s]?ol|latino|castellano|dual|audio|conlogo|latanime|full\\s*hd|hd'
const GENERO = 'terror|infantil|ficci[oó]n|drama|comedia|acci[oó]n|animaci[oó]n|anime|aventuras?|romance|suspenso|documental|familiar|fantas[ií]a'
const COLA = new RegExp('^(.*\\S)\\s+(' + FUERTES + '|' + GENERO + ')\\s*$', 'i')
const COLA_GENERO = new RegExp('^(?:' + GENERO + ')$', 'i')

// Palabras sueltas al final ("(2026) sub español", "latino infantil"): las de idioma/calidad siempre; las de genero solo si ya hay un año antes.
function colas(s) {
  for (let k = 0; k < 8; k++) {
    const m = s.match(COLA)
    if (!m) break
    if (COLA_GENERO.test(m[2]) && !/\b(?:19|20)\d{2}\b/.test(m[1])) break
    s = m[1]
  }
  return s
}

function comun(s) {
  s = s.replace(PAREN_RUIDO, ' ')
  s = s.replace(/\s*\[(?:[^\]]{1,24})\]/g, ' ')                 // [Dual] [1080p] [Geo-blocked] [Not 24/7]
  s = s.replace(OPCION, ' ')
  s = s.replace(/[\u{1F30D}-\u{1F30F}]/gu, ' ')                  // globo 🌎 que sobra tras quitar la opcion
  return s
}

// tipo: 'p' pelicula, 's' capitulo de serie, 'v' en vivo. y: año ya separado (se quita del final del titulo si coincide).
function limpiar(titulo, tipo, y) {
  const orig = String(titulo || '')
  let s = comun(orig.replace(EXT, '').replace(/_/g, ' '))
  s = s.replace(CALIDAD, ' ')
  if (tipo === 'p' || tipo === 's') {
    s = s.replace(/\s*\((?:dual|latino|castellano|español|espanol|spanish|sub|subtitulado)\)/gi, ' ')
    s = colas(s.replace(/\s{2,}/g, ' ').trim())
    if (y > 0) s = s.replace(new RegExp('\\s*\\(' + y + '\\)\\s*$'), '')   // el año va en su propio campo
    s = s.replace(/\s*-\s*(?:latino|castellano|español|espanol|dual|sub)\s*$/i, '')
  }
  s = s.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s{2,}/g, ' ').replace(/\s+([)\]])/g, '$1').replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, '').trim()
  return s.length >= 2 && /[\p{L}\p{N}]/u.test(s) ? s : orig.trim()
}
module.exports = { limpiar }
