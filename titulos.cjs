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

// "(Acción Crimen)", "(Terror Suspense Misterio)"
const GENEROS = /\s*\((?:(?:acci[oó]n|aventuras?|animaci[oó]n|comedia|crimen|documental|drama|familia(?:r)?|fantas[ií]a|historia|m[uú]sica|misterio|romance|terror|suspen[sc]e|suspenso|b[eé]lica|western|ciencia|ficci[oó]n|infantil|thriller|animaciÃ³n)[\s,/&y-]*)+\)/gi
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

// ---- lo que no es parte del nombre de una pelicula: firma de quien la subio, audio, calidad y genero ----
const RUIDO = '(?:dual|audio|aud|subs?|esp|eng|jap|lat|latino|latina|latin|american|castellano|espa[ñn]ol|spanish|english|ingl[eé]s|subtitulad[oa]s?|doblad[oa]|multi|fullscreen|widescreen|cam|hdcam|hq|dvd|iso|tv ?rip|vhs|rip|editado|calidad|anime|kids|\\d{3,4} ?p|(?:19|20)\\d{2}|terror|horror|infantil|ciencia|ficci[oó]n|drama|comedia|acci[oó]n|animaci[oó]n|aventuras?|romance|suspen[sc][eo]|documental|familia|familiar|fantas[ií]a|misterio|crimen|intriga|thriller|b[eé]lica|western|m[uú]sica|historia|y|&)'
const PAREN_TODO = new RegExp('\\s*\\((?:\\s*' + RUIDO + '(?![\\p{L}\\p{N}])[\\s,.+/&-]*)+\\)', 'giu')
const TRAS_ANIO = new RegExp('(\\((?:19|20)\\d{2}\\))(?:[\\s,.+/&-]*' + RUIDO + '(?![\\p{L}\\p{N}]))+\\s*$', 'iu')
const COLA_TECNICA = /\s+(?:fullscreen|widescreen|multi|dvd|iso|LAT|ESP|CAM|SUB)\s*$/
function sinFirma(s, y) {
  s = s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D▶►★☆•●]/gu, ' ').replace(/\s{2,}/g, ' ')
  s = s.replace(/\s*\|\s*[^\s|]+\s*$/, ' ')                                          // "Your Name | ronnyjaguar", "| Phoenix'DreamsTV"
  s = s.replace(/\s+by\s+[\p{L}\d.]*\p{Ll}\p{Lu}[\p{L}\d.]*\s*$/u, ' ')            // "by ElMillorAnime"
  s = s.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim()
  s = s.normalize('NFC').replace(TRAS_ANIO, '$1')
  s = s.replace(PAREN_TODO, m => /^\s*\((?:19|20)\d{2}\)$/.test(m) ? m : ' ').trim()     // el año solo se queda: lo quita quien sabe el año
  for (let k = 0; k < 4 && COLA_TECNICA.test(s); k++) s = s.replace(COLA_TECNICA, '')
  if (y > 0) { const r = s.replace(new RegExp('[\\s.,-]*(?:\\(' + y + '\\)+|(?<![\\p{L}\\p{N}])' + y + ')\\s*$', 'u'), ''); if ((r.match(/\p{L}/gu) || []).length >= 3) s = r.replace(/\s*\(\s*$/, '') } // "Poseidon 2006"
  return s
}
// "ni�os": prueba cada letra perdida y la repone solo si una unica palabra en español calza.
function reponer(s) {
  if (!s.includes('\ufffd')) return s
  cargar()
  return s.replace(/[\p{L}\p{M}\ufffd]*\ufffd[\p{L}\p{M}\ufffd]*/gu, w => {
    if ((w.match(/\ufffd/g) || []).length > 2) return w
    let l = [w.toLowerCase()]
    while (l[0].includes('\ufffd')) l = l.flatMap(x => [...'áéíóúñü'].map(c => x.replace('\ufffd', c)))
    l = l.filter(x => COMUNES.has(x) || PROPIOS.has(x)); if (l.length !== 1) return w
    return w.replace('\ufffd', '') === w.replace('\ufffd', '').toUpperCase() && w.length > 2 ? l[0].toUpperCase() : /^\p{Lu}/u.test(w) ? l[0][0].toUpperCase() + l[0].slice(1) : l[0]
  })
}

