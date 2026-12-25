// Categorías unificadas: el cerebro las calcula una vez y las usan TV, celular y web. Funciones puras.
// Agrega el campo "cat" a cada entrada del catálogo sin tocar el grupo original ("g").
'use strict'
const plano = s => String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
const RE_EPISODIO = /\bs\d{1,2}\s*e\d{1,3}|\bt\d{1,2}\s*e\d{1,3}\b|\b\d{1,2}x\d{1,3}\b|\b(?:cap|capitulo|capítulo|episodio|episode)\.?\s*\d{1,3}[a-z]?\b/i

// Series cuyos capitulos no traen numero en el titulo: archivos (no en vivo), sin año, agrupados bajo el nombre de la serie (4 o mas con el mismo grupo).
const NO_SERIE_GRUPO = /movie|pelicula|peli|cine|film|terror|^accion$|^aventuras?$|accion y aventura|^drama$|^comedia$|concierto|music|video|retro|clasic|^tv$|nube|ps3|locomotion|internet|without|categor|^temporada|^series?$|creativecommons|^\W*$/
function gruposSerie(datos) {
  const n = new Map()
  for (const x of datos) {
    if (x.f === 'hls' || x.f === 'ts' || x.y > 0 || RE_EPISODIO.test(String(x.t || '')) || !x.g) continue
    if (NO_SERIE_GRUPO.test(plano(x.g))) continue
    n.set(x.g, (n.get(x.g) || 0) + 1)
  }
  const r = new Set()
  for (const [g, c] of n) if (c >= 4) r.add(g)
  return r
}

function tipo(x, gs) {
  const t = String(x.t || ''), g = plano(x.g), envivo = x.f === 'hls' || x.f === 'ts', anio = x.y > 0
  if (gs && gs.has(x.g) && !envivo && !anio && !RE_EPISODIO.test(t) && !/\b24\s*x\s*7\b/i.test(t)) return 'serie'
  if (/\b24\s*x\s*7\b/i.test(t)) return 'vivo' // '24x7' es un canal continuo, no el capitulo 7 de la temporada 24
  if (RE_EPISODIO.test(t)) return 'serie'
  if (/^\s*\d{1,4}\s*[-–—]\s+\S/.test(t) && !anio) return 'vivo'
  if (/movie|pelicula|peli|cine|film|terror/.test(g) && (!envivo || anio)) return 'pelicula'
  if (!envivo && anio) return 'pelicula'
  return 'vivo'
}

// Cada regla: [categoría, expresión]. Gana la primera que coincide.
const VIVO = [
  ['Deportes', /deporte|sport|futbol|espn|liga|tudn|gol\b|nba|ufc/], ['Noticias', /noticia|news|24 horas|cnn|informa|legislat/],
  ['Infantil', /infantil|kids|animation|anime|cartoon|disney|nick/], ['Música', /music|musica|radio|mtv|hits/],
  ['Documentales y cultura', /documental|documentary|education|culture|cultura|discovery|history/], ['Novelas', /novela/],
  ['Cocina y estilo', /cocina|cook|food|lifestyle|viajes|travel|aire libre|outdoor/], ['Religión', /relig|iglesia|cristian|catolic/],
  ['Cine y series', /cine|movie|pelicula|serie|retro/], ['Variedades', /general|entertainment|entretenimiento|variety|de todo|^tv /]
]
const PELICULA = [
  ['Documentales', /documental/], ['Terror', /terror|horror/], ['Animación e infantil', /animacion|animation|infantil|anime|disney|pixar/],
  ['Western', /western|vaquero/], ['Ciencia ficción y fantasía', /ciencia ficcion|sci-?fi|fantasia/], ['Acción y aventura', /\baccion\b|aventura|action/],
  ['Comedia', /comedia|comedy/], ['Suspenso y policial', /suspenso|thriller|policial|crimen/]
]
const SERIE = [
  ['Infantil y anime', /infantil|anime|kids|coraje|mickey|melody|mario|tintin|bumpy|scooby|dragon ball|pato donald/],
  ['Telenovelas', /novela|betty|turca/], ['Retro', /retro|chespirito|chavo/]
]
const primera = (reglas, s) => (reglas.find(r => r[1].test(s)) || [])[0]

// Nombre de la serie, temporada y capitulo de un titulo de serie. Devuelve null si no se puede separar.
function serieInfo(x, gs, orden) {
  const t = String(x.t || '').replace(/\s*\((?:19|20)\d\d\)\s*$/, '').trim()
  const limpiar = n => n.replace(/[\s\-\u2013:]*(?:cap|capitulo|cap\u00edtulo|episodio|episode)\.?[\s\-\u2013:]*$/i, '').replace(/[\s\-\u2013:]+$/, '').trim()
  let m = /^(.+?)[\s\-\u2013:]*\bT(\d{1,2})\s*E(\d{1,3})\b/i.exec(t) || /^(.+?)[\s\-\u2013:]*\bS(\d{1,2})\s*E(\d{1,3})\b/i.exec(t) || /^(.+?)\s+(\d{1,2})x(\d{1,3})\b/i.exec(t)
  if (m && limpiar(m[1]).length >= 2) return { n: limpiar(m[1]), t: +m[2], e: +m[3] }
  m = /^(.+?)[\s\-\u2013:]*\b(?:cap|capitulo|cap\u00edtulo|episodio|episode)\.?\s*(\d{1,3})\b/i.exec(t)
  if (m && limpiar(m[1]).length >= 2) return { n: limpiar(m[1]), t: 1, e: +m[2] }
  if (gs && orden && gs.has(x.g) && !(x.f === 'hls' || x.f === 'ts') && !(x.y > 0)) { const e = (orden.get(x.g) || 0) + 1; orden.set(x.g, e); return { n: String(x.g).replace(/\s*[|]\s*/g, ' · ').trim(), t: 1, e } }
  return null
}

function categoria(x, anioActual = new Date().getFullYear()) {
  const g = plano(x.g), t = plano(x.t), s = g + ' ' + t
  const tp = tipo(x)
  if (tp === 'serie') return primera(SERIE, s) || 'Más series'
  if (tp === 'pelicula') {
    const gen = primera(PELICULA, s)
    if (gen) return gen
    // Romance y drama solo por el grupo o por la etiqueta entre paréntesis, no por palabras del título.
    if (/romance|romantic/.test(g) || /\([^)]*romance/.test(t)) return 'Romance'
    if (/drama/.test(g) || /\([^)]*drama/.test(t)) return 'Drama'
    const a = x.y || 0
    return a >= anioActual - 1 ? 'Estrenos' : a >= 2020 ? 'Años 2020' : a >= 2010 ? 'Años 2010' : a >= 2000 ? 'Años 2000' : a > 1900 ? 'Clásicos' : 'Más películas'
  }
  if (x.p === 'Chile') return 'Chile'
  return primera(VIVO, s) || 'Internacional'
}

function aplicar(datos, anioActual) {
  for (const x of datos) x.cat = categoria(x, anioActual)
  return datos
}

module.exports = { tipo, serieInfo, gruposSerie, categoria, aplicar }
