// Motor de titulos: deja un nombre legible para mostrar (sin extension, etiquetas de idioma o calidad, ni año repetido).
// El enlace y el titulo original no se tocan: esto solo cambia lo que ve la persona. Funciones puras.
'use strict'
const EXT = /\.(mp4|mkv|avi|webm|m4v|ts|m3u8?)\s*$/i
const CALIDAD = /\b(?:480p|576p|720p|1080p|1440p|2160p|4k|uhd|fhd|hdrip|bdrip|brrip|dvdrip|webrip|web-dl|bluray|blu-ray|hdtv|x264|x265|h264|h265|hevc|aac|ac3)\b/gi

// tipo: 'p' pelicula, 's' capitulo de serie, 'v' en vivo. y: año ya separado (se quita del final del titulo si coincide).
function limpiar(titulo, tipo, y) {
  const orig = String(titulo || '')
  let s = orig.replace(EXT, '').replace(/_/g, ' ')
  if (tipo === 'p' || tipo === 's') {
    s = s.replace(/\s*\[[^\]]*\]/g, ' ')                       // [Dual] [1080p] [Latino]
    s = s.replace(CALIDAD, ' ')
    s = s.replace(/\s*\((?:dual|latino|castellano|español|espanol|spanish|sub|subtitulado|hd|fhd|4k)\)/gi, ' ')
    if (y > 0) s = s.replace(new RegExp('\\s*\\(' + y + '\\)\\s*$'), '')   // el año va en su propio campo
    s = s.replace(/\s+-\s+(?:latino|castellano|español|espanol|dual|sub)\s*$/i, '')
  } else {
    s = s.replace(/\s*\[(?:hd|sd|fhd|uhd|4k|\d{3,4}p)\]/gi, ' ')
  }
  s = s.replace(/\s{2,}/g, ' ').replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, '').trim()
  return s.length >= 2 ? s : orig.trim()
}
module.exports = { limpiar }