// tipo: 'p' pelicula, 's' capitulo de serie, 'v' en vivo. y: año ya separado (se quita del final del titulo si coincide).
function limpiar(titulo, tipo, y) {
  const orig = String(titulo || '')
  let s = comun(orig.replace(EXT, '').replace(/_/g, ' '))
  s = s.replace(CALIDAD, ' ')
  if (tipo === 'p' || tipo === 's') {
    s = s.replace(/\s*\((?:dual|latino|castellano|español|espanol|spanish|sub|subtitulado)\)/gi, ' ')
    s = reponer(s.replace(GENEROS, ' '))
    if (tipo === 'p') s = sinFirma(s, y)
    s = colas(s.replace(/\s{2,}/g, ' ').trim())
    if (y > 0) s = s.replace(new RegExp('\\s*\\(' + y + '\\)\\s*$'), '')   // el año va en su propio campo
    s = s.replace(/\s*-\s*(?:latino|castellano|español|espanol|dual|sub)\s*$/i, '')
  }
  s = s.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s{2,}/g, ' ').replace(/\s+([)\]])/g, '$1').replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, '').trim()
  return s.length >= 2 && /[\p{L}\p{N}]/u.test(s) ? s : orig.trim()
}

// ---- escritura uniforme (peliculas y series): solo la primera letra, los nombres propios y los numeros romanos van en mayuscula ----
// nombres-propios.json: p = palabras que van siempre asi ("Harry", "París"), c = palabras corrientes. Aprendido de titulos y sinopsis en español de TMDB.
let PROPIOS = null, COMUNES = null
function cargar() {
  if (PROPIOS) return
  let j = { p: [], c: [] }; try { j = require('./nombres-propios.json') } catch {}
  PROPIOS = new Map(j.p.map(x => [x.toLowerCase(), x])); COMUNES = new Set(j.c)
  for (const x of j.c) { const s = x.normalize('NFD').replace(/[\u0300\u0301]/g, '').normalize('NFC'); if (s !== x && !PROPIOS.has(s)) COMUNES.add(s) } // las listas suelen venir sin tildes
}
const ROMANO = /^(?:II|III|IV|VI|VII|VIII|IX|XI|XII|XIII)$/
const may = s => s.charAt(0).toUpperCase() + s.slice(1)
function escribir(t) {
  cargar()
  let s = String(t || '')
  if (/Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]/.test(s)) { const r = Buffer.from(s, 'latin1').toString('utf8'); if (!r.includes('\ufffd')) s = r } // "MuÃ±eco" = "Muñeco"
  const letras = s.replace(/[^\p{L}]/gu, ''), gritado = letras.length > 3 && letras === letras.toUpperCase()
  let inicio = true
  return s.replace(/([\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’]*)|([^\p{L}\p{M}\p{N}]+)/gu, (m, w, sep) => {
    if (sep !== undefined) { if (/[:.?!¿¡(\[–—|/]|\s-\s/.test(sep)) inicio = true; return sep }
    const k = w.toLowerCase(), pri = inicio; inicio = false
    if (/\d/.test(w)) { if (!/\p{L}/u.test(w)) inicio = pri; return w }
    if (ROMANO.test(w.toUpperCase()) && (w === w.toUpperCase() || /^i{2,3}$/.test(k))) return w.toUpperCase()
    if (PROPIOS.has(k)) return may(PROPIOS.get(k))
    if (COMUNES.has(k) || gritado) return pri ? may(k) : k
    return pri ? may(w) : w // palabra desconocida: se respeta como venia (suele ser un nombre)
  })
}

// Todas las palabras largas son corrientes en español ("Salida 8", "Matar vengar repetir").
function enEspanol(t) { cargar(); const l = (String(t).toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) || []); return l.length > 0 && l.every(w => COMUNES.has(w)) }

// ---- portugues ----
// Señales que el español no tiene. "ã" en minuscula o "ÃO": la "Ã" sola puede ser un "ñ" mal codificado.
const esPortugues = t => { const s = String(t || ''); return /[ãõ]|ÇÃO|ÇÕES|ÃO\b/.test(s) || /(?:^|\s)(?:você|não|uma|também|minha|meus?|seus?|esp[ií]ritos?|hist[óo]rias? do)(?=\s|$|[,:!?])/i.test(s) && !/[ñ¿¡]/.test(s) || /^(?:Os?|As)\s+\p{Lu}\p{L}+(?:s|o|a)\s/u.test(s) && !/(?:^|\s)(?:el|los|las|del|y)\s/i.test(s) }
const grupoPortugues = g => /^[^\p{L}]*filmes\b|legendad|dublad/iu.test(String(g || ''))
module.exports = { limpiar, enEspanol, escribir, esPortugues, grupoPortugues }
