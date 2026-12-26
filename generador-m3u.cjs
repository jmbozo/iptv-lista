'use strict'
const Versiones = require('./versiones.js')
const Limites = require('./limites.cjs') // limites y ritmo de cada fuente de busqueda
const Portadas = require('./portadas.cjs') // carteles: lista > IMDb > miniatura de archive.org
let PORTADA = x => (x.tvg && x.tvg.logo) || '' // se reemplaza cada ronda por Portadas.completar(...).aplicar
const Canales = require('./canales.cjs') // identidad de canal y respaldos
const Cerebro = require('./cerebro.cjs') // memoria, aprendizaje de busquedas, autoajuste, prediccion y decisiones
let NEC = 1 // ampliacion de la busqueda segun la necesidad (1 a 2.5), la fija cada ronda
let COBERTURA_RESP = 1 // canales con 2 o mas copias sanas / canales (lo calcula el buscador de respaldos; decide cuanta validacion se dedica a respaldos)
let RETRO_INFO = null // lo que reportaron las apps (retro.cjs)
let RESPALDOS_INFO = null // resultado del buscador de respaldos en la ronda
let CANALES_INFO = null // resumen de respaldos de canales en vivo
let NUEVAS_RONDA = 0 // fuentes nuevas que dieron las busquedas en esta ronda
const Memoria = require('./memoria.cjs') // guarda la memoria del motor ocupando menos
const Urgente = require('./urgente.cjs') // otra copia al instante para la pelicula que se pega
const Livianas = require('./livianas.cjs') // copia de poco peso de las peliculas de Internet Archive
const Medidor = require('./medidor.cjs') // idioma real, peso y velocidad de las peliculas
const Reparto = require('./reparto.cjs') // cuanto prueba cada tipo
const Series = require('./series.cjs') // buscador de series
const Intel = require('./inteligencia.cjs') // salud por servidor, cuarentena, vecindario y autocorreccion
let SALUD = {} // salud de cada servidor, recalculada en cada ronda
// Generador automatico de listas M3U/M3U8 (Node 26, sin dependencias).
// Fuentes: listas publicas fijas, busqueda en GitHub, Internet Archive, fuentes
// no verificadas (descubiertas o en generador-fuentes.txt) y enlaces directos.
// Todo enlace se valida antes de publicarse. No evita credenciales ni controles.
const fs = require('node:fs')
const path = require('node:path')

const HOUR = 3600000
const now = Date.now()
process.chdir(__dirname)

const FILES = {
  state: 'generador-estado.json',
  out: 'lista.m3u',
  prev: 'lista-anterior.m3u',
  report: 'generador-informe.json',
  extra: 'generador-fuentes.txt',
  secret: 'generador-secretos.json'
}
const MAX_VALIDAR_BASE = (() => {
  const a = process.argv.find(x => x.startsWith('--max='))
  const n = a ? parseInt(a.split('=')[1], 10) : 120
  return Number.isFinite(n) && n > 0 ? n : 120
})()
let MAX_VALIDAR = MAX_VALIDAR_BASE // el cerebro lo escala segun la carga que decide cada ronda
const UA = 'GeneradorM3U/1.0 (Windows; Node ' + process.version + ')'
const UA_VLC = 'VLC/3.0.20 LibVLC/3.0.20'

const PRIORIDADES = (() => {
  const def = {
    regiones: ['Chile', 'Latinoamérica', 'España', 'Español', 'Norteamérica', 'Europa', 'Internacional'],
    gruposPelicula: 'movie|pel[ií]cula|cine|film',
    pesos: { latino: 4, espanol: 1, peliculaCanal: 3, subtitulos: 2, https: 1, anioActual: 6, anio1: 5, anio2: 4, anio3: 3, anio5: 2, anio10: 1, antiguo: -2 },
    cuotas: { tv: 0.28, peliculas: 0.42, series: 0.30 }
  }
  try {
    const j = JSON.parse(fs.readFileSync('prioridades.json', 'utf8'))
    return { ...def, ...j, pesos: { ...def.pesos, ...(j.pesos || {}) }, cuotas: { ...def.cuotas, ...(j.cuotas || {}) } }
  } catch { return def }
})()

// Enlaces senuelo (video fijo tipo "actualiza la app" que si es HLS valido): los reporta la pagina con motivo 'senuelo'.
function senuelosReportados(archivo) {
  try {
    const j = JSON.parse(fs.readFileSync(archivo || 'reportes.json', 'utf8'))
    const urls = new Set()
    for (const r of (j.reportes || [])) if (r && r.m === 'senuelo' && r.ok === false && /^https?:\/\//i.test(r.u || '')) urls.add(r.u)
    return [...urls]
  } catch { return [] }
}
const escRx = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const Titulos = require('./titulos.cjs')
const Fuentes = require('./fuentes.cjs')
const Vigia = require('./vigia.cjs')
// Exclusiones definidas por el usuario (generador-bloqueo.json): fuentes, grupos y titulos que no deben publicarse.
const BLOQUEO = (() => {
  try {
    const j = JSON.parse(fs.readFileSync('generador-bloqueo.json', 'utf8'))
    const rx = t => { try { return t ? new RegExp(t, 'i') : null } catch { return null } }
    let escr = null
    try { const e = (j.escrituras || []).filter(x => /^[A-Za-z_]+$/.test(x)); if (e.length) escr = new RegExp('[' + e.map(x => '\\p{Script=' + x + '}').join('') + ']', 'u') } catch {}
    return {
      fuentes: (j.fuentes || []).map(x => String(x).toLowerCase()).filter(Boolean),
      grupos: rx(j.grupos), titulos: rx(j.titulos), urls: rx([j.urls, ...senuelosReportados().map(escRx)].filter(Boolean).join('|')), escrituras: escr,
      paises: new Set((j.paises || []).map(x => String(x).toLowerCase()).filter(Boolean)),
      soloEspanol: !!j.soloEspanol,
      fuentesEs: (j.fuentesEspanol || []).map(x => String(x).toLowerCase()).filter(Boolean),
      paisesEs: new Set((j.paisesEspanol || []).map(x => String(x).toLowerCase())),
      // \b no conoce las tildes ("Espírito" pasaba por "esp"): se cambia por un borde de palabra que si las conoce.
      palabrasEs: (() => { const L = '[\\p{L}\\p{N}_]'; try { return new RegExp(j.palabrasEspanol.replace(/\\b/g, '(?:(?<!' + L + ')(?=' + L + ')|(?<=' + L + ')(?!' + L + '))'), 'iu') } catch { return rx(j.palabrasEspanol) } })()
    }
  } catch { return { fuentes: [], grupos: null, titulos: null, urls: null, escrituras: null, paises: new Set(), soloEspanol: false, fuentesEs: [], paisesEs: new Set(), palabrasEs: null } }
})()
const fuenteBloqueada = u => { const t = String(u || '').toLowerCase(); return !!t && BLOQUEO.fuentes.some(f => t.includes(f)) }
// Con soloEspanol: se queda solo lo hispano (por pais o region) o lo marcado como español/latino/subtitulado.
const noEspanol = (group, title, pais, region, fuente, url) => {
  if (!BLOQUEO.soloEspanol) return false
  const fu = String(fuente || '').toLowerCase()
  if (!(pais && BLOQUEO.paisesEs.has(String(pais).toLowerCase())) && Titulos.esPortugues(title)) return true
  if (fu && BLOQUEO.fuentesEs.some(f => fu.includes(f))) return false
  if (pais && BLOQUEO.paisesEs.has(String(pais).toLowerCase())) return false
  // La region 'Latinoamerica' incluye Brasil: solo se usa cuando el pais es desconocido.
  if (!pais && /chile|latinoam|espa[nñ]a|espa[nñ]ol/i.test(String(region || ''))) return false
  if (Titulos.grupoPortugues(group) && !/[ñ¿¡]|(?:^|\s)(?:el|los|las|del|y)\s/i.test(String(title || ''))) return true
  // En un archivo de video, "television" sin tilde es ingles ("Classic Television"): no prueba que este en español.
  const texto = String(title || '') + ' ' + String(group || '')
  return !(BLOQUEO.palabrasEs && BLOQUEO.palabrasEs.test(/\.(?:mp4|mkv|webm|m4v|mov|avi)(?:$|\?)/i.test(String(url || '')) ? texto.replace(/\btelevision\b/gi, ' ') : texto))
}
const bloqueado = (group, title, fuente, pais, url, region) =>
  noEspanol(group, title, pais, region, fuente, url) || fuenteBloqueada(fuente) || !!(url && BLOQUEO.urls && BLOQUEO.urls.test(String(url))) || !!(BLOQUEO.grupos && BLOQUEO.grupos.test(String(group || ''))) || !!(BLOQUEO.titulos && BLOQUEO.titulos.test(String(title || ''))) ||
  !!(BLOQUEO.escrituras && BLOQUEO.escrituras.test(String(title || '') + ' ' + String(group || ''))) || !!(pais && BLOQUEO.paises.has(String(pais).toLowerCase()))

const LIMITES = {
  concurrencia: 48, maxFeeds: 6000, maxItems: 50000, feedsPorRonda: 40, feedsPool: 10,
  githubConsultas: 10, githubRepos: 20, githubArchivos: 10, githubNuevas: 150,
  apiNuevas: 5000, seedsCap: 1000, ...(PRIORIDADES.limites || {})
}
const CONCURRENCIA = LIMITES.concurrencia
const MAX_FEEDS = LIMITES.maxFeeds
const MAX_ITEMS = LIMITES.maxItems

const REGIONALES = [
  ...['EC','PY','BO','CR','DO','VE','ES'].map(cc => ({
    url: 'https://www.m3u.cl/lista/' + cc + '.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 120, confianza: 2
  })),
  ...['cl','ar','pe','mx','co'].map(cc => ({
    url: 'https://raw.githubusercontent.com/iptv-org/iptv/master/streams/' + cc + '.m3u',
    origen: 'iptv-org', grupo: 'TV', cap: 220, confianza: 2
  }))
]
const FIXED_FEEDS = [
  ...REGIONALES,
  { url: 'https://iptv-org.github.io/iptv/countries/cl.m3u', origen: 'iptv-org', grupo: 'TV', cap: 220, confianza: 2 },
  { url: 'https://broadcastatlas.com/official.m3u', origen: 'broadcastatlas', grupo: 'TV', cap: 160, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/movies.m3u', origen: 'iptv-org', grupo: 'Películas', cap: 300, confianza: 2 },
  { url: 'https://www.tdtchannels.com/lists/tv.m3u8', origen: 'tdtchannels', grupo: 'TV', cap: 220, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/CL.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 160, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/AR.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 120, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/MX.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 120, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/PE.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 100, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/CO.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 100, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/total.m3u', origen: 'm3u.cl', grupo: 'TV', cap: 400, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/peliculas.m3u', origen: 'm3u.cl', grupo: 'Películas', cap: 300, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/series.m3u', origen: 'm3u.cl', grupo: 'Series', cap: 300, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/deportes.m3u', origen: 'm3u.cl', grupo: 'Deportes', cap: 100, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/musica.m3u', origen: 'm3u.cl', grupo: 'Música', cap: 80, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/religiosos.m3u', origen: 'm3u.cl', grupo: 'Religiosos', cap: 60, confianza: 2 },
  { url: 'https://www.m3u.cl/lista/infantil.m3u', origen: 'm3u.cl', grupo: 'Infantil', cap: 80, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/regions/latam.m3u', origen: 'iptv-org', grupo: 'TV', cap: 300, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/languages/spa.m3u', origen: 'iptv-org', grupo: 'TV', cap: 800, confianza: 2 },
  { url: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8', origen: 'free-tv', grupo: 'TV', cap: 200, confianza: 2 }, // directorio abierto de canales gratuitos, ordenado por pais (otra fuente distinta de iptv-org)
  { url: 'https://iptv-org.github.io/iptv/countries/uy.m3u', origen: 'iptv-org', grupo: 'TV', cap: 80, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/do.m3u', origen: 'iptv-org', grupo: 'TV', cap: 80, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/ec.m3u', origen: 'iptv-org', grupo: 'TV', cap: 80, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/gt.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/hn.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/sv.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/bo.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/cr.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/pa.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/py.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/ve.m3u', origen: 'iptv-org', grupo: 'TV', cap: 80, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/es.m3u', origen: 'iptv-org', grupo: 'TV', cap: 160, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/news.m3u', origen: 'iptv-org', grupo: 'Noticias', cap: 220, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/sports.m3u', origen: 'iptv-org', grupo: 'Deportes', cap: 220, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/music.m3u', origen: 'iptv-org', grupo: 'Música', cap: 160, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/kids.m3u', origen: 'iptv-org', grupo: 'Infantil', cap: 160, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/documentary.m3u', origen: 'iptv-org', grupo: 'Documentales', cap: 250, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/comedy.m3u', origen: 'iptv-org', grupo: 'TV', cap: 200, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/family.m3u', origen: 'iptv-org', grupo: 'Infantil', cap: 120, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/religious.m3u', origen: 'iptv-org', grupo: 'Religiosos', cap: 150, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/regions/hispam.m3u', origen: 'iptv-org', grupo: 'TV', cap: 600, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/regions/lac.m3u', origen: 'iptv-org', grupo: 'TV', cap: 600, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/cu.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/culture.m3u', origen: 'iptv-org', grupo: 'TV', cap: 150, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/science.m3u', origen: 'iptv-org', grupo: 'Documentales', cap: 40, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/travel.m3u', origen: 'iptv-org', grupo: 'TV', cap: 40, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/weather.m3u', origen: 'iptv-org', grupo: 'TV', cap: 40, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/animation.m3u', origen: 'iptv-org', grupo: 'Infantil', cap: 150, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/relax.m3u', origen: 'iptv-org', grupo: 'TV', cap: 40, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/outdoor.m3u', origen: 'iptv-org', grupo: 'TV', cap: 40, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/education.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/lifestyle.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/business.m3u', origen: 'iptv-org', grupo: 'TV', cap: 40, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/auto.m3u', origen: 'iptv-org', grupo: 'TV', cap: 40, confianza: 2 },
  { url: 'https://www.apsattv.com/rakuten_es.m3u', origen: 'apsattv', grupo: 'Películas', cap: 150, confianza: 2 },
  { url: 'https://www.apsattv.com/cineverse.m3u', origen: 'apsattv', grupo: 'Películas', cap: 100, confianza: 2 },
  { url: 'https://www.apsattv.com/xumo.m3u', origen: 'apsattv', grupo: 'TV', cap: 150, confianza: 2 },
  { url: 'https://www.apsattv.com/localnow.m3u', origen: 'apsattv', grupo: 'TV', cap: 150, confianza: 2 },
  { url: 'https://www.apsattv.com/whaletvplus_all.m3u', origen: 'apsattv', grupo: 'TV', cap: 100, confianza: 2 },
  { url: 'https://www.apsattv.com/tclplus.m3u', origen: 'apsattv', grupo: 'TV', cap: 80, confianza: 2 },
  { url: 'https://www.apsattv.com/vizio.m3u', origen: 'apsattv', grupo: 'TV', cap: 80, confianza: 2 },
  { url: 'https://www.apsattv.com/firetv.m3u', origen: 'apsattv', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/tubi_all.m3u', origen: 'fast-vod', grupo: 'Películas', cap: 200, confianza: 2 },
  { url: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_all.m3u', origen: 'fast-vod', grupo: 'Películas', cap: 300, confianza: 2 },
  { url: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_all.m3u', origen: 'fast-vod', grupo: 'TV', cap: 300, confianza: 2 },
  { url: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_all.m3u', origen: 'fast-vod', grupo: 'TV', cap: 300, confianza: 2 },
  { url: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/roku_all.m3u', origen: 'fast-vod', grupo: 'TV', cap: 200, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/series.m3u', origen: 'iptv-org', grupo: 'Series', cap: 300, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/classic.m3u', origen: 'iptv-org', grupo: 'Películas', cap: 150, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/entertainment.m3u', origen: 'iptv-org', grupo: 'TV', cap: 200, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/mx.m3u', origen: 'iptv-org', grupo: 'TV', cap: 120, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/ar.m3u', origen: 'iptv-org', grupo: 'TV', cap: 120, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/co.m3u', origen: 'iptv-org', grupo: 'TV', cap: 100, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/pe.m3u', origen: 'iptv-org', grupo: 'TV', cap: 100, confianza: 2 },
  // Ampliación: solo señales gratuitas y públicas
  { url: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8', origen: 'iptv-org', grupo: 'TV', cap: 800, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/ni.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/pr.m3u', origen: 'iptv-org', grupo: 'TV', cap: 60, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/countries/gq.m3u', origen: 'iptv-org', grupo: 'TV', cap: 20, confianza: 2 }
]
const QUERIES = [
  'm3u playlist in:name,description pushed:>2025-06-01',
  '"public domain" m3u movies in:name,description,readme',
  'iptv m3u8 playlist in:name,description pushed:>2025-06-01',
  'series m3u public domain in:name,description,readme',
  'free tv m3u latino in:name,description',
  'canales chile m3u in:name,description,readme',
  'listas m3u canales abiertos in:name,description,readme',
  'iptv chile m3u in:name,description',
  'tv en vivo m3u8 lista in:name,description pushed:>2025-01-01',
  'vod peliculas m3u publico in:name,description,readme',
  'radios tv streaming m3u in:name,description',
  'public domain films m3u archive in:name,description,readme',
  'canales espanoles m3u in:name,description,readme',
  'canales latinos m3u in:name,description,readme',
  'canales mexicanos m3u in:name,description,readme',
  'canales argentinos m3u in:name,description,readme',
  'canales colombianos peruanos m3u in:name,description,readme',
  'television hispana m3u8 lista in:name,description',
  'peliculas en espanol m3u in:name,description,readme',
  'canales chilenos m3u in:name,description,readme',
  'canales peruanos m3u in:name,description,readme',
  'canales uruguayos m3u in:name,description,readme',
  'canales paraguayos m3u in:name,description,readme',
  'canales bolivianos m3u in:name,description,readme',
  'canales ecuatorianos m3u in:name,description,readme',
  'canales venezolanos m3u in:name,description,readme',
  'canales centroamericanos m3u in:name,description,readme',
  'canales dominicanos m3u in:name,description,readme',
  'canales costarricenses m3u in:name,description,readme',
  'canales panamenos m3u in:name,description,readme',
  'canales guatemaltecos m3u in:name,description,readme',
  'canales salvadorenos m3u in:name,description,readme',
  'canales hondurenos m3u in:name,description,readme',
  'canales cubanos m3u in:name,description,readme',
  'canales puertorriquenos m3u in:name,description,readme',
  'iptv latam m3u8 in:name,description,readme pushed:>2025-06-01',
  'series latino m3u in:name,description,readme',
  'peliculas latino m3u8 in:name,description,readme pushed:>2025-01-01',
  'cine en espanol m3u in:name,description,readme',
  'deportes en vivo m3u espanol in:name,description,readme',
  'canales infantiles espanol m3u in:name,description,readme',
  'noticias latinoamerica m3u8 in:name,description,readme',
  'tdt canales espana m3u8 in:name,description,readme',
  '24/7 channels m3u in:name,description,readme',
  'canales 24/7 m3u in:name,description,readme',
  'canales 24 horas series caricaturas m3u in:name,description,readme',
  'pluto tv fast channels m3u in:name,description,readme',
  'fast channels playlist m3u8 in:name,description,readme',
  'simpsons 24/7 m3u in:name,description,readme',
  'cartoon 24/7 m3u8 in:name,description,readme',
  'canales tematicos 24/7 m3u in:name,description,readme',
  'anime 24/7 m3u in:name,description,readme',
  'peliculas 24/7 m3u8 in:name,description,readme',
  'canales venezolanos m3u in:name,description,readme',
  'canales ecuatorianos bolivianos m3u in:name,description,readme',
  'canales uruguayos paraguayos m3u in:name,description,readme',
  'canales dominicanos cubanos m3u in:name,description,readme',
  'canales centroamerica m3u in:name,description,readme',
  'lista iptv gratis espanol m3u in:name,description pushed:>2025-01-01',
  'iptv espana canales m3u in:name,description,readme',
  'series espanol m3u in:name,description,readme',
  'cine latino m3u in:name,description,readme',
  'deportes espanol m3u in:name,description,readme',
  'noticias espanol m3u in:name,description,readme',
  'infantil espanol m3u in:name,description,readme',
  'm3u8 en vivo espanol in:name,description',
  'playlist iptv latinoamerica in:name,description,readme',
  'peliculas 2026 m3u in:name,description,readme',
  'estrenos 2026 m3u in:name,description',
  'novedades cine m3u in:name,description,readme',
  'new movies 2026 m3u8 in:name,description,readme',
  'peliculas recientes m3u8 in:name,description',
  'canales anime m3u in:name,description,readme',
  'canales documentales m3u in:name,description,readme',
  'canales novelas m3u in:name,description,readme',
  'canales deportes latino m3u in:name,description,readme',
  'canales noticias latino m3u in:name,description,readme',
  'radio tv espanol m3u in:name,description,readme',
  'tv abierta latinoamerica m3u in:name,description,readme',
  'canales culturales m3u espanol in:name,description,readme'
]
// Busqueda dedicada a peliculas (prioridad maxima): cada ejecucion revisa varias consultas y agrega todas las listas halladas como 'Películas'.
const PELI_QUERIES = [ // peliculas y series: el cerebro elige las que mas rinden
  'series latino m3u in:name,description,readme',
  'series en español m3u in:name,description,readme',
  'series completas m3u8 in:name,description,readme',
  'series castellano m3u in:name,description,readme',
  'series temporadas capitulos m3u in:name,description,readme',
  'series archive.org m3u in:name,description,readme',
  'telenovelas m3u in:name,description,readme',
  'novelas latinas m3u8 in:name,description,readme',
  'anime latino m3u in:name,description,readme',
  'anime castellano m3u8 in:name,description,readme',
  'caricaturas latino m3u in:name,description,readme',
  'series retro latino m3u in:name,description,readme',
  'series infantiles m3u in:name,description,readme',
  'miniseries español m3u in:name,description,readme',
  'peliculas latino m3u in:name,description,readme',
  'peliculas completas m3u8 in:name,description,readme',
  'movies vod m3u in:name,description,readme pushed:>2025-06-01',
  'cine gratis m3u8 peliculas en español in:name,description,readme',
  'vod peliculas series m3u8 xtream in:name,description,readme',
  'películas estreno 2026 lista m3u in:name,description,readme',
  'peliculas en espanol m3u in:name,description,readme',
  'peliculas 2026 m3u in:name,description,readme',
  'peliculas 2025 m3u8 in:name,description,readme',
  'cine latino m3u in:name,description,readme',
  'estrenos cine m3u in:name,description,readme',
  'movies spanish latino m3u in:name,description,readme',
  'movies m3u8 playlist vod in:name,description pushed:>2025-01-01',
  'peliculas dobladas m3u in:name,description,readme',
  'peliculas subtituladas m3u in:name,description,readme',
  'cuevana pelisplus peliculas m3u in:name,description,readme',
  'peliculas hd m3u8 lista in:name,description,readme',
  'pelis m3u in:name,description',
  'cartelera peliculas m3u in:name,description,readme',
  'peliculas clasicas m3u in:name,description,readme',
  'peliculas infantiles animadas m3u in:name,description,readme',
  'peliculas terror accion comedia m3u in:name,description,readme',
  'peliculas 2024 m3u in:name,description,readme',
  'peliculas 2023 m3u in:name,description,readme',
  'estrenos 2026 peliculas latino in:name,description,readme',
  'peliculas ciencia ficcion m3u in:name,description,readme',
  'peliculas romance drama m3u in:name,description,readme',
  'peliculas animacion familia m3u in:name,description,readme',
  'peliculas en castellano m3u in:name,description,readme',
  'movies spanish subtitles m3u8 in:name,description,readme',
  'pelis gratis lista m3u8 in:name,description,readme',
  'vod latino m3u8 in:name,description,readme pushed:>2025-09-01'
]
const CODE_QUERIES = [
  'extension:m3u "archive.org/download" "temporada"',
  'extension:m3u "archive.org/download" "capitulo"',
  'extension:m3u8 "archive.org/download" "latino"',
  'extension:m3u "archive.org/download" "S01E01"',
  'extension:m3u "archive.org/download" "1x01"',
  'extension:m3u "telenovela" "capitulo" "mp4"',
  'extension:m3u "serie completa" "latino"',
  'extension:m3u "T1 E1" "latino"',
  'extension:m3u "español latino" "castellano"',
  'extension:m3u8 "latino" "subtitulado"',
  'extension:m3u "series" "castellano" "latino"',
  'extension:m3u "peliculas" "latino" "ingles"',
  'extension:m3u movies',
  'extension:m3u series',
  'extension:m3u8 movies',
  'extension:m3u peliculas',
  'extension:m3u8 "tvg-language" "Spanish"',
  'extension:m3u "group-title" "Peliculas" "Latino"',
  'extension:m3u8 "tvg-country" "MX"',
  'extension:m3u "series" "temporada" "latino"',
  'extension:m3u8 "cine" "HD" "espanol"',
  'extension:m3u "Colombia" "TV" "HD"',
  'extension:m3u "Argentina" "TV" "HD"',
  'extension:m3u8 "Chile" "TV" "HD"',
  'extension:m3u8 "Peru" "TV" "HD"',
  'extension:m3u8 "Venezuela" "TV"',
  'extension:m3u "24/7" "latino"',
  'extension:m3u8 "24/7" "espanol"',
  'extension:m3u "24/7" "serie"',
  'extension:m3u8 "24/7" "caricaturas"',
  'extension:m3u "24/7" "peliculas"',
  'extension:m3u8 "24/7" "anime"',
  'extension:m3u "Los Simpson"',
  'extension:m3u8 "Chespirito"',
  'extension:m3u "Bob Esponja"',
  'extension:m3u8 "Mr Bean"',
  'extension:m3u canales',
  'extension:m3u8 en vivo',
  'extension:m3u latino',
  'extension:m3u deportes',
  'extension:m3u noticias',
  'extension:m3u infantil',
  'extension:m3u estrenos',
  'extension:m3u8 cine',
  'extension:m3u deportes en vivo',
  'extension:m3u noticias',
  'extension:m3u infantil',
  'extension:m3u documentales',
  'extension:m3u anime',
  'extension:m3u novelas',
  'extension:m3u radio',
  'extension:m3u cultura',
  'extension:m3u8 latino',
  'extension:m3u canales chilenos',
  'extension:m3u "HBO" "Cinemax" "latino"',
  'extension:m3u8 "Warner" "AMC" "Star" "cine"',
  'extension:m3u "TNT" "Space" "Studio Universal"',
  'extension:m3u8 "Cine Latino" "Cine Canal"',
  'extension:m3u8 "tvg-id" ".cl" "Chile"',
  'extension:m3u "TVN" "Mega" "Chilevision" "Canal 13"',
  'extension:m3u8 "Mexico" "Azteca" "Canal 5"',
  'extension:m3u "Espana" "La 1" "Antena 3" "Telecinco"',
  'extension:m3u8 "Uruguay" "TV" "HD"',
  'extension:m3u8 "Ecuador" "TV" "HD"',
  'extension:m3u "Bolivia" "TV" "HD"',
  'extension:m3u8 "Pluto" "latino"',
  'extension:m3u "Disney" "Nickelodeon" "Cartoon" "latino"',
  'extension:m3u8 "ESPN" "Fox Sports" "latino"',
  'extension:m3u "peliculas" "2026"',
  'extension:m3u8 "peliculas" "2025" "latino"',
  'extension:m3u "serie" "T01" "E01"',
  'extension:m3u8 "temporada" "capitulo"',
  'extension:m3u "tvg-logo" "pelicula" "mp4"'
]
const SEEDS = [
  'https://iptv-org.github.io/iptv/PLAYLISTS.md',
  'https://www.m3u.cl/',
  'https://www.tdtchannels.com/lists/',
  'https://www.apsattv.com/streams.html',
  'https://www.wirelesshack.org/best-free-m3u-playlist-urls.html',
  'https://www.androidsis.com/descargar-listas-m3u/',
  'https://doubo.tv/en/lists/',
  'https://iptv-search.com/',
  'https://www.free-codecs.com/app/iptv-finder/playlist/',
  'https://channelpeek.com/browse',
  'https://tubez.org/guide',
  'https://iptvplayerhq.com/'
]
const PAISES = {
  cl: 'Chile', ar: 'Argentina', bo: 'Bolivia', br: 'Brasil', co: 'Colombia', cr: 'Costa Rica',
  cu: 'Cuba', do: 'República Dominicana', ec: 'Ecuador', sv: 'El Salvador', gt: 'Guatemala',
  hn: 'Honduras', mx: 'México', ni: 'Nicaragua', pa: 'Panamá', py: 'Paraguay', pe: 'Perú',
  pr: 'Puerto Rico', uy: 'Uruguay', ve: 'Venezuela', es: 'España', us: 'Estados Unidos',
  ca: 'Canadá', gb: 'Reino Unido', uk: 'Reino Unido', fr: 'Francia', de: 'Alemania',
  it: 'Italia', pt: 'Portugal', nl: 'Países Bajos', be: 'Bélgica', ch: 'Suiza', at: 'Austria',
  se: 'Suecia', no: 'Noruega', dk: 'Dinamarca', fi: 'Finlandia', pl: 'Polonia', ro: 'Rumania',
  gr: 'Grecia', ie: 'Irlanda', cz: 'Chequia', hu: 'Hungría', ru: 'Rusia', ua: 'Ucrania',
  tr: 'Turquía', au: 'Australia', nz: 'Nueva Zelanda', jp: 'Japón', kr: 'Corea del Sur',
  cn: 'China', in: 'India', id: 'Indonesia', ph: 'Filipinas', th: 'Tailandia', il: 'Israel',
  ma: 'Marruecos', eg: 'Egipto', za: 'Sudáfrica', ng: 'Nigeria'
}
const LATAM = new Set(['ar', 'bo', 'br', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'sv', 'gt', 'hn', 'mx', 'ni', 'pa', 'py', 'pe', 'pr', 'uy', 've'])
const EUROPA = new Set(['es', 'gb', 'uk', 'fr', 'de', 'it', 'pt', 'nl', 'be', 'ch', 'at', 'se', 'no', 'dk', 'fi', 'pl', 'ro', 'gr', 'ie', 'cz', 'hu', 'ru', 'ua', 'tr'])
const REGION_ORDEN = PRIORIDADES.regiones

const GRUPO_DE = {
  movies: 'Películas', series: 'Series', sports: 'Deportes', news: 'Noticias', music: 'Música',
  kids: 'Infantil', documentary: 'Documentales', comedy: 'Comedia', entertainment: 'Entretenimiento',
  general: 'TV', religious: 'Religiosos', culture: 'TV', lifestyle: 'TV', education: 'Educación',
  family: 'Infantil', classic: 'Series', auto: 'TV', science: 'Documentales', weather: 'TV',
  legislative: 'TV', business: 'TV', shop: 'TV', outdoor: 'TV', travel: 'TV', undefined: 'TV'
}

function regionDe(code, group) {
  if (code === 'cl') return 'Chile'
  if (LATAM.has(code)) return 'Latinoamérica'
  if (code === 'es') return 'España'
  if (code === 'us' || code === 'ca') return 'Norteamérica'
  if (EUROPA.has(code)) return 'Europa'
  if (!code && /espa/i.test(group || '')) return 'Español'
  return 'Internacional'
}

function inferirGeo(tvgId, feedUrl, group) {
  let code = ''
  const m = String(tvgId || '').match(/\.([a-zA-Z]{2})(?:@|$)/)
  if (m) code = m[1].toLowerCase()
  if (!code) {
    const f = String(feedUrl || '').match(/\/(?:countries|streams)\/([a-z]{2})\.m3u/i)
    if (f) code = f[1].toLowerCase()
  }
  if (!code) {
    const f = String(feedUrl || '').match(/\/lista\/([a-z]{2})\.m3u/i)
    if (f) code = f[1].toLowerCase()
  }
  if (!code && /tdtchannels/i.test(String(feedUrl || ''))) code = 'es'
  if (!code) {
    const f = String(feedUrl || '').match(/rakuten_([a-z]{2})\.m3u/i)
    if (f) code = f[1].toLowerCase()
  }
  if (code && !PAISES[code] && !LATAM.has(code) && !EUROPA.has(code)) code = code
  return {
    code,
    pais: PAISES[code] || (code ? code.toUpperCase() : ''),
    region: regionDe(code, group)
  }
}

function asegurarGeo(x) {
  if (!x.region) {
    const g = inferirGeo(x.tvg && x.tvg.id, x.fuente, x.group)
    x.pais = g.code
    x.paisNombre = g.pais
    x.region = g.region
  }
  return x
}

const regionIdx = r => { const i = REGION_ORDEN.indexOf(r); return i < 0 ? REGION_ORDEN.length : i }
const clean = x => String(x ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)
const attr = x => clean(x).replace(/"/g, "'")
const key = x => clean(x).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]/g, '')
const baseTitulo = t => key(String(t || '')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .replace(/[✪★☆]/g, ' ')
  .replace(/\b(HD|FHD|UHD|SD|4K|1080[pi]?|720[pi]?|576[pi]?|480[pi]?|chile|mexico|argentina|peru|colombia|latinoamerica|latam|espana|internacional|international|opc\.?\s*\d+|opcion\s*\d+|backup|respaldo|alternativo|mirror|hevc|h\.?26[45]|dual|multi)\b/gi, ' '))
const episode = t => {
  const m = clean(t).match(/^(.+?)\s*[-._ ]*s(\d{1,2})e(\d{1,3})\b/i)
  return m ? { name: m[1].trim(), s: +m[2], e: +m[3] } : null
}
const extOf = u => {
  try {
    const m = new URL(u).pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/)
    return m ? m[1] : ''
  } catch { return '' }
}
const normUrl = u => { try { const x = new URL(u); x.hash = ''; return x.href } catch { return u } }

function save(file, data) {
  fs.writeFileSync(file + '.tmp', data)
  fs.renameSync(file + '.tmp', file)
}

async function pool(list, count, work) {
  const todo = list.slice()
  await Promise.all(Array.from({ length: Math.min(count, todo.length) }, async () => {
    while (todo.length) await work(todo.shift())
  }))
}

async function readLimited(res, max) {
  if (!res.body) return Buffer.alloc(0)
  const chunks = []
  let n = 0
  const reader = res.body.getReader()
  try {
    while (n < max) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(Buffer.from(value))
      n += value.length
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  return Buffer.concat(chunks).subarray(0, max)
}

async function request(url, { headers = {}, signal, redirects = 5 } = {}) {
  let u = new URL(url)
  for (let i = 0; i <= redirects; i++) {
    if (!/^https?:$/.test(u.protocol)) throw new Error('Protocolo no permitido')
    const r = await fetch(u.href, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': UA, accept: '*/*', 'accept-language': 'es-CL,es;q=0.9,en;q=0.8', 'cache-control': 'no-cache', ...headers }
    })
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location')
      if (r.body) await r.body.cancel().catch(() => {})
      if (!loc) throw new Error('Redireccion sin destino')
      u = new URL(loc, u.href)
      continue
    }
    return { r, url: u.href }
  }
  throw new Error('Demasiadas redirecciones')
}

function httpError(status, headers) {
  const e = new Error('HTTP ' + status)
  e.status = status
  if (headers && headers.get) { // pistas de limite que informa la fuente
    const ra = Number(headers.get('retry-after')), rs = Number(headers.get('x-ratelimit-reset')), rem = headers.get('x-ratelimit-remaining')
    if (ra > 0) e.retryAfter = ra
    if (rs > 0) e.resetEpoch = rs
    if (rem !== null && rem !== undefined && rem !== '' && Number(rem) === 0) e.restantes = 0
  }
  return e
}

async function getText(url, timeout = 15000, headers = {}) {
  const signal = AbortSignal.timeout(timeout)
  let res = await request(url, { signal, headers })
  if (res.r.status === 401 || res.r.status === 403) {
    if (res.r.body) await res.r.body.cancel().catch(() => {})
    res = await request(url, { signal, headers: { ...headers, 'user-agent': UA_VLC } })
  }
  const { r } = res
  if (!r.ok) {
    if (r.body) await r.body.cancel().catch(() => {})
    throw httpError(r.status, r.headers)
  }
  const ct = (r.headers.get('content-type') || '').toLowerCase()
  if (ct.includes('text/html')) {
    await r.body.cancel().catch(() => {})
    throw new Error('Respuesta HTML')
  }
  const buf = await readLimited(r, 5000000)
  const txt = buf.toString('utf8')
  if (/^\s*<(!doctype|html)/i.test(txt)) throw new Error('Respuesta HTML')
  return txt
}

// Consultas al buscador de IMDb de la ronda: Portadas y Años comparten las respuestas (una consulta por titulo). Un limite (429/403) se informa igual a ambos.
const IMDB_MEMO = new Map()
// TMDB: la clave es personal y nunca va en el repositorio. Se lee de TMDB_TOKEN o de tmdb.txt en la carpeta que contiene al clon; sin clave, el motor sigue con las demas fuentes.
const TMDB = (() => { try { return (process.env.TMDB_TOKEN || fs.readFileSync(path.join(__dirname, '..', 'tmdb.txt'), 'utf8')).trim() } catch { return '' } })()
async function consultarTmdb(tipo, q) {
  const r = await fetch('https://api.themoviedb.org/3/search/' + tipo + '?include_adult=false&language=es-MX&query=' + encodeURIComponent(q), { signal: AbortSignal.timeout(9000), headers: { authorization: 'Bearer ' + TMDB, accept: 'application/json' } })
  if (!r.ok) throw httpError(r.status, r.headers)
  return r.json()
}
async function listaTmdb(ruta) {
  const r = await fetch('https://api.themoviedb.org/3/' + ruta, { signal: AbortSignal.timeout(9000), headers: { authorization: 'Bearer ' + TMDB, accept: 'application/json' } })
  if (!r.ok) throw httpError(r.status, r.headers)
  return r.json()
}
// Wikidata: titulos en español con su codigo de IMDb (consulta por lotes).
async function consultarWikidata(q) {
  const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'IPTV-lista/1.0 (uso personal)', accept: 'application/sparql-results+json', 'content-type': 'application/x-www-form-urlencoded' }, body: 'query=' + encodeURIComponent(q) })
  if (!r.ok) throw httpError(r.status, r.headers)
  return r.json()
}
function imdbRonda(u) {
  if (IMDB_MEMO.has(u)) return IMDB_MEMO.get(u)
  const p = (async () => { try { return await getJson(u, { 'user-agent': 'Mozilla/5.0' }) } catch (e) { const m = /\b(429|403)\b/.exec(String(e && e.message)); if (m) { const er = new Error('limite'); er.status = +m[1]; throw er } throw e } })()
  if (IMDB_MEMO.size > 3000) IMDB_MEMO.clear()
  IMDB_MEMO.set(u, p)
  p.catch(() => IMDB_MEMO.delete(u))
  return p
}

let LIM = null // registro de limites por fuente (state.limites), se asigna al iniciar la ronda
async function getJson(url, headers = {}, timeout = 18000) {
  const f = LIM ? Limites.fuenteDe(url) : null
  // Fuente en espera por un limite: no se le consulta (ahorra la consulta y evita agravar el limite).
  if (f && !Limites.libre(LIM, f, now)) { const e = new Error('limite en espera'); e.status = 429; e.espera = true; throw e }
  try {
    const j = JSON.parse(await getText(url, timeout, { accept: 'application/vnd.github+json, application/json', ...headers }))
    if (f) Limites.exito(LIM, f, now)
    return j
  } catch (e) {
    if (f && Limites.esLimite(e) && !e.espera) Limites.limite(LIM, f, now, e)
    throw e
  }
}

async function getRawText(url, timeout = 20000, max = 3000000) {
  const signal = AbortSignal.timeout(timeout)
  const { r } = await request(url, { signal, headers: { accept: 'text/html, text/plain, */*' } })
  if (!r.ok) {
    if (r.body) await r.body.cancel().catch(() => {})
    throw httpError(r.status)
  }
  return (await readLimited(r, max)).toString('utf8')
}

const ORIGEN_WEB = 'https://jmbozo.github.io'
const corsPermite = v => v === '*' || v === ORIGEN_WEB

async function getBytes(url, range, timeout = 14000, max = 512, conOrigen = false) {
  const signal = AbortSignal.timeout(timeout)
  const headers = range ? { range } : {}
  if (conOrigen) headers.origin = ORIGEN_WEB
  let res = await request(url, { signal, headers })
  if ((res.r.status === 401 || res.r.status === 403) && range) {
    if (res.r.body) await res.r.body.cancel().catch(() => {})
    res = await request(url, { signal, headers: { 'user-agent': UA_VLC } })
  }
  const { r } = res
  if (!r.ok && r.status !== 206) {
    if (r.body) await r.body.cancel().catch(() => {})
    throw httpError(r.status)
  }
  const ct = (r.headers.get('content-type') || '').toLowerCase()
  const body = await readLimited(r, max)
  return { status: r.status, body, ct, cors: corsPermite(r.headers.get('access-control-allow-origin')) }
}

function isHtml(body, ct) {
  if (ct.includes('text/html')) return true
  const s = body.subarray(0, 64).toString('utf8').trimStart().toLowerCase()
  return s.startsWith('<!doctype html') || s.startsWith('<html') || s.startsWith('<head') || s.startsWith('<?xml')
}

function firstUri(txt) {
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    return line
  }
  return null
}

function reasonOf(e) {
  if (e && e.status === 451) return 'geobloqueado'
  if (e && (e.status === 401 || e.status === 403)) return 'requiere_credenciales'
  if (e && (e.status === 404 || e.status === 410)) return 'no_encontrado'
  if (e && e.status === 429) return 'limite'
  if (e && (e.name === 'TimeoutError' || /timeout|abort/i.test(e.message || ''))) return 'tiempo_agotado'
  if (/HTML/i.test(e && e.message || '')) return 'respuesta_html'
  if (/DRM/i.test(e && e.message || '')) return 'drm'
  if (/No es HLS|HLS sin|Sin firma|TS inv|EBML|formato/i.test(e && e.message || '')) return 'formato_invalido'
  return 'sin_respuesta'
}

// Descarga el segmento completo (tope 1 MB) y rechaza los vacios o cortados a mitad: son los que "arrancan" y luego se cortan.
const SEG_MIN = 2000
async function segmentoCompleto(url) {
  let b
  try { b = await getBytes(url, null, 14000, 1048576, true) } catch (e) {
    if (e && (e.status || e.name === 'TimeoutError')) throw e
    throw new Error('Segmento truncado (formato)')
  }
  if (isHtml(b.body, b.ct)) throw new Error('Segmento HTML o vacio')
  if (b.body.length < SEG_MIN) throw new Error('Segmento vacio o muy corto (formato)')
  return b
}

// Codecs de un segmento MPEG-TS (tabla PMT). Devuelve { video, h264, audio } o null si no es TS / no trae PMT.
const TS_TIPOS = { 0x01: 'mpeg1v', 0x02: 'mpeg2v', 0x1b: 'h264', 0x24: 'hevc', 0x10: 'mpeg4v', 0x03: 'mpeg1a', 0x04: 'mpeg2a', 0x0f: 'aac', 0x11: 'aac', 0x81: 'ac3', 0x87: 'eac3' }
// Cuadros de video H.264 de un segmento TS: un flujo conforme empieza cada segmento en un cuadro IDR (NAL 5). Los que solo traen
// cuadros intermedios (refresco intra con SEI) no los puede decodificar un navegador, aunque VLC si.
// Solo cuenta bytes del PID de video (PAT -> PMT -> stream_type 0x1b): en bruto aparecian falsos IDR dentro de otros paquetes.
function videoPidTS(buf) {
  let pmt = -1
  const lim = Math.min(buf.length, 188 * 400)
  for (let i = 0; i + 188 <= lim; i += 188) {
    if (buf[i] !== 0x47) return -1
    const pid = ((buf[i + 1] & 0x1f) << 8) | buf[i + 2], pusi = buf[i + 1] & 0x40, afc = (buf[i + 3] >> 4) & 3
    let off = i + 4
    if (afc & 2) off += 1 + buf[off]
    if (!(afc & 1) || !pusi) continue
    const p = off + 1 + buf[off]
    if (pid === 0 && pmt < 0) pmt = ((buf[p + 10] & 0x1f) << 8) | buf[p + 11]
    else if (pid === pmt) {
      const fin = Math.min(p + 3 + (((buf[p + 1] & 0x0f) << 8) | buf[p + 2]) - 4, i + 188)
      for (let q = p + 12 + (((buf[p + 10] & 0x0f) << 8) | buf[p + 11]); q + 5 <= fin; q += 5 + (((buf[q + 3] & 0x0f) << 8) | buf[q + 4])) {
        if (buf[q] === 0x1b) return ((buf[q + 1] & 0x1f) << 8) | buf[q + 2]
      }
    }
  }
  return -1
}
function soloVideoTS(buf) {
  const vpid = videoPidTS(buf)
  if (vpid < 0) return buf
  const partes = []
  for (let i = 0; i + 188 <= buf.length; i += 188) {
    if (buf[i] !== 0x47 || (((buf[i + 1] & 0x1f) << 8) | buf[i + 2]) !== vpid) continue
    const afc = (buf[i + 3] >> 4) & 3
    let off = i + 4
    if (afc & 2) off += 1 + buf[off]
    if (afc & 1 && off < i + 188) partes.push(buf.subarray(off, i + 188))
  }
  return Buffer.concat(partes)
}
function idrTS(raw) {
  const buf = soloVideoTS(raw)
  let idr = 0, otros = 0
  for (let i = 0; i + 4 < buf.length; i++) {
    if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1 && !(buf[i + 3] & 0x80)) {
      const t = buf[i + 3] & 0x1f
      if (t === 5) idr++
      else if (t === 1) otros++
    }
  }
  return { idr, cuadros: idr + otros, sinIdr: idr === 0 && otros >= 60 }
}
function codecsTS(buf) {
  if (!buf || buf.length < 376) return null
  let o0 = -1 // un flujo directo puede empezar a mitad de paquete: se busca el primer 0x47 repetido cada 188 bytes
  for (let i = 0; i < Math.min(buf.length - 188, 4000); i++) if (buf[i] === 0x47 && buf[i + 188] === 0x47 && (i + 376 >= buf.length || buf[i + 376] === 0x47)) { o0 = i; break }
  if (o0 < 0) return null
  let pmt = -1
  for (let o = o0; o + 188 <= buf.length; o += 188) {
    if (buf[o] !== 0x47) return null
    if (!(buf[o + 1] & 0x40)) continue
    const pid = ((buf[o + 1] & 0x1f) << 8) | buf[o + 2]
    let p = o + 4
    if (buf[o + 3] & 0x20) p += 1 + buf[o + 4]
    p += 1 + buf[p]
    if (pid === 0 && pmt < 0) pmt = ((buf[p + 10] & 0x1f) << 8) | buf[p + 11]
    else if (pid === pmt) {
      const sl = ((buf[p + 1] & 0x0f) << 8) | buf[p + 2]
      const pil = ((buf[p + 10] & 0x0f) << 8) | buf[p + 11]
      let q = p + 12 + pil
      const fin = Math.min(p + 3 + sl - 4, o + 188)
      const tipos = []
      while (q + 5 <= fin) { tipos.push(TS_TIPOS[buf[q]] || 'otro'); q += 5 + (((buf[q + 3] & 0x0f) << 8) | buf[q + 4]) }
      const vid = tipos.find(t => /v$|^h264$|^hevc$/.test(t)) || null
      return { video: vid, h264: tipos.includes('h264'), hevc: tipos.includes('hevc'), aac: tipos.includes('aac'), audio: tipos.some(t => /a$|aac|ac3/.test(t)) }
    }
  }
  return null
}
// Huella del segmento: host + ruta con los numeros borrados. Si muchos canales distintos comparten la huella, es un video unico (aviso/señuelo).
const SENUELO_SEG = /takedown_?slate|plutotv_error|magma_?playstore|actualiz|update[_-]?app|tv_?off|sin_?senal_?app/i
function huellaSegmento(u) {
  try { const x = new URL(u); return x.host + x.pathname.replace(/\d+/g, '#') } catch { return '' }
}
// Si 5 o mas canales con nombres distintos comparten la huella, todos son el mismo video: se marcan como señuelo y la huella queda vetada.
function detectarSenuelos(items, state, baseFn, now) {
  state.senuelos = state.senuelos || {}
  const por = new Map()
  for (const it of Object.values(items)) {
    if (!it.huella || !it.ok) continue
    if (!por.has(it.huella)) por.set(it.huella, [])
    por.get(it.huella).push(it)
  }
  let marcados = 0
  for (const [h, arr] of por) {
    const nombres = new Set(arr.map(x => baseFn(x.title)).filter(Boolean))
    const primeras = new Set([...nombres].map(n => n.slice(0, 4)))
    if (!state.senuelos[h] && nombres.size >= 5 && primeras.size >= 4) state.senuelos[h] = now
    if (!state.senuelos[h]) continue
    for (const it of arr) { it.ok = 0; it.fails = 8; it.okN = 0; it.motivo = 'senuelo'; it.checked = now; marcados++ }
  }
  return marcados
}

// Validacion sostenida: un canal en vivo debe seguir avanzando unos segundos despues (muchos arrancan y se cortan).
const SOSTENIDO_MS = 7000
async function validateHls(url, depth = 0, opt = {}) {
  if (depth > 2) throw new Error('HLS demasiado anidado')
  const txt = await getText(url, 15000, { accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*' })
  if (!/^#EXTM3U/.test(txt.trim())) throw new Error('No es HLS')
  if (/#EXT-X-KEY:[^\r\n]*(METHOD=SAMPLE-AES|KEYFORMAT="(?:com\.apple\.streamingkeydelivery|edef8ba9|com\.microsoft\.playready))/i.test(txt)) throw new Error('DRM no soportado')
  const subs = /#EXT-X-MEDIA:[^\r\n]*TYPE=SUBTITLES/i.test(txt)
  if (/#EXT-X-STREAM-INF/i.test(txt)) {
    const variant = firstUri(txt)
    if (!variant) throw new Error('HLS master sin variantes')
    const inner = await validateHls(new URL(variant, url).href, depth + 1, opt)
    return { format: 'hls', subs: subs || inner.subs, cors: inner.cors, huella: inner.huella, codec: inner.codec, sinIdr: inner.sinIdr }
  }
  if (!/#EXT-X-(TARGETDURATION|MEDIA-SEQUENCE|INF|ENDLIST|MAP)/i.test(txt)) throw new Error('HLS sin segmentos')
  const seg = firstUri(txt)
  if (!seg) throw new Error('HLS sin segmento')
  const segUrl = new URL(seg, url).href
  const segs = txt.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  // Primer segmento completo (con Origin para medir CORS) y el ultimo (el mas nuevo en un vivo): ambos deben bajar enteros.
  const b = await segmentoCompleto(segUrl)
  if (SENUELO_SEG.test(segUrl)) throw new Error('Senuelo: video de aviso de la app')
  const cod = codecsTS(b.body)
  if (cod) {
    if (!cod.video) throw new Error('Sin video (solo audio)')
    if (!cod.h264 && !cod.hevc) throw new Error('Codec de video no compatible (' + cod.video + ')')
  }
  if (segs.length > 1) {
    try { await segmentoCompleto(new URL(segs[segs.length - 1], url).href) } catch (e) {
      if (e && (e.status === 404 || e.status === 410)) throw new Error('Segmento siguiente no existe (formato)')
      if (e && /formato|HTML/.test(e.message || '')) throw e
    }
  }
  if (opt.sostenido && !/#EXT-X-ENDLIST/i.test(txt) && segs.length) {
    const seq0 = +((txt.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/i) || [])[1] || 0)
    const ultimo0 = segs[segs.length - 1]
    await new Promise(r => setTimeout(r, opt.esperaMs ?? SOSTENIDO_MS))
    const txt2 = await getText(url, 15000, { accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*' })
    const segs2 = txt2.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    const seq2 = +((txt2.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/i) || [])[1] || 0)
    if (!segs2.length || (segs2[segs2.length - 1] === ultimo0 && seq2 <= seq0)) throw new Error('La transmision se detiene (sostenido)')
    try { await segmentoCompleto(new URL(segs2[segs2.length - 1], url).href) } catch { throw new Error('La transmision se corta (sostenido)') }
  }
  const sinIdr = !!(cod && cod.h264 && !cod.hevc && b.body && b.body.length > 100000 && idrTS(b.body).sinIdr)
  return { format: 'hls', subs, cors: b.cors, huella: huellaSegmento(segUrl), codec: cod ? (cod.hevc && !cod.h264 ? 'hevc' : 'h264') : '', sinIdr }
}

async function validateDirect(url, ext) {
  const b = await getBytes(url, 'bytes=0-511', 14000, 512, true)
  if (b.body.length < 12 || isHtml(b.body, b.ct)) throw new Error('Respuesta HTML o corta')
  const body = b.body
  if (ext === 'ts' || body[0] === 0x47 || body[188] === 0x47) {
    if (body[0] === 0x47 || body[188] === 0x47) {
      // TS directo (mpegts.js en el navegador): solo se ve con video H.264 y audio AAC. MPEG-2 suena sin imagen; audio MPEG-1/AC-3 no carga.
      const grande = await getBytes(url, null, 14000, 400000, true).catch(() => null)
      const cod = grande ? codecsTS(grande.body) : null
      if (cod) {
        if (!cod.video) throw new Error('Sin video (solo audio)')
        if (!cod.h264) throw new Error('Codec de video no compatible (' + cod.video + ')')
        if (!cod.aac) throw new Error('Audio no compatible con TS directo')
      }
      return { format: 'ts', subs: false, cors: b.cors, codec: cod ? 'h264' : '' }
    }
    if (ext === 'ts') throw new Error('TS invalido')
  }
  if (ext === 'webm' || ext === 'mkv') {
    if (body[0] === 0x1a && body[1] === 0x45 && body[2] === 0xdf && body[3] === 0xa3) return { format: ext, subs: false, cors: b.cors }
    throw new Error('EBML invalido')
  }
  if (body.toString('ascii', 4, 8) === 'ftyp') return { format: 'mp4', subs: false, cors: b.cors }
  throw new Error('Sin firma MP4')
}

async function validate(item, opt = {}) {
  const u = item.url
  if (!/^https?:\/\//i.test(u)) throw new Error('Protocolo invalido')
  const ext = extOf(u)
  if (ext === 'm3u8') return validateHls(u, 0, opt)
  const allowed = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ts', ''])
  if (!allowed.has(ext)) throw new Error('Formato no soportado .' + ext)
  return validateDirect(u, ext)
}

// Primera coma que separa atributos y titulo: ignora las que van entre comillas (p. ej. user-agent con '(KHTML, like Gecko)').
function comaFueraDeComillas(line) {
  let q = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === q) q = '' } else if (c === '"' || c === "'") { if (c === '"' || /=\s*$/.test(line.slice(0, i))) q = c } else if (c === ',') return i
  }
  return -1
}

function parseM3U(text, baseUrl) {
  const items = []
  let pending = null
  let inspected = 0
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    inspected++
    if (inspected > 25000) break
    const line = raw.trim()
    if (!line) continue
    if (/^#EXTINF/i.test(line)) {
      const comma = comaFueraDeComillas(line)
      const head = comma >= 0 ? line.slice(0, comma) : line
      const title = comma >= 0 ? clean(line.slice(comma + 1)) : ''
      const attrs = {}
      const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g
      let m
      while ((m = re.exec(head))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''
      pending = { title, attrs, group: '' }
    } else if (/^#EXTGRP:/i.test(line)) {
      if (pending) pending.group = clean(line.slice(8))
    } else if (line.startsWith('#')) {
      continue
    } else {
      if (!pending) pending = { title: '', attrs: {}, group: '' }
      let url = line
      if (!/^https?:\/\//i.test(url)) {
        if (/^[a-zA-Z]:[\\/]/.test(url) || url.startsWith('/') || url.startsWith('\\\\')) url = path.normalize(url)
        else {
          try { url = new URL(url, baseUrl).href } catch { pending = null; continue }
          if (!/^https?:\/\//i.test(url)) { pending = null; continue }
        }
      }
      let title = pending.title || clean(pending.attrs['tvg-name'])
      if (!title) {
        try { title = clean(decodeURIComponent(new URL(url).pathname.split('/').pop() || '')) } catch { title = '' }
      }
      if (!title) title = url
      items.push({ url, title, attrs: pending.attrs, group: clean(pending.group || pending.attrs['group-title'] || '') })
      pending = null
    }
  }
  return items
}

// Titulos guardados antes de corregir el analizador: 'like Gecko) Chrome/.. Safari/.." group-title="X",Nombre' -> 'Nombre'.
function repararTitulo(t) {
  const s = String(t || '').replace(/\((\d{4})\)(\s*\(\1\))+/g, '($1)') // 'Peli (2026) (2026)' -> 'Peli (2026)'
  if (!/like Gecko|Chrome\/\d|Safari\/\d|group-title=|tvg-[a-z]+=/i.test(s)) return s
  const m = s.match(/"\s*,\s*([^",][^"]*)$/)
  return m ? clean(m[1]) || s : s
}

function groupFor(it, feed) {
  let g = clean(it.group || '').split(';')[0].trim()
  if (g && !/^(undefined|unknown|none|other)$/i.test(g)) return g.slice(0, 60)
  if (episode(it.title)) return 'Series'
  if (feed.grupo) return feed.grupo
  if (/\.m3u8(\?|$)/i.test(it.url)) return 'TV'
  return 'General'
}

function makeItem(it, feed) {
  const a = it.attrs || {}
  const tvg = {
    id: clean(a['tvg-id'] || ''),
    name: clean(a['tvg-name'] || ''),
    logo: /^https?:\/\//i.test(a['tvg-logo'] || '') ? clean(a['tvg-logo']) : ''
  }
  const group = it.groupOverride || groupFor(it, feed)
  const geo = inferirGeo(tvg.id, feed.url, group)
  const idioma = /espa|doblada|latino|castellano|spanish/i.test((group + ' ' + clean(it.title)).toLowerCase()) ? 'es' : ''
  return {
    title: clean(it.title) || tvg.name || 'Sin titulo',
    group,
    tvg,
    url: it.url,
    fuente: feed.url || feed.origen || 'personal',
    pais: geo.code,
    paisNombre: geo.pais,
    region: geo.region,
    idioma,
    audio: clean(a['tvg-language'] || '').slice(0,60),
    year: +it.year > 0 ? +it.year : 0,
    first: now,
    ok: 0,
    checked: 0,
    fails: 0,
    motivo: '',
    formato: ''
  }
}

function loadState() {
  try {
    const s = Memoria.expandir(JSON.parse(fs.readFileSync(FILES.state, 'utf8')))
    if (!s.items || Array.isArray(s.items)) s.items = {}
    if (!s.feeds || Array.isArray(s.feeds)) s.feeds = {}
    return s
  } catch {
    return { items: {}, feeds: {}, round: 0, total: 0, search: 0, queryIndex: 0, archiveIndex: 0 }
  }
}

function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  try {
    const j = JSON.parse(fs.readFileSync(FILES.secret, 'utf8'))
    return j.githubToken || ''
  } catch { return '' }
}

function addFeed(state, feed) {
  if (state.feeds[feed.url]) return false
  if (!(feed.confianza >= 1) && Fuentes.descartada(state, feed.url, now)) return false // ya se leyo varias veces y no aporto
  if (fuenteBloqueada(feed.url) || fuenteBloqueada(feed.origen)) return false
  if (/jmbozo\/iptv-lista/i.test(String(feed.url))) return false // nunca realimentarse con la propia lista
  if (Object.keys(state.feeds).length >= MAX_FEEDS) return false
  state.feeds[feed.url] = {
    url: feed.url,
    origen: feed.origen || 'web',
    grupo: feed.grupo || '',
    cap: feed.cap || 60,
    confianza: feed.confianza ?? 0,
    first: now,
    last: 0,
    rondas: 0,
    agregados: 0,
    malas: 0,
    motivo: '',
    retirada: false
  }
  return true
}

async function discoverGitHub(state, errors) {
  if (state.search && now - state.search < 40 * 60000) return { omitido: true }
  if (!Limites.libre(LIM, 'github-busqueda', now)) return { omitido: true, espera: true }
  state.search = now
  const token = githubToken()
  const headers = token ? { authorization: 'Bearer ' + token } : {}
  const queries = []
  for (let i = 0; i < Limites.consultas(LIMITES.githubConsultas, NEC, LIM, 'github-busqueda', 20); i++) {
    queries.push(QUERIES[(state.queryIndex || 0) % QUERIES.length])
    state.queryIndex = ((state.queryIndex || 0) + 1) % QUERIES.length
  }
  let added = 0
  let revisados = 0
  for (const q of queries) {
    try {
      const api = 'https://api.github.com/search/repositories?q=' + encodeURIComponent(q) + '&sort=updated&order=desc&per_page=20'
      const data = await getJson(api, headers)
      const repos = Array.isArray(data.items) ? data.items.slice(0, LIMITES.githubRepos) : []
      for (const repo of repos) {
        if (added >= LIMITES.githubNuevas) break
        revisados++
        try {
          const tree = await getJson('https://api.github.com/repos/' + repo.full_name + '/git/trees/' + encodeURIComponent(repo.default_branch || 'main') + '?recursive=1', headers)
          const files = (tree.tree || [])
            .filter(f => f.type === 'blob' && /\.m3u8?$/i.test(f.path) && !/(^|\/)(node_modules|\.git|test|tests)\//i.test(f.path) && (!f.size || f.size < 2000000))
            .slice(0, LIMITES.githubArchivos)
          for (const f of files) {
            const raw = 'https://raw.githubusercontent.com/' + repo.full_name + '/' + (repo.default_branch || 'main') + '/' + f.path.split('/').map(encodeURIComponent).join('/')
            let grupo = 'TV'
            const p = f.path.toLowerCase()
            if (/serie|series|tvshow/.test(p)) grupo = 'Series'
            else if (/movie|film|pelicula|cine|vod/.test(p)) grupo = 'Películas'
            else if (!/live|tv|channel|canal|iptv/.test(p) && /publicdomain|public.domain/.test((repo.name + ' ' + repo.description + ' ' + p).toLowerCase())) grupo = 'Películas'
            if (addFeed(state, { url: raw, origen: 'github:' + repo.full_name, grupo, cap: 80, confianza: 0 })) added++
          }
        } catch (e) {
          if (e && (e.status === 403 || e.status === 429)) { errors.push('GitHub limite en arbol de ' + repo.full_name); break }
          errors.push('GitHub arbol: ' + repo.full_name)
        }
      }
    } catch (e) {
      const lim = e && (e.status === 403 || e.status === 429)
      errors.push('GitHub busqueda: ' + (lim ? 'limite de API' : e.message))
      if (lim) break
    }
  }
  state.github = { ok: true, consultas: queries, repos: revisados, nuevos: added, fecha: now, token: !!token }
  return { ok: true, consultas: queries, repos: revisados, nuevos: added }
}

async function discoverPeliculas(state, errors) {
  const token = githubToken()
  const headers = token ? { authorization: 'Bearer ' + token } : {}
  const mem = Cerebro.memoria(state)
  const porRonda = Math.min(PELI_QUERIES.length, Math.max(1, Math.round((LIMITES.peliConsultas || 12) * mem.busqueda)))
  const queries = Cerebro.elegir(PELI_QUERIES, mem.consultas.peli, porRonda, now, Math.random, mem.explora)
  let added = 0, revisados = 0
  for (const q of queries) {
    const antes = added
    try {
      const data = await getJson('https://api.github.com/search/repositories?q=' + encodeURIComponent(q) + '&sort=updated&order=desc&per_page=20', headers)
      const repos = Array.isArray(data.items) ? data.items.slice(0, 15) : []
      for (const repo of repos) {
        revisados++
        try {
          const tree = await getJson('https://api.github.com/repos/' + repo.full_name + '/git/trees/' + encodeURIComponent(repo.default_branch || 'main') + '?recursive=1', headers)
          const files = (tree.tree || [])
            .filter(f => f.type === 'blob' && /\.m3u8?$/i.test(f.path) && !/(^|\/)(node_modules|\.git|test|tests)\//i.test(f.path) && (!f.size || f.size < 8000000))
            .slice(0, 15)
          for (const f of files) {
            const raw = 'https://raw.githubusercontent.com/' + repo.full_name + '/' + (repo.default_branch || 'main') + '/' + f.path.split('/').map(encodeURIComponent).join('/')
            if (addFeed(state, { url: raw, origen: 'github:' + repo.full_name, grupo: /serie|novela|anime|tvshow|caricatura/i.test(f.path) || (/^(?:series|novelas|telenovelas|anime|caricaturas|miniseries)/.test(q) && !/pel[ií]cula|movie|cine/i.test(f.path)) ? 'Series' : 'Películas', cap: 1500, confianza: 0 })) added++
          }
        } catch (e) {
          if (e && (e.status === 403 || e.status === 429)) { errors.push('GitHub limite (peliculas) en ' + repo.full_name); break }
        }
      }
    } catch (e) {
      const lim = e && (e.status === 403 || e.status === 429)
      errors.push('GitHub peliculas: ' + (lim ? 'limite de API' : e.message))
      if (lim) break
    } finally { Cerebro.registrar(mem.consultas.peli, q, added - antes, now); NUEVAS_RONDA += added - antes }
  }
  state.peliculasBusqueda = { consultas: queries, repos: revisados, nuevos: added, fecha: now }
  return { ok: true, consultas: queries, repos: revisados, nuevos: added }
}
// Series en español de Internet Archive: ver series.cjs. Aqui solo se conectan la red, TMDB y la memoria.
const DE_ARCHIVE = x => /^https:\/\/archive\.org\/download\//.test(x.url)
// Peliculas libres en español de Internet Archive: ver peliculas.cjs. Aqui solo se conectan la red, TMDB y la memoria.
const FUENTE_CINE = 'https://archive.org/peliculas'
async function descubrirCine(state, items, errors) {
  try {
    if (!Limites.libre(LIM, 'archive', now)) return { espera: true, peliculas: 0 }
    const copias = new Map(); let total = 0
    for (const x of Object.values(items)) {
      if (tipoCandidato(x) !== 'peliculas' || (x.fails || 0) >= 5) continue
      const propia = x.fuente === FUENTE_CINE; if (propia) total++
      if (!x.ok && !propia) continue
      const k = Series.clave(String(x.title || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')) + '|' + anioDe(x); copias.set(k, (copias.get(k) || 0) + 1)
    }
    const r = await require('./peliculas.cjs').ronda(state, {
      json: u => getJson(u, { 'user-agent': 'IPTV-lista/1.0 (uso personal)' }, 20000), tmdb: TMDB ? q => consultarTmdb('movie', q) : null, detalle: TMDB ? id => listaTmdb('movie/' + id + '?language=es-MX') : null, copias, total,
      agregar: s => {
        if (items[s.url]) return false
        const it = makeItem({ url: s.url, title: s.titulo, year: s.anio, attrs: {}, group: '', groupOverride: 'Películas' }, { url: FUENTE_CINE, origen: 'archive-peliculas', grupo: 'Películas' })
        Object.assign(it, { pais: '', paisNombre: '', region: 'Español', idioma: 'es' })
        if (bloqueado(it.group, it.title, it.fuente, it.pais, it.url, it.region)) return false
        items[s.url] = it; return true
      }
    }, Object.assign({ ahora: now, tope: LIMITES.cineTope || 6000 }, LIMITES.cineFichas ? { fichas: LIMITES.cineFichas } : {}))
    if (r.errores && !r.consultas) errors.push('Cine: ' + r.ultimoError)
    NUEVAS_RONDA += r.peliculas
    return r
  } catch (e) { errors.push('Cine: ' + (e && e.message || 'error')); return { error: e && e.message || 'error', peliculas: 0 } }
}
async function descubrirSeries(state, items, errors) {
  try {
    if (!Limites.libre(LIM, 'archive', now)) return { espera: true, capitulos: 0 }
    const Cat = require('./categorias.cjs'), tengo = new Set(), eps = []; let total = 0, mb = 0
    for (const x of Object.values(items)) {
      const propia = x.fuente === 'https://archive.org/series', viva = (x.fails || 0) < 5; if (propia && viva) total++
      if (!x.ok && !(propia && viva)) continue
      if (x.ok && !viva && now - x.ok > 30 * 24 * HOUR) continue // perdida hace mas de un mes: ya no se persigue
      const si = Cat.serieInfo({ t: x.title }); if (!si) continue
      if (viva) tengo.add(Series.clave(si.n) + '|' + si.t)
      const id = (/^https:\/\/archive\.org\/download\/([^/]+)/.exec(x.url) || [])[1]; let host = ''; try { host = id ? decodeURIComponent(id) : new URL(x.url).hostname } catch {}
      eps.push({ n: si.n, t: si.t, e: si.e, id: host, titulo: x.title, malo: (x.fails || 0) >= 2 || !!x.appFalla })
    }
    const temps = Series.temporadas(eps); let copias = 0
    for (const s of temps.values()) copias += Math.max(0, [...s.ids.values()].reduce((a, c) => a + c[0] + c[1], 0) - s.caps.size)
    try { mb = fs.statSync(path.join(__dirname, 'catalogo-app.json')).size / 1e6 } catch {}
    try { if (fs.statSync(path.join(__dirname, FILES.state)).size > 88e6) mb = 99 } catch {} // GitHub no acepta archivos de 100 MB: antes de eso el tope deja de crecer
    const r = await Series.ronda(state, {
      json: u => getJson(u, { 'user-agent': 'IPTV-lista/1.0 (uso personal)' }, 20000), tmdb: TMDB ? q => consultarTmdb('tv', q) : null, lista: TMDB ? listaTmdb : null, tengo, temps, copias, mb, total,
      agregar: s => {
        if (items[s.url]) return false
        const it = makeItem({ url: s.url, title: s.titulo, attrs: {}, group: '', groupOverride: s.grupo }, { url: 'https://archive.org/series', origen: 'archive-series', grupo: 'Series' })
        Object.assign(it, { pais: '', paisNombre: '', region: 'Español', idioma: 'es' })
        if (bloqueado(it.group, it.title, it.fuente, it.pais, it.url, it.region)) return false
        items[s.url] = it; return true
      }
    }, Object.assign({ ahora: now, tope: LIMITES.seriesTope || 9000 }, LIMITES.seriesFichas ? { fichas: LIMITES.seriesFichas } : {}))
    if (r.errores && !r.consultas) errors.push('Series: ' + r.ultimoError)
    NUEVAS_RONDA += r.series
    return r
  } catch (e) { errors.push('Series: ' + (e && e.message || 'error')); return { error: e && e.message || 'error', capitulos: 0 } }
}
async function discoverCode(state, errors) {
  const token = githubToken()
  if (!token) return { omitido: true, nuevos: 0 }
  if (state.lastCode && now - state.lastCode < 30 * 60000) return { omitido: true, nuevos: 0 }
  if (!Limites.libre(LIM, 'github-codigo', now)) return { omitido: true, nuevos: 0, espera: true }
  state.lastCode = now
  const headers = { authorization: 'Bearer ' + token }
  let added = 0
  const mem = Cerebro.memoria(state)
  const nCons = Math.max(1, Math.round((LIMITES.codeConsultas || 8) * mem.busqueda))
  for (const q of Cerebro.elegir(CODE_QUERIES, mem.consultas.code, nCons, now, Math.random, mem.explora)) {
    const antes = added
    try {
      const data = await getJson('https://api.github.com/search/code?q=' + encodeURIComponent(q) + '&per_page=30', headers)
      for (const it of (data.items || [])) {
        if (added >= (LIMITES.codeNuevas || 120)) break
        const repo = it.repository && it.repository.full_name
        const p = it.path || ''
        if (!repo || !/\.m3u8?$/i.test(p) || /(^|\/)(node_modules|\.git|test|tests)\//i.test(p)) continue
        const raw = 'https://raw.githubusercontent.com/' + repo + '/HEAD/' + p.split('/').map(encodeURIComponent).join('/')
        let grupo = 'TV'
        const lp = (p + ' ' + q).toLowerCase()
        if (/movie|pelicula|película|cine|film|estreno/.test(lp)) grupo = 'Películas'
        else if (/serie|series|tvshow/.test(lp)) grupo = 'Series'
        else if (/deporte|sport/.test(lp)) grupo = 'Deportes'
        if (addFeed(state, { url: raw, origen: 'code:' + repo, grupo, cap: 150, confianza: 0 })) added++
      }
    } catch (e) {
      const lim = e && (e.status === 403 || e.status === 429)
      errors.push('GitHub code: ' + (lim ? 'limite' : (e && e.message || 'error')))
      if (lim) break
    } finally { Cerebro.registrar(mem.consultas.code, q, added - antes, now); NUEVAS_RONDA += added - antes }
  }
  return { omitido: false, nuevos: added }
}

// Buscador de respaldos: para canales con una sola copia sana busca por nombre listas de GitHub que traigan otra fuente.
async function descubrirRespaldos(state, items, errors) {
  const token = githubToken()
  if (!token) return { omitido: true, nuevos: 0, consultas: 0 }
  const hist = state.respaldosBusq || (state.respaldosBusq = {})
  const mem = Cerebro.memoria(state)
  const vivos = Object.values(items).filter(x => !['peliculas', 'series', 'documentales'].includes(tipoCandidato(x)))
  const mapa = Canales.escasos(vivos, claveRespaldo, now)
  // Intensidad automatica: la cobertura (canales con 2 o mas copias sanas) se compara con la meta del nucleo (80 %); mientras falte, busca mas y mas seguido.
  const claves = new Set(); for (const x of vivos) { if (!x.ok || now - x.ok > 120 * HOUR) continue; const k = claveRespaldo(x); if (k) claves.add(k) }
  const cobertura = claves.size ? 1 - mapa.size / claves.size : 1 // solo canales publicados
  COBERTURA_RESP = cobertura; state.coberturaResp = cobertura
  const inten = Canales.intensidadRespaldos(cobertura, 0.8, 4 * mem.busqueda * Limites.ritmo(LIM, 'github-codigo'))
  if (!Limites.libre(LIM, 'github-codigo', now)) return { omitido: true, nuevos: 0, consultas: 0, espera: true, cobertura: Math.round(cobertura * 100), ...inten }
  if (state.lastRespaldos && now - state.lastRespaldos < inten.cadaMin * 60000) return { omitido: true, nuevos: 0, consultas: 0, cobertura: Math.round(cobertura * 100), ...inten }
  state.lastRespaldos = now
  const n = inten.n
  const consultas = Canales.consultasRespaldo(vivos, mapa, claveRespaldo, prioridadCanal, hist, now, n)
  let nuevos = 0
  let hechas = 0
  for (const c of consultas) {
    hist[c.clave] = now
    if (hechas++) await new Promise(r => setTimeout(r, 6300)) // el buscador de codigo de GitHub admite ~10 consultas por minuto
    try {
      const data = await getJson('https://api.github.com/search/code?q=' + encodeURIComponent(c.q) + '&per_page=20', { authorization: 'Bearer ' + token })
      for (const it of (data.items || [])) {
        const repo = it.repository && it.repository.full_name, p = it.path || ''
        if (!repo || !/\.m3u8?$/i.test(p) || /(^|\/)(node_modules|\.git|test|tests)\//i.test(p)) continue
        const raw = 'https://raw.githubusercontent.com/' + repo + '/HEAD/' + p.split('/').map(encodeURIComponent).join('/')
        if (addFeed(state, { url: raw, origen: 'respaldo:' + c.clave, grupo: 'TV', cap: 150, confianza: 0 })) nuevos++
      }
    } catch (e) {
      const lim = e && (e.status === 403 || e.status === 429)
      errors.push('Respaldos: ' + (lim ? 'limite' : (e && e.message || 'error')))
      if (lim) break
    }
  }
  for (const k of Object.keys(hist)) if (now - hist[k] > 14 * 24 * HOUR) delete hist[k]
  NUEVAS_RONDA += nuevos
  return { omitido: false, nuevos, consultas: consultas.length, cobertura: Math.round(cobertura * 100), ...inten, buscados: consultas.map(c => c.q.replace(' extension:m3u', '')).slice(0, 6) }
}

// Vecindario: desde los servidores que mejor funcionan, busca en GitHub otras listas que usan ese mismo servidor.
async function descubrirVecindario(state, errors) {
  const token = githubToken()
  if (!token) return { omitido: true, nuevos: 0, consultas: 0 }
  if (state.lastVecindario && now - state.lastVecindario < 20 * 60000) return { omitido: true, nuevos: 0, consultas: 0 }
  if (!Limites.libre(LIM, 'github-codigo', now)) return { omitido: true, nuevos: 0, consultas: 0, espera: true }
  state.lastVecindario = now
  const hist = state.vecindario || (state.vecindario = {})
  const consultas = Intel.consultasVecindario(SALUD, hist, now, Limites.consultas(2, NEC, LIM, 'github-codigo', 6))
  let nuevos = 0
  for (const c of consultas) {
    hist[c.host] = now
    try {
      const data = await getJson('https://api.github.com/search/code?q=' + encodeURIComponent(c.q) + '&per_page=30', { authorization: 'Bearer ' + token })
      for (const it of (data.items || [])) {
        const repo = it.repository && it.repository.full_name, p = it.path || ''
        if (!repo || !/\.m3u8?$/i.test(p) || /(^|\/)(node_modules|\.git|test|tests)\//i.test(p)) continue
        const raw = 'https://raw.githubusercontent.com/' + repo + '/HEAD/' + p.split('/').map(encodeURIComponent).join('/')
        if (addFeed(state, { url: raw, origen: 'vecino:' + c.host, grupo: 'TV', cap: 200, confianza: 0 })) nuevos++
      }
    } catch (e) {
      const lim = e && (e.status === 403 || e.status === 429)
      errors.push('Vecindario: ' + (lim ? 'limite' : (e && e.message || 'error')))
      if (lim) break
    }
  }
  for (const h of Object.keys(hist)) if (now - hist[h] > 14 * 24 * HOUR) delete hist[h]
  return { omitido: false, nuevos, consultas: consultas.length }
}

// Autocorreccion: prueba variantes (https, nombre de lista, sufijos) de enlaces que funcionaban y dejaron de funcionar.
async function repararEnlaces(items, state) {
  const est = state.reparados || (state.reparados = {})
  const cands = Intel.candidatosReparar(items, est, now, 30)
  let probados = 0, reparados = 0
  await pool(cands, CONCURRENCIA, async it => {
    est[it.url] = now
    for (const v of Intel.variantesEnlace(it.url)) {
      if (items[v]) continue
      probados++
      const nuevo = { ...it, url: v, fuente: 'autocorreccion', first: now, ok: 0, checked: now, fails: 0, tot: 0, bad: 0, okN: 0, motivo: '', reparado: undefined, reparadoDe: it.url }
      try {
        const res = await validate(nuevo)
        Object.assign(nuevo, { formato: res.format, huella: res.huella || '', codec: res.codec || '', sinIdr: !!res.sinIdr, idrH: res.sinIdr ? 1 : 0, subtitulos: !!res.subs, cors: !!res.cors, ok: now, fails: 0, tot: 1, okN: 1 })
        items[v] = nuevo; it.reparado = v; reparados++
        break
      } catch {}
    }
  })
  for (const k of Object.keys(est)) if (now - est[k] > 7 * 24 * HOUR) delete est[k]
  return { candidatos: cands.length, probados, reparados }
}

async function discoverFuentes(state, errors) {
  if (state.lastSeeds && now - state.lastSeeds < 3 * HOUR) return { omitido: true, nuevos: 0 }
  state.lastSeeds = now
  const links = new Set()
  for (const seed of SEEDS) {
    try {
      const txt = await getRawText(seed)
      const re = /https?:\/\/[^\s"'<>()]+\.m3u8?(?:\?[^\s"'<>)]*)?/gi
      for (const m of txt.match(re) || []) links.add(m.replace(/[.,;]+$/, ''))
      const reRel = /(?:href|src|data-url)\s*=\s*["']([^"']+\.m3u8?(?:\?[^"']*)?)["']/gi
      let mr
      while ((mr = reRel.exec(txt))) {
        try { links.add(new URL(mr[1].replace(/&amp;/g, '&'), seed).href) } catch {}
      }
    } catch (e) {
      errors.push('Seed ' + seed + ': ' + e.message)
    }
  }
  let added = 0
  for (const u of links) {
    if (Object.keys(state.feeds).length >= MAX_FEEDS) break
    if (!/^https?:\/\//i.test(u)) continue
    if (state.feeds[u]) continue
    if (/\/index(\.m3u)?$|index\.(category|country|language|region)\.m3u$|radio/i.test(u)) continue
    const p = u.toLowerCase()
    let grupo = 'TV'
    if (/pelicula|movie|film|cine/.test(p)) grupo = 'Películas'
    else if (/serie|series/.test(p)) grupo = 'Series'
    else if (/deporte|sport/.test(p)) grupo = 'Deportes'
    else if (/musica|music/.test(p)) grupo = 'Música'
    else if (/infantil|kids|child/.test(p)) grupo = 'Infantil'
    else if (/document|docu/.test(p)) grupo = 'Documentales'
    else if (/noticia|news/.test(p)) grupo = 'Noticias'
    const origen = /m3u\.cl/i.test(u) ? 'm3u.cl' : /tdtchannels/i.test(u) ? 'tdtchannels' : /iptv-org|github\.io|raw\.githubusercontent/i.test(u) ? 'iptv-org' : 'web'
    if (addFeed(state, { url: u, origen, grupo, cap: LIMITES.seedsCap, confianza: origen === 'web' ? 0 : 1 })) added++
  }
  return { omitido: false, nuevos: added }
}

async function discoverApi(state, items, errors) {
  if (state.lastApi && now - state.lastApi < 4 * HOUR) return { omitido: true, nuevos: 0 }
  state.lastApi = now
  let canales = {}
  try {
    for (const c of await getJson('https://iptv-org.github.io/api/channels.json')) canales[c.id] = c
  } catch (e) {
    errors.push('API canales: ' + e.message)
  }
  let added = 0
  try {
    const streams = await getJson('https://iptv-org.github.io/api/streams.json')
    for (const s of streams) {
      if (added >= LIMITES.apiNuevas) break
      if (!s.url || !/^https?:\/\//i.test(s.url)) continue
      if (items[s.url]) continue
      const ch = canales[s.channel] || {}
      const title = clean(s.title || ch.name || '')
      if (!title) continue
      const cat = (ch.categories && ch.categories[0]) || ''
      const group = GRUPO_DE[cat] || 'TV'
      const item = makeItem(
        { url: s.url, title, attrs: { 'tvg-id': s.channel || '', 'tvg-name': title }, group: '', groupOverride: group },
        { url: 'https://iptv-org.github.io/api/streams.json', origen: 'api-iptvorg', grupo: group }
      )
      const code = (ch.country || '').toLowerCase()
      item.pais = code
      item.paisNombre = PAISES[code] || (code ? code.toUpperCase() : '')
      item.region = regionDe(code, group)
      items[s.url] = item
      added++
    }
  } catch (e) {
    errors.push('API streams: ' + e.message)
  }
  return { omitido: false, nuevos: added }
}

// Pluto TV (API oficial, sin GitHub): canales FAST gratuitos con HLS y subtitulos.
const PLUTO_GRUPO = {
  'Películas': 'Películas', 'Series': 'Series', 'Novelas': 'Series', 'Kids': 'Infantil',
  'Animé & Gaming': 'Infantil', 'Anime': 'Infantil', 'Deportes': 'Deportes', 'Noticias': 'Noticias',
  'Música': 'Música', 'Musica': 'Música', 'Curiosidad': 'Documentales', 'Investigación': 'Documentales',
  'Documentales': 'Documentales', 'Comedia': 'TV', 'Entretenimiento': 'TV', 'Reality': 'TV',
  'Retro': 'Series', 'Competencia': 'TV', 'Estilo de Vida': 'TV', 'Teen': 'TV', 'South Park ve': 'TV'
}
async function ingestPluto(state, items, errors) {
  if (state.lastPluto && now - state.lastPluto < 6 * HOUR) return 0
  state.lastPluto = now
  let canales
  try {
    canales = await getJson('https://api.pluto.tv/v2/channels', { 'user-agent': 'Mozilla/5.0' })
    if (!Array.isArray(canales)) return 0
  } catch (e) {
    errors.push('Pluto API: ' + e.message)
    return 0
  }
  const qs = new URLSearchParams({
    appName: 'web', appVersion: '1.0.0', deviceType: 'web', deviceMake: 'Chrome', deviceModel: 'Chrome',
    deviceVersion: '131', deviceLat: '-33.4700', deviceLon: '-70.7600', deviceDNT: '0', deviceId: 'pluto-web',
    sid: 'pluto-web', userId: 'pluto-web', advertisingId: 'pluto-web', marketingRegion: 'CL', includeExtendedEvents: 'false'
  }).toString()
  let added = 0
  for (const ch of canales) {
    if (added >= 260) break
    if (!ch || !ch._id || !ch.stitched || !Array.isArray(ch.stitched.urls) || !ch.stitched.urls.length) continue
    const url = 'https://cfd-v4-service-channel-stitcher-use1-1.prd.pluto.tv/stitch/hls/channel/' + ch._id + '/master.m3u8?' + qs
    if (items[url]) continue
    const group = PLUTO_GRUPO[ch.category] || 'TV'
    const logo = ch.logo && ch.logo.path ? ch.logo.path : ''
    const item = makeItem(
      { url, title: clean(ch.name || ch.slug || 'Pluto TV'), attrs: { 'tvg-id': 'pluto:' + ch._id, 'tvg-name': clean(ch.name || ''), 'tvg-logo': logo }, group: '', groupOverride: group },
      { url: 'https://api.pluto.tv', origen: 'pluto-api', grupo: group }
    )
    item.group = group
    item.pais = ''
    item.paisNombre = 'Pluto TV'
    item.region = 'Español'
    item.idioma = 'es'
    items[url] = item
    added++
  }
  return added
}

// Directorios web (sin GitHub): iptvplaylist.app incrusta canales {name, group, url} por pais.
const DIRECTORIOS = [
  ['chile', 'cl'], ['mexico', 'mx'], ['argentina', 'ar'], ['spain', 'es'], ['colombia', 'co'], ['peru', 'pe'],
  ['venezuela', 've'], ['ecuador', 'ec'], ['uruguay', 'uy'], ['paraguay', 'py'], ['bolivia', 'bo'],
  ['costa-rica', 'cr'], ['guatemala', 'gt'], ['dominican-republic', 'do'], ['cuba', 'cu'],
  ['brazil', 'br'], ['portugal', 'pt'], ['united-states', 'us'], ['united-kingdom', 'gb'],
  ['france', 'fr'], ['italy', 'it'], ['germany', 'de'], ['canada', 'ca']
]
const CODES_ES = new Set(['cl', 'mx', 'ar', 'es', 'co', 'pe', 've', 'ec', 'uy', 'py', 'bo', 'cr', 'gt', 'do', 'cu'])
const GRUPO_EN = { news: 'Noticias', sports: 'Deportes', movies: 'Películas', series: 'Series', kids: 'Infantil', music: 'Música', documentary: 'Documentales', comedy: 'TV', entertainment: 'TV', general: 'TV', public: 'TV', classic: 'Series', culture: 'TV', family: 'Infantil', religious: 'Religiosos', science: 'Documentales', travel: 'TV', weather: 'TV', lifestyle: 'TV', education: 'TV' }
async function ingestDirectorio(state, items, errors) {
  if (state.lastDir && now - state.lastDir < 2 * HOUR) return 0
  state.lastDir = now
  let added = 0
  for (let k = 0; k < 8; k++) {
    const [slug, code] = DIRECTORIOS[(state.dirIdx || 0) % DIRECTORIOS.length]
    state.dirIdx = ((state.dirIdx || 0) + 1) % DIRECTORIOS.length
    try {
      const raw = await getRawText('https://iptvplaylist.app/playlists/' + slug, 20000, 4000000)
      const txt = raw.replace(/\\"/g, '"').replace(/\\u0026/g, '&').replace(/\\\//g, '/')
      const re = /\{[^{}]*"name"\s*:\s*"([^"]{2,150})"[^{}]*"url"\s*:\s*"(https?:\/\/[^"]+)"[^{}]*\}/g
      let m
      while ((m = re.exec(txt)) && added < 500) {
        const name = clean(m[1])
        const url = m[2].replace(/&amp;/g, '&')
        if (!/^https?:\/\//i.test(url) || items[url]) continue
        const gm = m[0].match(/"group"\s*:\s*"([^"]*)"/)
        const gs = gm ? gm[1].split(';').map(s => s.trim().toLowerCase()) : []
        let grupo = 'TV'
        for (const g of gs) { if (GRUPO_EN[g]) { grupo = GRUPO_EN[g]; break } }
        const item = makeItem({ url, title: name, attrs: { 'tvg-name': name }, group: '', groupOverride: grupo }, { url: 'https://iptvplaylist.app/playlists/' + slug, origen: 'directorio', grupo })
        item.group = grupo
        item.pais = code
        item.paisNombre = PAISES[code] || code.toUpperCase()
        item.region = regionDe(code, grupo)
        item.idioma = CODES_ES.has(code) ? 'es' : ''
        items[url] = item
        added++
      }
    } catch (e) {
      errors.push('Directorio ' + slug + ': ' + e.message)
    }
  }
  return added
}

// NASA (API oficial, dominio publico, sin GitHub): videos y documentales MP4.
const NASA_QUERIES = ['documentary', 'space', 'mission', 'science', 'history', 'technology', 'earth', 'moon', 'mars', 'astronaut', 'rocket', 'satellite']
async function ingestNasa(state, items, errors) {
  if (state.lastNasa && now - state.lastNasa < 6 * HOUR) return 0
  state.lastNasa = now
  let added = 0
  for (let k = 0; k < 3; k++) {
    const q = NASA_QUERIES[(state.nasaIdx || 0) % NASA_QUERIES.length]
    state.nasaIdx = ((state.nasaIdx || 0) + 1) % NASA_QUERIES.length
    try {
      const data = await getJson('https://images-api.nasa.gov/search?media_type=video&page_size=40&q=' + encodeURIComponent(q))
      const col = (data.collection && data.collection.items) || []
      for (const it of col) {
        if (added >= 120) break
        const d = it.data && it.data[0]
        if (!d || !d.nasa_id) continue
        const id = d.nasa_id
        const url = 'https://images-assets.nasa.gov/video/' + encodeURIComponent(id) + '/' + encodeURIComponent(id) + '~mobile.mp4'
        if (items[url]) continue
        const title = clean(d.title || id)
        if (!title) continue
        const anio = String(d.date_created || '').slice(0, 4)
        const item = makeItem({ url, title: anio ? title + ' (' + anio + ')' : title, attrs: { 'tvg-name': title }, group: '', groupOverride: 'Documentales' }, { url: 'https://images-api.nasa.gov', origen: 'nasa-api', grupo: 'Documentales' })
        item.group = 'Documentales'
        item.pais = 'us'
        item.paisNombre = 'NASA'
        item.region = 'Norteamérica'
        item.idioma = 'en'
        items[url] = item
        added++
      }
    } catch (e) {
      errors.push('NASA API: ' + e.message)
    }
  }
  return added
}

function loadExtraFeeds(state) {
  let n = 0
  try {
    for (const raw of fs.readFileSync(FILES.extra, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      let grupo = 'Personal'
      let url = line
      if (line.includes('|')) { const p = line.split('|'); grupo = clean(p[0]) || 'Personal'; url = p.slice(1).join('|').trim() }
      if (!/^https?:\/\//i.test(url)) continue
      if (addFeed(state, { url, origen: 'personal', grupo, cap: 100, confianza: 1 })) n++
    }
  } catch {}
  return n
}

function candidatoDeLista(it, feed) {
  const nuevo = makeItem(it, feed)
  // Copia de un canal hispano que llega sin pais ("PY | Paraguay TV", grupo "ECUADOR"): se le reconoce antes del filtro de idioma, que si no la bota.
  if (!nuevo.pais && tipoCandidato(nuevo) === 'tv' && !Titulos.esPortugues(nuevo.title)) {
    const c = Canales.reconocerPais(nuevo, it.group || it.attrs?.['group-title'] || '', LOCALES, claveRespaldo, PUBLICADOS)
    if (c) { nuevo.pais = c; nuevo.paisNombre = PAISES[c] || c.toUpperCase(); nuevo.region = regionDe(c, nuevo.group) }
  }
  const excluido = grupo => bloqueado(grupo, nuevo.title, nuevo.fuente, nuevo.pais, it.url, nuevo.region)
  if (excluido(it.group || it.attrs?.['group-title']) || excluido(nuevo.group)) return null
  return nuevo
}

// Preferir rutas de otros dominios antes de repetir el servidor principal.
function diversificar(principal, urls, calidad) {
  const host = u => { try { return new URL(u).hostname } catch { return '' } }
  const usados = new Set([host(principal)])
  const distintos = [], repetidos = []
  for (const u of [...new Set(urls)].sort((a,b) => calidad(b)-calidad(a))) {
    const h = host(u)
    if (!h || u === principal) continue
    if (usados.has(h)) repetidos.push(u)
    else distintos.push(u)
    usados.add(h)
  }
  return distintos.concat(repetidos).slice(0,10)
}

async function processFeed(feed, items) {
  if (fuenteBloqueada(feed.url) || fuenteBloqueada(feed.origen)) { feed.retirada = true; feed.bloqueada = true; return }
  feed.last = now
  feed.rondas = (feed.rondas || 0) + 1
  if (items && Object.keys(items).length >= MAX_ITEMS) { feed.error = 'tope de items'; return }
  let txt
  try {
    txt = await getText(feed.url, 18000, { accept: 'text/plain, application/x-mpegURL, */*' })
  } catch (e) {
    feed.motivo = reasonOf(e)
    feed.error = clean(e.message)
    return
  }
  const first = txt.trimStart().split(/\r?\n/, 1)[0] || ''
  if (!/^#EXTM3U/i.test(first)) {
    feed.motivo = 'sin_cabecera'
    feed.error = 'Sin cabecera #EXTM3U'
    return
  }
  let parsed
  try { parsed = parseM3U(txt, feed.url) } catch { feed.error = 'Error de parseo'; return }
  if (feed.objetivo) { // lista hallada buscando un titulo concreto: primero ese titulo y pocos mas
    const objs = [], resto = []
    for (const it of parsed) (baseTitulo(it.title) === feed.objetivo ? objs : resto).push(it)
    parsed = [...objs, ...resto.slice(0, 15)]
  }
  feed.error = ''
  feed.motivo = ''
  // Las listas de peliculas entran completas (prioridad maxima); el resto con su tope normal.
  const esPelis = /pel[ií]cula|movie|cine|film/i.test(String(feed.grupo || '') + ' ' + String(feed.url || ''))
  const cap = esPelis ? Math.max(feed.cap || 60, 1500) : (feed.cap || 60)
  let added = 0
  for (const it of parsed) {
    if (added >= cap) break
    if (items[it.url] && items[it.url].fuente === feed.url && !items[it.url].audio && it.attrs?.['tvg-language']) {
      items[it.url].audio = clean(it.attrs['tvg-language']).slice(0,60)
    }
    if (!/^https?:\/\//i.test(it.url) || items[it.url]) continue
    const nuevo = candidatoDeLista(it, feed)
    if (!nuevo) continue
    if (Object.keys(items).length >= MAX_ITEMS) break
    items[it.url] = nuevo
    added++
  }
  feed.agregados = (feed.agregados || 0) + added
}

const esEspanol = x => x.idioma === 'es' || ['Chile', 'Latinoamérica', 'España', 'Español'].includes(x.region) || /espa|doblada|latino|castellano|spanish/i.test(((x.group || '') + ' ' + (x.title || '')).toLowerCase())
const esHispano = x => esEspanol(x) || esLatino(x)

// Prioridad de contenido VOD: latino (+3) > español (+1); estreno reciente (+2/+1); HTTPS (+1).
const ANIO = new Date().getFullYear()
const anioDe = x => {
  const y = +x.year
  if (y >= 1900 && y <= ANIO + 1) return y
  const t = String(x.title || '')
  const p = t.match(/\((19\d{2}|20\d{2})\)/)
  if (p && +p[1] <= ANIO + 1) return +p[1]
  for (const m of t.matchAll(/\b(19\d{2}|20\d{2})\b/g)) {
    if (+m[1] > ANIO + 1) continue // 2049 de "Blade Runner 2049" o un numero de canal
    if (m.index === 0 && /^\s*[-–]/.test(t.slice(4))) continue // "2081 - Canal"
    return +m[1]
  }
  return 0
}
const esLatino = x => (x.pais !== 'br' && LATAM.has(x.pais)) || /latino|latam|latinoam|mexic|argentin|chilen|colomb|peruan|venezol/i.test(((x.group || '') + ' ' + (x.title || '')).toLowerCase())
const esVod = x => /^(pel|cin|serie)/i.test(String(x.group || '')) || /series|pel[ií]culas|cine/i.test(String(x.group || ''))
function puntaje(x) {
  const p = PRIORIDADES.pesos
  const y = anioDe(x)
  let r = 0
  if (y) {
    if (y >= ANIO) r = p.anioActual
    else if (y >= ANIO - 1) r = p.anio1
    else if (y >= ANIO - 2) r = p.anio2
    else if (y >= ANIO - 3) r = p.anio3
    else if (y >= ANIO - 5) r = p.anio5
    else if (y >= ANIO - 10) r = p.anio10
    else r = p.antiguo
  }
  return (esLatino(x) ? p.latino : esEspanol(x) ? p.espanol : 0) +
    (x.subtitulos ? p.subtitulos : 0) + r +
    (/^https:/i.test(x.url || '') ? p.https : 0)
}

const RE_PELICULA = new RegExp(PRIORIDADES.gruposPelicula || 'movie|pel[ií]cula|cine|film', 'i')
const esCanalPelicula = x => RE_PELICULA.test(x.group || '')
function prioridadCanal(x) {
  const p = PRIORIDADES.pesos
  let s = 0
  if (x.region === REGION_ORDEN[0] || x.region === REGION_ORDEN[1] || esLatino(x)) s += p.latino
  else if (x.region === REGION_ORDEN[2] || x.region === REGION_ORDEN[3] || esEspanol(x)) s += (p.espanol || 1) * 3
  if (esCanalPelicula(x)) s += p.peliculaCanal
  else if (/deport|sport|notici|news|infantil|kids|document|music|música|cultur|comedia|comedy|religio|animaci|educaci|education|viaje|travel/i.test(x.group || '')) s += 2
  return s
}

// Revisa lo publicado como pelicula y avisa de lo sospechoso (relleno, trailers, numeros de canal, años imposibles, titulos repetidos).
const RE_SOSPECHOSO = /\b(sin se[ñn]al|no signal|offline|stand ?by|placeholder|test pattern|trailer|teaser|making of|tutorial|samples?)\b/i
function controlCalidad(live) {
  const peli = live.filter(x => tipoCandidato(x) === 'peliculas')
  const cuenta = {}
  for (const x of peli) { const k = String(x.title || '').toLowerCase().replace(/[^a-z0-9]/g, ''); cuenta[k] = (cuenta[k] || 0) + 1 }
  const sosp = peli.filter(x => RE_SOSPECHOSO.test(x.title || '') || (/^\s*\d{1,4}\s*[-–—]\s+\S/.test(x.title || '') && !/\((19|20)\d{2}\)/.test(x.title || '')) || +x.year > ANIO + 1 || cuenta[String(x.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')] > 4)
  return { peliculas: peli.length, sospechosos: sosp.length, alerta: sosp.length > 0, ejemplos: sosp.slice(0, 6).map(x => String(x.title || '').slice(0, 60)) }
}
function tipoCandidato(x) {
  const g = (x.group || '').toLowerCase()
  if (/^\s*\d{1,4}\s*[-–—]\s+\S/.test(x.title || '') && !/\((19|20)\d{2}\)/.test(x.title || '')) return 'tv'
  if (/\b(making of|detr[aá]s de c[aá]maras|behind the scenes|entrevista a|relaja tu mente|tutorial)\b/i.test(x.title || '')) return 'tv' // extras y videos que no son peliculas // "2081 - Canal X": numero de canal, no pelicula
  if (/series|serie/.test(g) || episode(x.title) || /\b(episodio|episode|capitulo|capítulo|temporada|season)\s*\d+[a-z]?\b/i.test(x.title || '') || /\bt\d{1,2}\s*e\d{1,3}\b/i.test(x.title || '')) return 'series'
  if (/pel|cin|movie|film/.test(g) || /pel|cin|movie|film/.test((x.title || '').toLowerCase())) return 'peliculas'
  if (/\.(mp4|mkv|webm|m4v|mov)$/i.test(x.url)) return 'peliculas'
  return 'tv'
}

function planesSeries(items) {
  const map = new Map()
  for (const x of Object.values(items)) {
    const p = episode(x.title)
    if (!p) continue
    const id = key(p.name) + '/' + p.s
    if (!map.has(id)) map.set(id, { name: p.name, s: p.s, seen: new Set() })
    map.get(id).seen.add(p.e)
  }
  const out = []
  for (const { name, s, seen } of map.values()) {
    const last = Math.max(...seen)
    for (let i = 1; i <= last + 1; i++) {
      if (!seen.has(i)) out.push({ name, code: 'S' + String(s).padStart(2, '0') + 'E' + String(i).padStart(2, '0'), gap: i <= last })
    }
  }
  return out.sort((a, b) => Number(b.gap) - Number(a.gap)).slice(0, 12)
}

// No usar una edición de otro año o idioma como respaldo automático.
function claveRespaldo(x) {
  const vod = Versiones.respaldo({t:x.title,g:x.group,f:x.formato,y:anioDe(x),audio:x.audio})
  if (vod) return vod
  const k = Canales.claveCanal(x.title, baseTitulo)
  return k ? (IDENTIDAD ? Canales.aplicarContexto(k, x, IDENTIDAD) : k) : 'u:' + normUrl(x.url)
}
// Identidad de los canales segun lo que hay publicado: separa homonimos de paises distintos (TVN de Chile y de Dominicana) y une nombres del mismo canal.
let IDENTIDAD = null, LOCALES = null, PUBLICADOS = null
function prepararIdentidad(items) {
  IDENTIDAD = null
  const tv = Object.values(items).filter(x => !['peliculas', 'series', 'documentales'].includes(tipoCandidato(x)))
  const sano = x => x.ok && (x.fails || 0) < 5 && now - x.ok <= 120 * HOUR
  const ctx = Canales.contexto(tv, claveRespaldo, sano)
  IDENTIDAD = ctx
  LOCALES = Canales.locales(tv.filter(sano), claveRespaldo)
  PUBLICADOS = new Set(tv.filter(sano).map(claveRespaldo))
  return { unidos: ctx.alias.size, separados: ctx.separa.size, locales: LOCALES.size }
}

function ordenarLive(live) {
  return live.slice().sort((a, b) =>
    (esVod(a) ? 1 : 0) - (esVod(b) ? 1 : 0) ||
    (esVod(a) ? (((esCanalPelicula(b) ? 1 : 0) - (esCanalPelicula(a) ? 1 : 0)) || (anioDe(b) - anioDe(a)) || (esHispano(b) ? 1 : 0) - (esHispano(a) ? 1 : 0) || (puntaje(b) - puntaje(a))) : 0) ||
    regionIdx(a.region) - regionIdx(b.region) ||
    (a.region || '').localeCompare(b.region || '', 'es') ||
    (a.paisNombre || '').localeCompare(b.paisNombre || '', 'es') ||
    (esCanalPelicula(a) ? 0 : 1) - (esCanalPelicula(b) ? 0 : 1) ||
    (a.group || '').localeCompare(b.group || '', 'es') ||
    b.first - a.first ||
    a.title.localeCompare(b.title, 'es', { numeric: true }))
}

function buildCatalog(live, report, now) {
  const datos = live.map(x => ({
    t: x.title,
    u: x.url,
    g: x.group || 'General',
    r: x.region || 'Internacional',
    p: x.paisNombre || 'Internacional',
    l: PORTADA(x),
    f: x.formato || '',
    ...(x.audio ? {audio:x.audio} : {}),
    ...(x.sinIdr ? {d:1} : {}),
    s: x.subtitulos ? 1 : 0,
    c: x.cors === false ? 1 : 0,
    a: x.alt || [],
    y: anioDe(x),
    n: x.first || 0
  }))
  const json = JSON.stringify(datos).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
  const regiones = [...new Set(datos.map(x => x.r))].sort((a, b) => regionIdx(a) - regionIdx(b))
  const paises = [...new Set(datos.map(x => x.p))].sort((a, b) => a.localeCompare(b, 'es'))
  const grupos = [...new Set(datos.map(x => x.g))].sort((a, b) => a.localeCompare(b, 'es'))
  const opt = arr => arr.map(v => '<option>' + v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;') + '</option>').join('')
  const fecha = new Date(now).toLocaleString('es-CL', { timeZone: 'America/Santiago' })
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Mi lista IPTV</title><style>
*{box-sizing:border-box}body{margin:0;background:#0c131c;color:#eef3fb;font:15px/1.4 system-ui,Segoe UI,sans-serif}
header{padding:20px 18px 10px;max-width:1100px;margin:auto}h1{margin:0 0 4px;font-size:24px;color:#79e4c5}
p,small{color:#9fb1c5;margin:4px 0}a{color:#79e4c5}.links{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}
.links a{background:#182638;border:1px solid #31465f;border-radius:10px;padding:8px 12px;text-decoration:none;font-size:13px}
main{max-width:1100px;margin:auto;padding:0 18px 50px}
.filtros{position:sticky;top:0;z-index:5;background:#0c131c;padding:12px 0;display:grid;grid-template-columns:1fr repeat(3,minmax(0,150px));gap:8px}
input,select{width:100%;min-width:0;background:#182638;color:#fff;border:1px solid #31465f;border-radius:10px;padding:10px;font:inherit}
@media(max-width:720px){.filtros{grid-template-columns:1fr 1fr}input{grid-column:1/-1}}
#resumen{display:block;margin:6px 0 14px;color:#9fb1c5;font-size:13px}
h2{font-size:18px;margin:26px 0 4px;color:#79e4c5;border-bottom:1px solid #22344a;padding-bottom:6px}
h3{font-size:15px;margin:16px 0 6px;color:#c8d6e8}
.item{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid #1b2a3c}
.item img{width:38px;height:28px;object-fit:contain;background:#152233;border-radius:6px;flex:none}
.item .tx{flex:1;min-width:0}.item .tt{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.item .sub{font-size:12px;color:#8fa3b9}
.item button,.item a.btn{flex:none;background:#182638;color:#79e4c5;border:1px solid #31465f;border-radius:8px;padding:6px 9px;font-size:12px;text-decoration:none;cursor:pointer}
mark{background:#254a45;color:#fff;border-radius:3px;padding:0 2px}
</style></head><body>
<header><h1>Mi lista IPTV</h1>
<p>Actualizada: ${fecha} &middot; ${datos.length} titulos validos &middot; ordenada por region y pais</p>
<div class="links"><a href="./">Reproductor</a><a href="sistema.html">Panel</a><a href="lista.m3u">Descargar lista.m3u</a><a href="epg/chile.xml.gz">EPG Chile</a><a href="epg/mundo.xml.gz">EPG Mundo</a><a href="generador-informe.json">Informe</a></div></header>
<main><section class="filtros"><input id="q" type="search" placeholder="Buscar titulo o grupo" aria-label="Buscar"><select id="r" aria-label="Region"><option value="">Todas las regiones</option>${opt(regiones)}</select><select id="p" aria-label="Pais"><option value="">Todos los paises</option>${opt(paises)}</select><select id="g" aria-label="Grupo"><option value="">Todos los grupos</option>${opt(grupos)}</select></section>
<output id="resumen"></output><div id="lista"></div></main>
<script id="datos" type="application/json">${json}</script>
<script>
(function(){
const datos=JSON.parse(document.getElementById('datos').textContent);
const q=document.getElementById('q'),sr=document.getElementById('r'),sp=document.getElementById('p'),sg=document.getElementById('g'),out=document.getElementById('lista'),res=document.getElementById('resumen');
const norm=t=>String(t).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');
const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const marca=(texto,terms)=>{if(!terms.length)return esc(texto);let s=esc(texto);for(const t of terms){const i=s.toLowerCase().indexOf(t);if(i>=0)s=s.slice(0,i)+'<mark>'+s.slice(i,i+t.length)+'</mark>'+s.slice(i+t.length)}return s};
function pintar(){
 const terms=norm(q.value).split(/\\s+/).filter(Boolean).slice(0,5);let n=0;
 const porRegion=new Map();
 for(const x of datos){
  if(sr.value&&x.r!==sr.value)continue;if(sp.value&&x.p!==sp.value)continue;if(sg.value&&x.g!==sg.value)continue;
  if(terms.length){const hay=norm(x.t+' '+x.g+' '+x.p);if(!terms.every(t=>hay.includes(t)))continue}
  n++;if(!porRegion.has(x.r))porRegion.set(x.r,new Map());const mp=porRegion.get(x.r);if(!mp.has(x.p))mp.set(x.p,[]);mp.get(x.p).push(x);
 }
 let html='';
 for(const [region,paises] of porRegion){html+='<section><h2>'+esc(region)+'</h2>';
  for(const [pais,items] of paises){html+='<h3>'+esc(pais)+' <small>('+items.length+')</small></h3>';
   for(const x of items){html+='<div class="item">'+(x.l?'<img loading="lazy" src="'+esc(x.l)+'" alt="">':'')+'<div class="tx"><span class="tt">'+marca(x.t,terms)+'</span><span class="sub">'+esc(x.g)+(x.f?' &middot; '+esc(x.f.toUpperCase()):'')+'</span></div><button type="button" data-u="'+esc(x.u)+'">Copiar</button><a class="btn" href="'+esc(x.u)+'" target="_blank" rel="noreferrer">Abrir</a></div>'}
  }
  html+='</section>';
 }
 out.innerHTML=html||'<p>Sin resultados.</p>';res.textContent=n+' titulos';
}
out.addEventListener('click',e=>{const b=e.target.closest('button[data-u]');if(!b)return;navigator.clipboard.writeText(b.dataset.u).then(()=>{b.textContent='Copiado';setTimeout(()=>b.textContent='Copiar',1200)}).catch(()=>{})});
q.oninput=sr.onchange=sp.onchange=sg.onchange=pintar;pintar();
})();
</script></body></html>`
  return { html, datos }
}

function publish(live, state, report) {
  const sorted = ordenarLive(live)
  const lines = ['#EXTM3U']
  for (const x of sorted) {
    const attrs = []
    if (x.tvg && x.tvg.id) attrs.push('tvg-id="' + attr(x.tvg.id) + '"')
    if (x.tvg && x.tvg.name) attrs.push('tvg-name="' + attr(x.tvg.name) + '"')
    if (x.tvg && x.tvg.logo) attrs.push('tvg-logo="' + attr(x.tvg.logo) + '"')
    attrs.push('group-title="' + attr(x.group || 'General') + '"')
    const title = attr(x.title || 'Sin titulo')
    lines.push('#EXTINF:-1 ' + attrs.join(' ') + ',' + title)
    lines.push(x.url)
  }
  const content = lines.join('\r\n') + '\r\n'
  const ok = live.length > 0 && live.length >= 0.2 * (state.total || 0)
  if (ok) {
    if (fs.existsSync(FILES.out)) save(FILES.prev, fs.readFileSync(FILES.out))
    save(FILES.out, content)
    state.total = live.length
  }
  report.publicacion = ok ? 'actualizada' : 'conservada'
  return ok
}

// Poda del estado: GitHub rechaza archivos de mas de 100 MB y cada enlace pesa ~1 KB. Se borran los enlaces muertos
// (8+ fallos, sin funcionar hace 14 dias); si aun se pasa del 90 % del tope, tambien los que llevan 3+ fallos sin haber funcionado nunca.
function podarItems(items, now, tope) {
  const D = 24 * HOUR
  let quitados = 0
  for (const u of Object.keys(items)) {
    const x = items[u]
    if ((x.fails || 0) >= 8 && now - (x.ok || 0) > 14 * D && now - (x.checked || 0) > 14 * D) { delete items[u]; quitados++ }
  }
  if (Object.keys(items).length > tope * 0.9) {
    for (const u of Object.keys(items)) {
      const x = items[u]
      if (!x.ok && (x.fails || 0) >= 3) { delete items[u]; quitados++ }
    }
  }
  return quitados
}

// Cada motor corre vigilado: si falla o se cuelga, la ronda sigue con su valor de respaldo y el motor se reintenta solo.
const Supervisor = require('./supervisor.cjs')
// Cuantos enlaces probados y validos tiene cada fuente, en una sola pasada (antes se recorria todo una vez por fuente: minutos por ronda).
function rendimientoFuentes(items) {
  const m = new Map()
  for (const x of Object.values(items)) { if (!(x.checked > 0)) continue; let c = m.get(x.fuente); if (!c) m.set(x.fuente, c = [0, 0]); c[0]++; if (x.ok > 0) c[1]++ }
  return m
}

async function run() {
  const t0 = Date.now()
  // Acelerador: cuanto dura cada fase de la ronda (segundos). Sin esto no se sabe donde se va el tiempo.
  const fases = {}, tFase = { t: t0 }
  const fase = nombre => { const a = Date.now(); fases[nombre] = Math.round((a - tFase.t) / 100) / 10; tFase.t = a }
  const state = loadState()
  if (!state.pin) state.pin = {}
  const podados = podarItems(state.items || (state.items = {}), Date.now(), MAX_ITEMS)
  // Aplica las exclusiones a lo ya guardado: retira listas bloqueadas y borra sus enlaces.
  for (const f of Object.values(state.feeds || {})) {
    if (fuenteBloqueada(f.url) || fuenteBloqueada(f.origen)) { f.retirada = true; f.bloqueada = true }
    else if (f.bloqueada) { f.retirada = false; f.bloqueada = false; f.malas = 0; f.last = 0 } // ya no esta bloqueada: se reactiva
  }
  const rotacion = Fuentes.depurar(state, state.items, Date.now(), MAX_FEEDS, Vigia.pideLugar(state, 'Lista de fuentes'))
  let bloqueados = 0
  for (const [u, it] of Object.entries(state.items || {})) if (bloqueado(it.group, it.title, it.fuente, it.pais, u, it.region)) { delete state.items[u]; bloqueados++ }
  if (bloqueados) console.log('Exclusiones: ' + bloqueados + ' enlaces borrados')
  for (const it of Object.values(state.items || {})) { const t = repararTitulo(it.title); if (t !== it.title) it.title = t }
  const items = state.items
  const errors = []
  const startRound = now

  for (const f of FIXED_FEEDS) addFeed(state, { ...f, origen: f.origen, confianza: 2 })
  const personales = loadExtraFeeds(state)
  const github = await discoverGitHub(state, errors)
  let urgentes = 0 // copias que hallo la busqueda urgente y pasan a ser respaldo fijo
  const motor = (id, seg, respaldo, fn) => Vigia.descansa(state, id, now) ? Promise.resolve({ omitido: true, descansa: true, nuevos: 0, capitulos: 0, peliculas: 0, consultas: 0 }) : Supervisor.vigilar(state, id, fn, { ms: seg * 1000, respaldo, errores: errors, ahora: now })
  const fuentes = await motor('Fuentes', 150, { nuevos: 0 }, () => discoverFuentes(state, errors))
  NUEVAS_RONDA = 0
  MAX_VALIDAR = Math.max(60, Math.round(MAX_VALIDAR_BASE * Cerebro.memoria(state).carga)) // el cerebro decide cuanto validar
  SALUD = Intel.saludServidores(items, now)
  LIM = state.limites || (state.limites = {}); Limites.limpiar(LIM, now)
  COBERTURA_RESP = state.coberturaResp != null ? state.coberturaResp : 1
  NEC = Limites.necesidad(COBERTURA_RESP, 0.8) // cuanto ampliar la busqueda de fuentes y servidores
  // Retroalimentacion: lo que las apps vieron de verdad al reproducir (archivo fuera del repositorio, lo llena receptor.cjs).
  RETRO_INFO = null
  try {
    try { urgentes = Urgente.aplicar(fs.readFileSync(path.join(__dirname, '..', 'halladas.jsonl'), 'utf8'), items, now) } catch { /* todavia no hubo urgencias */ }
    const Retro = require('./retro.cjs'), fr = process.env.IPTV_REPORTES || path.join(__dirname, '..', 'reportes-app.jsonl')
    if (fs.existsSync(fr)) {
      const txt = fs.readFileSync(fr, 'utf8')
      RETRO_INFO = Retro.aplicar(items, Retro.parsear(txt, now))
      if (txt.length > 1e6) fs.writeFileSync(fr, Retro.recortar(txt, now))
    }
  } catch (e) { errors.push('Retro: ' + (e && e.message || 'error')) }
  const muertos = Intel.servidoresMuertos(SALUD)
  const cuarentena = Intel.crearCuarentena(muertos, 3)
  const code = await motor('Buscador de codigo', 120, { nuevos: 0 }, () => discoverCode(state, errors))
  const vecindario = await motor('Vecindario', 90, null, () => descubrirVecindario(state, errors))
  let identidadInfo = null
  try { identidadInfo = prepararIdentidad(items) } catch (e) { IDENTIDAD = null; LOCALES = null; errors.push('Identidad: ' + (e && e.message || 'error')) }
  RESPALDOS_INFO = await motor('Respaldos', 120, null, () => descubrirRespaldos(state, items, errors))
  const seriesDesc = motor('Series', 150, { error: 'sin respuesta', capitulos: 0 }, () => descubrirSeries(state, items, errors)) // a la vez que las demas busquedas: no alarga la ronda
  const cineDesc = motor('Cine', 150, { error: 'sin respuesta', peliculas: 0 }, () => descubrirCine(state, items, errors))
  const peliculasDesc = await motor('Peliculas', 150, null, () => discoverPeliculas(state, errors))
  const servidores = await motor('Servidores', 120, null, () => buscarServidores(state, items, errors))
  const servidoresWeb = await motor('Servidores web', 120, null, () => buscarServidoresWeb(state, items, errors))
  const api = await motor('Directorio abierto', 120, { nuevos: 0 }, () => discoverApi(state, items, errors))
  fase('descubrir')
  const pluto = await motor('Pluto', 90, 0, () => ingestPluto(state, items, errors))
  const directorio = await motor('Directorio', 90, 0, () => ingestDirectorio(state, items, errors))
  const nasa = await motor('NASA', 60, 0, () => ingestNasa(state, items, errors))
  const series = await seriesDesc, cine = await cineDesc
  const archiveAdded = 0

  const activeFeeds = Fuentes.ordenar(Object.values(state.feeds).filter(f => !f.retirada), now)
  // Las listas de peliculas se procesan en cada ejecucion (prioridad maxima); el resto por turnos.
  const esFeedPelis = f => /pel[ií]cula|movie|cine|film/i.test(String(f.grupo || '') + ' ' + String(f.url || ''))
  const feedsPelis = activeFeeds.filter(esFeedPelis).slice(0, 40)
  const feedsRonda = [...feedsPelis, ...activeFeeds.filter(f => !feedsPelis.includes(f)).slice(0, LIMITES.feedsPorRonda)]
  await pool(feedsRonda, LIMITES.feedsPool, async f => { try { await processFeed(f, items) } catch (e) { errors.push('Lista: ' + (e && e.message || 'error')) } }) // una lista rota no detiene a las demas
  fase('fuentes')

  let due = []
  let estabilizador = {}, repartoInfo = null
  let sostenidos = new Set() // enlaces que ademas de validarse deben demostrar que la transmision se sostiene
  {
    const plan = planEstabilizacion(items, state.pin, now, baseTitulo, { anioFn: x => (tipoCandidato(x) === 'peliculas' ? anioDe(x) : 0), rescate: Math.round(MAX_VALIDAR * 0.2), vigilancia: Math.round(MAX_VALIDAR * 0.15), confirmar: Math.round(MAX_VALIDAR * 0.25) })
    estabilizador = plan.resumen
    sostenidos = new Set([...plan.confirmar, ...plan.vigilancia])
    const prio = new Set(plan.lista)
    due.push(...plan.lista)
    // Cuidado extra: lo que funciona y lleva demasiado sin revisarse entra antes que lo nuevo.
    const plazo = x => (DE_ARCHIVE(x) ? 72 : tipoCandidato(x) === 'peliculas' || x.cors === false ? 3 : 6) * HOUR
    const tarde = Reparto.atrasados(Object.values(items).filter(x => !prio.has(x)), now, plazo, Math.max(0, Math.min(Math.round(MAX_VALIDAR * 0.15), MAX_VALIDAR - due.length)))
    for (const x of tarde.lista) { prio.add(x); due.push(x) }
    const candidatosDue = Object.values(items)
      .filter(x => !prio.has(x))
      .filter(x => cuarentena.permite(x)) // servidores muertos: solo un sondeo, el cupo va a los que si responden
      .filter(x => (x.fails || 0) < 8 || now - (x.checked || 0) >= REVIVIR_ENLACE)
      .filter(x => {
        if (!x.checked) return true
        if ((x.fails || 0) >= 8) return true
        if (x.fails) return now - x.checked >= Math.min(24, Math.pow(2, x.fails - 1)) * HOUR
        if (x.motivo === 'requiere_credenciales' || x.motivo === 'geobloqueado') return now - x.checked >= 24 * HOUR
        if (x.ok && DE_ARCHIVE(x)) return now - x.checked >= 72 * HOUR // archivos fijos: con mirarlos cada tres dias basta, y no se carga al Archive
        if (x.ok) return now - x.checked >= (tipoCandidato(x) === 'peliculas' || x.cors === false ? 3 : 6) * HOUR
        return true
      })
    // Motor de respaldos: entre igual prioridad, primero los candidatos de canales con una sola copia sana (o ninguna).
    let escasez = () => 0
    try {
      const mapa = Canales.escasos(Object.values(items).filter(x => !['peliculas', 'series', 'documentales'].includes(tipoCandidato(x))), claveRespaldo, now)
      escasez = x => mapa.get(claveRespaldo(x)) || 0
    } catch {}
    const cubos = { tv: [], peliculas: [], series: [] }
    for (const x of candidatosDue) cubos[tipoCandidato(x)].push(x)
    for (const k of Object.keys(cubos)) cubos[k].sort((a, b) => (a.checked || 0) - (b.checked || 0))
    const cupo = Math.max(0, MAX_VALIDAR - due.length)
    // Reparto automatico: segun pendientes y aciertos. Si el catalogo de la app ya pesa mucho, las series van mas lento.
    let mbApp = 0; try { mbApp = fs.statSync(path.join(__dirname, 'catalogo-app.json')).size / 1e6 } catch {}
    const freno = mbApp > 7 ? { series: 0.1 } : null, pend = {}
    for (const k of Object.keys(cubos)) pend[k] = cubos[k].filter(x => !x.checked).length
    const partes = Reparto.partes(state.reparto, pend, cupo, freno), quotas = {}
    for (const k of Object.keys(cubos)) quotas[k] = Math.round(cupo * partes[k])
    repartoInfo = { cuidado: due.length, atrasados: tarde.total, atrasadosProbados: tarde.lista.length, sumar: cupo, pendientes: pend, cupos: { ...quotas }, aciertoPct: Object.fromEntries(Reparto.TIPOS.map(k => [k, Math.round(100 * Reparto.acierto(state.reparto, k))])), mbApp: Math.round(mbApp * 10) / 10, freno: !!freno }
    for (const k of ['tv', 'peliculas', 'series']) {
      if (k === 'tv') {
        // Busqueda activa: entre igual prioridad, primero los canales que aun no tienen servidor fijado.
        const sinPin = x => (state.pin[baseTitulo(x.title)] ? 0 : 1)
        const prox = x => (x.cors === false || /^http:/i.test(x.url) ? 1 : 0)
        cubos.tv.sort((a, b) => prioridadCanal(b) - prioridadCanal(a) || escasez(b) - escasez(a) || sinPin(b) - sinPin(a) || prox(b) - prox(a) || (a.checked || 0) - (b.checked || 0))
        // Reserva para respaldos: mientras la cobertura este lejos de la meta, parte de la validacion va a candidatos de canales con una sola copia sana (ya hay miles de candidatos esperando).
        const nResp = Canales.cuotaRespaldo(COBERTURA_RESP, 0.8, quotas.tv)
        due.push(...Canales.elegirValidacion(cubos.tv, escasez, nResp, quotas.tv))
        continue
      }
      // Lo que hallo el buscador de peliculas ya viene confirmado: tiene un lugar fijo, para que lo antiguo no quede siempre al final de la fila.
      if (k === 'peliculas') {
        const conf = new Set(cubos[k].filter(x => x.fuente === FUENTE_CINE && !x.checked).slice(0, Math.round(quotas[k] * 0.2)))
        if (conf.size) { due.push(...conf); quotas[k] -= conf.size; cubos[k] = cubos[k].filter(x => !conf.has(x)) }
      }
      // Peliculas con una sola copia: sus otros enlaces sin probar van antes, y primero los de las que se pegan.
      if (k === 'peliculas') try {
        const libres = new Set(cubos[k]), f = new Set(Urgente.faltos(Object.values(items).filter(x => tipoCandidato(x) === 'peliculas'), { anio: anioDe, titulosEs: state.titulosEs }).filter(x => libres.has(x)).slice(0, Math.round(quotas[k] * 0.3)))
        if (f.size) { due.push(...f); quotas[k] -= f.size; cubos[k] = cubos[k].filter(x => !f.has(x)) }
      } catch (e) { errors.push('Respaldos de películas: ' + (e && e.message || 'error')) }
      // 80% por prioridad: peliculas por anio de mas nuevo a mas viejo, luego hispanas y actualidad.
      const reserva = Math.floor(quotas[k] * 0.2)
      const top = cubos[k].slice().sort((a, b) => {
        const his = k === 'peliculas' ? ((anioDe(b) - anioDe(a)) || ((esHispano(b) ? 1 : 0) - (esHispano(a) ? 1 : 0))) : 0
        return his || puntaje(b) - puntaje(a) || (a.checked || 0) - (b.checked || 0)
      }).slice(0, quotas[k] - reserva)
      const usados = new Set(top)
      const resto = cubos[k].filter(x => !usados.has(x)).slice(0, reserva)
      cubos[k] = [...top, ...resto, ...cubos[k].filter(x => !usados.has(x)).slice(reserva)]
      due.push(...cubos[k].slice(0, quotas[k]))
    }
    let i = 0
    const orden = Reparto.orden(state.reparto, freno), yaDue = new Set(due)
    while (due.length < MAX_VALIDAR && i < orden.length) {
      const k = orden[i]
      due.push(...cubos[k].filter(x => !yaDue.has(x)).slice(0, MAX_VALIDAR - due.length))
      i++
    }
  }

  const roundReasons = {}
  let checked = 0
  const pruebas = []
  await pool(due, CONCURRENCIA, async it => {
    const prueba = { it, antes: { ok: it.ok, fails: it.fails, tot: it.tot, bad: it.bad, okN: it.okN, motivo: it.motivo, checked: it.checked }, motivo: '' }; pruebas.push(prueba)
    it.checked = now
    checked++
    try {
      const res = await validate(it, { sostenido: sostenidos.has(it) })
      it.formato = res.format
      it.huella = res.huella || ''
      it.codec = res.codec || ''
      // Memoria de las ultimas 4 muestras: algunos flujos traen un IDR cada 30 s, asi que un segmento limpio no los absuelve.
      it.idrH = (((it.idrH || 0) << 1) | (res.sinIdr ? 1 : 0)) & 15
      it.sinIdr = it.idrH !== 0
      it.subtitulos = !!res.subs
      it.cors = !!res.cors
      it.ok = now
      it.fails = 0
      it.tot = (it.tot || 0) + 1
      it.okN = (it.okN || 0) + 1
      it.motivo = ''
    } catch (e) {
      it.fails = (it.fails || 0) + 1
      it.tot = (it.tot || 0) + 1
      it.bad = (it.bad || 0) + 1
      it.okN = 0
      it.motivo = prueba.motivo = reasonOf(e)
      roundReasons[it.motivo] = (roundReasons[it.motivo] || 0) + 1
    }
  })

  // Si se cayo internet o un servidor completo, esos fallos no se cuentan: los enlaces se vuelven a probar en la proxima ronda.
  let cortes = null; try { cortes = Supervisor.cortes(state, pruebas, now) } catch (e) { errors.push('Cortes: ' + (e && e.message || 'error')) }
  try { Reparto.aprender(state, pruebas.map(p => ({ tipo: tipoCandidato(p.it), estreno: !p.antes.checked, bien: !p.motivo, perdonada: !!p.motivo && (p.it.fails || 0) === (p.antes.fails || 0) }))) } catch (e) { errors.push('Reparto: ' + (e && e.message || 'error')) }
  fase('validar')
  const reparacion = await motor('Reparador', 90, null, () => repararEnlaces(items, state))
  fase('reparar')
  const senuelosMarcados = await motor('Senuelos', 60, 0, () => detectarSenuelos(items, state, baseTitulo, now))
  const fijados = actualizarFijados(state.pin, items, now, baseTitulo)

  // Reputacion por fuente: retirar fuentes nuevas que rinden muy poco.
  const rinde = rendimientoFuentes(items)
  for (const f of Object.values(state.feeds)) {
    if (f.retirada) continue
    if (f.confianza >= 2) continue
    const [probados, validos] = rinde.get(f.url) || [0, 0]
    f.probados = probados
    f.validos = validos
    if (f.probados >= 15) {
      if (f.validos / f.probados < 0.10) f.malas = (f.malas || 0) + 1
      else f.malas = 0
      if ((f.malas || 0) >= 3) { f.retirada = true; f.retiradaEn = now }
    }
  }
  const fuentesRevividas = revivirFuentes(state, now)

  const isHttps = u => /^https:\/\//i.test(u)
  // Calidad de un enlace como fuente: HTTPS, dominio (no IP cruda), CORS y validado recientemente; resta fallos.
  const calidad = u => {
    const it = items[u]
    return (isHttps(u) ? 2 : 0) + (/^https?:\/\/\d+\.\d+\.\d+\.\d+/.test(u) ? 0 : 1) +
      (it && it.ok ? 1 : 0) + (it && it.cors === false ? -1 : 0) - ((it && it.fails) || 0) * 0.5 -
      (it && it.appFalla ? 30 : 0) - // las apps reportaron fallos reales
      (it && it.med ? Medidor.ajuste(it) : 0) - // entre copias de la misma pelicula: doblada y liviana primero
      (it && it.sinIdr ? 50 : 0) // sin cuadros IDR: el navegador no lo decodifica; va despues de cualquier copia que si
  }
  const live = []
  const seenUrl = new Set()
  const porTitulo = new Set()
  const porBase = new Map()
  const candidatos = Object.values(items)
    .filter(x => x.ok && (x.fails || 0) < 5 && now - x.ok <= (DE_ARCHIVE(x) ? 240 : 120) * HOUR)
    // Un enlace sano siempre va antes que uno con fallos: si aparece una copia estable, pasa a ser la principal.
    .sort((a, b) => {
      const pt = x => calidad(x.url) + (state.pin[baseTitulo(x.title)] === x.url && !(x.med && Medidor.ajuste(x) > 5) ? 100 : 0) - ((x.fails || 0) > 0 ? 1000 : 0)
      return pt(b) - pt(a)
    })
  for (const x of candidatos) {
    asegurarGeo(x)
    if (bloqueado(x.group, x.title, x.fuente, x.pais, x.url, x.region)) continue
    const kUrl = normUrl(x.url)
    if (seenUrl.has(kUrl)) continue
    seenUrl.add(kUrl)
    const kTit = claveRespaldo(x)
    if (!porBase.has(kTit)) porBase.set(kTit, [])
    porBase.get(kTit).push(x) // todas las copias; Canales.respaldos decide cuales sirven
    if (porTitulo.has(kTit)) continue
    porTitulo.add(kTit)
    live.push(x)
  }
  // La copia fijada cede su lugar si hay otra de la misma pelicula que carga igual de bien y se ve mejor.
  live.forEach((x, i) => { if (tipoCandidato(x) === 'peliculas') live[i] = Medidor.masNitida(x, porBase.get(claveRespaldo(x)) || []) })
  // Reconstruir cada ronda para no conservar espejos vencidos.
  for (const x of live) {
    const alt = Canales.respaldos(x.url, porBase.get(claveRespaldo(x)) || [], calidad, now)
    if (alt.length) x.alt = alt
    else delete x.alt
  }

  try {
    const enVivo = live.filter(x => !['peliculas', 'series', 'documentales'].includes(tipoCandidato(x)))
    CANALES_INFO = Canales.resumen(enVivo)
    if (identidadInfo) CANALES_INFO.identidad = identidadInfo
    CANALES_INFO.sinIdr = enVivo.filter(x => x.sinIdr).length
  } catch { CANALES_INFO = null }

  fase('armar')
  // Portadas: completa las que faltan (cartel de IMDb por titulo y año; archive.org como respaldo). Un fallo aqui nunca detiene la ronda.
  let portadasInfo = { consultados: 0, hallados: 0, limite: false, enCache: 0 }
  try {
    const cachePort = state.portadas || (state.portadas = {})
    portadasInfo = await Portadas.completar(live, cachePort, {
      tipoFn: tipoCandidato, anioFn: anioDe, max: LIMITES.portadasPorRonda || 60,
      fetchImg: async u => { const r = await fetch(u, { signal: AbortSignal.timeout(9000), headers: { 'user-agent': 'Mozilla/5.0' } }); const b = Buffer.from(await r.arrayBuffer()); return r.ok && /image/i.test(r.headers.get('content-type') || '') && b.length > 1500 },
      fetchTmdb: TMDB ? consultarTmdb : undefined,
      fetchDatos: consultarWikidata,
      fetchJson: imdbRonda, // una sola consulta por titulo en la ronda, la comparten Portadas y Años
      fetchWiki: u => getJson(u, { 'user-agent': 'IPTV-lista/1.0 (uso personal)' }) // testigo para titulos en español
    })
    PORTADA = portadasInfo.aplicar
    const claves = Object.keys(cachePort)
    if (claves.length > 8000) for (const k of claves.sort((a, b) => cachePort[a].t - cachePort[b].t).slice(0, claves.length - 8000)) delete cachePort[k]
  } catch (e) { errors.push('Portadas: ' + (e && e.message || 'error')) }
  fase('portadas')
  const pelisLive = live.filter(x => tipoCandidato(x) === 'peliculas')
  const portadasResumen = { ...portadasInfo, aplicar: undefined, peliculas: pelisLive.length, sinPortada: pelisLive.filter(x => !PORTADA(x)).length }
  // Contador diario: peliculas validas hoy y cuantas se sumaron (primera vez vistas hoy). Se conservan 30 dias.
  const dia = new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })
  const inicioDia = new Date(dia + 'T00:00:00-03:00').getTime()
  const porTipoHoy = { peliculas: 0, series: 0, tv: 0 }
  let nuevasPeliculas = 0
  for (const x of live) {
    const k = tipoCandidato(x)
    porTipoHoy[k] = (porTipoHoy[k] || 0) + 1
    if (k === 'peliculas' && x.first >= inicioDia) nuevasPeliculas++
  }
  const diario = state.diario || (state.diario = {})
  diario[dia] = { peliculas: porTipoHoy.peliculas, series: porTipoHoy.series, tv: porTipoHoy.tv, nuevasPeliculas, ronda: (state.round || 0) + 1 }
  for (const d of Object.keys(diario).sort().slice(0, -30)) delete diario[d]
  const dias = Object.keys(diario).sort()
  const ayer = dias.length > 1 ? diario[dias[dias.length - 2]] : null
  const porDia = { hoy: dia, peliculas: porTipoHoy.peliculas, nuevasHoy: nuevasPeliculas, cambioVsAyer: ayer ? porTipoHoy.peliculas - ayer.peliculas : null, historial: dias.slice(-14).map(d => ({ dia: d, ...diario[d] })) }

  state.round = (state.round || 0) + 1
  const report = {
    fecha: new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' }),
    epoch: now,
    ronda: state.round,
    duracionSeg: Math.round((Date.now() - t0) / 1000),
    fases,
    fijados,
    peliculasPorDia: porDia,
    controlCalidad: controlCalidad(live),
    portadas: portadasResumen,
    inteligencia: { servidores: Object.keys(SALUD).length, servidoresMuertos: muertos.size, enCuarentenaOmitidos: cuarentena.omitidos(), vecindario, reparacion },
    estabilizador: { podados, senuelosMarcados, senuelosConocidos: Object.keys(state.senuelos || {}).length, ...estabilizador, fuentesRevividas, ...resumenRespaldo(items, baseTitulo, now) },
    servidoresWeb,
    fuentes: {
      total: Object.keys(state.feeds).length, rotacion,
      activas: Object.values(state.feeds).filter(f => !f.retirada).length,
      procesadas: feedsRonda.length,
      personales,
      descubiertas: fuentes && fuentes.nuevos ? fuentes.nuevos : 0,
      apiNuevas: api && api.nuevos ? api.nuevos : 0,
      codeNuevas: code && code.nuevos ? code.nuevos : 0,
      plutoNuevas: pluto || 0,
      directorioNuevas: directorio || 0,
      nasaNuevas: nasa || 0,
      retiradas: Object.values(state.feeds).filter(f => f.retirada).map(f => f.origen)
    },
    github,
    candidatos: Object.keys(items).length,
    pendientes: Object.values(items).filter(x => !x.checked).length,
    comprobados: checked,
    validos: live.length,
    nuevos: live.filter(x => x.first >= startRound).length,
    archivadosNuevos: archiveAdded,
    porRegion: Object.fromEntries([...new Set(live.map(x => x.region))].sort((a, b) => regionIdx(a) - regionIdx(b)).map(r => [r, live.filter(x => x.region === r).length])),
    porPais: Object.fromEntries([...new Set(live.map(x => x.paisNombre || 'Internacional'))].sort((a, b) => a.localeCompare(b, 'es')).map(p => [p, live.filter(x => (x.paisNombre || 'Internacional') === p).length])),
    porGrupo: Object.fromEntries([...new Set(live.map(x => x.group))].map(g => [g, live.filter(x => x.group === g).length])),
    formatos: Object.fromEntries([...new Set(live.map(x => x.formato))].map(f => [f, live.filter(x => x.formato === f).length])),
    rechazosRonda: roundReasons,
    errores: errors.slice(0, 40)
  }

  if (CANALES_INFO) report.canales = CANALES_INFO
  if (RESPALDOS_INFO) report.buscaRespaldos = RESPALDOS_INFO
  report.series = series
  report.cine = cine
  report.reparto = repartoInfo
  report.supervisor = Object.assign(Supervisor.resumen(state, now), { cortes })
  { // Vigia: motores que trabajan y no traen nada. Si la lista de fuentes esta llena, la culpa es de ella y no de quienes la alimentan.
    const llena = Object.keys(state.feeds).length >= MAX_FEEDS * 0.98, v = (id, r) => ({ id, busco: !!r && !r.omitido && !r.espera && !r.error && !llena, trajo: (r && r.nuevos) || 0 }), F = Object.values(state.feeds)
    report.vigia = Vigia.anotar(state, [
      { id: 'Lista de fuentes', tope: true, busco: llena, lleno: llena, trajo: llena ? 0 : F.filter(f => f.first === now).length },
      v('Buscador de codigo', code), v('Vecindario', vecindario), v('Respaldos', RESPALDOS_INFO), v('Peliculas', peliculasDesc), v('Servidores', servidores), v('Servidores web', servidoresWeb),
      { id: 'Series', busco: !!(series && series.consultas) && !(series.total >= series.tope), trajo: series ? (series.capitulos || 0) + (series.copias || 0) : 0, critico: true },
      { id: 'Cine', busco: !!(cine && cine.consultas), trajo: cine ? (cine.peliculas || 0) + (cine.copias || 0) : 0 }
    ], now)
    if (Vigia.explorar(state)) Cerebro.memoria(state).explora = 0.5
  }
  report.limites = { necesidad: NEC, cobertura: Math.round(COBERTURA_RESP * 100), fuentes: Limites.resumen(LIM, now) } // limites y ritmo de cada fuente
  report.apps = RETRO_INFO || { eventos: 0, enlaces: 0, conocidos: 0, fallando: 0 }
  try {
    report.cerebro = Cerebro.pensar(Cerebro.memoria(state), {
      ahora: now, ronda: report.ronda, validos: report.validos, nuevos: report.nuevos, comprobados: report.comprobados, duracionSeg: report.duracionSeg,
      errores: report.errores, rechazos: roundReasons, peliculas: report.peliculasPorDia && report.peliculasPorDia.peliculas,
      alertaCalidad: !!(report.controlCalidad && report.controlCalidad.alerta), fuentesNuevas: NUEVAS_RONDA, app: report.apps
    })
    report.cerebro.cargaValidar = MAX_VALIDAR
  } catch (e) { errors.push('Cerebro: ' + (e && e.message || 'error')) }
  const ok = publish(live, state, report)
  const catalog = buildCatalog(ordenarLive(live), report, now)
  save('catalogo.html', catalog.html)
  // Podcasts: corre a la vez que las portadas y los años, para no alargar la ronda.
  // Medidor de peliculas: a la par de los podcasts, cuando ya termino la validacion (asi la prueba de velocidad no compite por la conexion).
  const medidor = motor('Medidor', 75, null, () => {
    const pub = live.filter(x => tipoCandidato(x) === 'peliculas'), l = new Map()
    for (const x of pub) for (const c of [x].concat(porBase.get(claveRespaldo(x)) || [])) if (!l.has(c.url)) l.set(c.url, { it: c, clave: Medidor.clave({ t: c.title, y: anioDe(c) }), y: anioDe(c) })
    return Medidor.ronda([...l.values()], { ahora: now, max: LIMITES.medidorPorRonda || 40, ms: 45000, hilos: 4, rango: Medidor.rango })
  })
  const livianas = motor('Livianas', 60, null, () => Livianas.ronda(live.filter(x => tipoCandidato(x) === 'peliculas').map(x => ({ u: x.url, y: anioDe(x) })), state.livianas || (state.livianas = {}), { ahora: now, max: 90, ms: 50000, hilos: 6, rango: Medidor.rango, json: async u => { const r = await fetch(u, { signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'IPTV-lista/1.0 (uso personal)' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() } }))
  const podcasts = Promise.resolve().then(() => require('./podcasts.cjs').ronda(__dirname, { ms: 45000, max: 60, hilos: 5 })).catch(e => ({ error: e && e.message || 'error' }))
  // Años: busca el de las peliculas que no lo traen (antes de categorizar, porque las categorias por año lo usan).
  try {
    const Cat0 = require('./categorias.cjs'), cacheAn = state.anios || (state.anios = {})
    const gsA = Cat0.gruposSerie(catalog.datos), ordA = new Map()
    report.anios = await require('./anios.cjs').completar(catalog.datos, cacheAn, {
      tipoFn: x => Cat0.tipo(x, gsA), serieFn: x => { const si = Cat0.serieInfo(x, gsA, ordA); return si ? require('./identidad.cjs').bonito(si.n) : '' }, max: LIMITES.aniosPorRonda || 150,
      fetchJson: imdbRonda // una sola consulta por titulo en la ronda, la comparten Portadas y Años
    })
    const ks = Object.keys(cacheAn); if (ks.length > 6000) for (const k of ks.sort((a, b) => cacheAn[a].t - cacheAn[b].t).slice(0, ks.length - 6000)) delete cacheAn[k]
  } catch (e) { errors.push('Años: ' + (e && e.message || 'error')) }
  // Titulo oficial en español de las peliculas (x.te), para mostrar.
  if (TMDB) try {
    const CatT = require('./categorias.cjs'), gsT = CatT.gruposSerie(catalog.datos)
    report.titulosEspanol = await Portadas.completarTitulos(catalog.datos, state.titulosEs || (state.titulosEs = {}), { esPeli: x => CatT.tipo(x, gsT) === 'pelicula', fetchTmdb: consultarTmdb })
    const ordT = new Map()
    report.notasSeries = await Portadas.notasSeries(catalog.datos, state.titulosEs, { serieFn: x => { if (CatT.tipo(x, gsT) !== 'serie') return ''; const si = CatT.serieInfo(x, gsT, ordT); return si ? require('./identidad.cjs').bonito(si.n) : '' }, fetchTmdb: consultarTmdb })
  } catch (e) { errors.push('Títulos: ' + (e && e.message || 'error')) }
  // Carteles de series, dibujos y anime que solo traen una captura del video.
  try {
    const CatS = require('./categorias.cjs'), gsS = CatS.gruposSerie(catalog.datos), ordS = new Map()
    report.portadasSeries = await Portadas.completarSeries(catalog.datos, state.portadas || (state.portadas = {}), {
      tipoFn: x => CatS.tipo(x, gsS), serieFn: x => { const si = CatS.serieInfo(x, gsS, ordS); return si ? require('./identidad.cjs').bonito(si.n) : '' },
      fetchTmdb: TMDB ? consultarTmdb : undefined,
      fetchDatos: consultarWikidata,
      fetchJson: imdbRonda,
      fetchWiki: u => getJson(u, { 'user-agent': 'IPTV-lista/1.0 (uso personal)' }),
      fetchTv: q => getJson('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q)),
      fetchAnime: async q => {
        const r = await fetch('https://graphql.anilist.co', { method: 'POST', signal: AbortSignal.timeout(9000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query($s:String){Page(perPage:5){media(search:$s,type:ANIME){title{romaji english} synonyms coverImage{extraLarge large}}}}', variables: { s: q } }) })
        return r.ok ? r.json() : null
      }
    })
  } catch (e) { errors.push('Portadas de series: ' + (e && e.message || 'error')) }
  try { require('./categorias.cjs').aplicar(catalog.datos) } catch (e) { console.error('Aviso: categorías no aplicadas: ' + (e && e.message)) }
  // Escudo: si un tipo se desploma de una ronda a otra, se conserva lo publicado mientras los motores lo recuperan.
  try {
    const CatE = require('./categorias.cjs'), previos = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalogo.json'), 'utf8')), gsE = CatE.gruposSerie(previos.concat(catalog.datos))
    const sirve = x => { const it = items[x.u]; return !!it && (it.fails || 0) < 8 && !it.appFalla && !(it.motivo === 'no_encontrado' && it.fails >= 3) && !bloqueado(it.group, it.title, it.fuente, it.pais, it.url, it.region) }
    report.supervisor.escudo = Supervisor.escudo(state, catalog.datos, previos, x => CatE.tipo(x, gsE), sirve, now)
  } catch (e) { errors.push('Escudo: ' + (e && e.message || 'error')) }
  // Una tarjeta por pelicula: la copia doblada y liviana al frente, las demas como otras fuentes; marca las que solo estan subtituladas.
  report.medidor = await medidor
  try {
    const CatM = require('./categorias.cjs'), gsM = CatM.gruposSerie(catalog.datos), juntas = Medidor.juntar(catalog.datos, u => items[u], x => CatM.tipo(x, gsM) === 'pelicula')
    report.medidor = Object.assign(report.medidor || { medidas: 0, falla: true }, { juntas, soloSub: catalog.datos.filter(x => x.su && !x.du).length })
  } catch (e) { errors.push('Medidor: ' + (e && e.message || 'error')) }
  report.livianas = await livianas
  try { const n = Livianas.aplicar(catalog.datos, state.livianas); report.livianas = Object.assign(report.livianas || { falla: true }, { aplicadas: n }) } catch (e) { errors.push('Livianas: ' + (e && e.message || 'error')) }
  // Otros enlaces conocidos de cada pelicula, para el receptor (busqueda urgente). Fuera del repositorio.
  try {
    const CatU = require('./categorias.cjs'), gsU = CatU.gruposSerie(catalog.datos)
    const ind = Urgente.indice(catalog.datos, Object.values(items).filter(x => tipoCandidato(x) === 'peliculas'), { anio: anioDe, titulosEs: state.titulosEs, esPeli: x => CatU.tipo(x, gsU) === 'pelicula', bloqueado: x => bloqueado(x.group, x.title, x.fuente, x.pais, x.url, x.region) })
    const fijas = Urgente.sumar(catalog.datos, ind, u => items[u])
    fs.writeFileSync(path.join(__dirname, '..', 'candidatas.json'), JSON.stringify(ind)); report.urgente = { conCandidatas: Object.keys(ind).length, halladas: urgentes, respaldos: fijas }
  } catch (e) { errors.push('Urgente: ' + (e && e.message || 'error')) }
  save('catalogo.json', JSON.stringify(catalog.datos))
  try {
    const nv = require('./corto.cjs').escribir(catalog.datos, __dirname, { novedades: state.novedades || (state.novedades = {}), ahora: now, desde: u => items[u] && items[u].first }).novedades, cu = e => nv.filter(x => x.e === e).length
    report.novedades = nv.error ? nv : { estrenos: cu('e'), conCapitulos: cu('c'), nuevas: cu('n') }
  } catch (e) { console.error('Aviso: catálogo corto no generado: ' + (e && e.message)) }
  try { report.guia = { canales: require('./guia.cjs').escribir(require('./corto.cjs').armar(catalog.datos).corto.items, __dirname) } } catch (e) { errors.push('Guía: ' + (e && e.message || 'error')) }
  report.podcasts = await podcasts; if (report.podcasts.error) errors.push('Podcasts: ' + report.podcasts.error)
  try { require('./nucleo.cjs').escribir(report, catalog.datos, __dirname) } catch (e) { console.error('Aviso: núcleo no generado: ' + (e && e.message)) }
  const mem = Memoria.texto(state)
  report.memoria = { mb: mem.mb, sueltos: mem.sueltos }
  save(FILES.state, mem.texto)
  save(FILES.report, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ronda: report.ronda, candidatos: report.candidatos, comprobados: report.comprobados, validos: report.validos, publicacion: report.publicacion, porGrupo: report.porGrupo, rechazos: report.rechazosRonda }).slice(0, 700))
  if (!ok) console.error('Aviso: lista conservada por baja de validos')
}

if (require.main === module) {
  run().catch(e => {
    console.error('Error fatal: ' + e.message)
    try { save(FILES.report, JSON.stringify({ fecha: new Date().toISOString(), error: e.message }, null, 2)) } catch {}
    process.exitCode = 1
  })
}

// Servidor fijado por canal: el primero que valida bien 2 veces seguidas; se conserva mientras siga vivo (sin cambiar por uno "mejor").
// Calidad de un enlace como fuente: HTTPS, dominio (no IP cruda), CORS y validado recientemente; resta fallos.
function calidadEnlace(it, u) {
  return (/^https:\/\//i.test(u) ? 2 : 0) + (/^https?:\/\/\d+\.\d+\.\d+\.\d+/.test(u) ? 0 : 1) +
    (it && it.ok ? 1 : 0) + (it && it.cors === false ? -1 : 0) - ((it && it.fails) || 0) * 0.5 -
    (it && it.tot >= 3 ? ((it.bad || 0) / it.tot) * 2 : 0) - // estabilidad historica: penaliza enlaces que fallan a menudo
    (it && it.codec === 'hevc' ? 2 : 0) + // HEVC no lo reproduce todo navegador: mejor otra copia en H.264
    Intel.ajusteServidor(SALUD, Intel.hostDe(u)) // un servidor que casi siempre falla pesa menos; uno sano, mas
}

// Estabilizador: reparte parte de cada ronda de validacion en tres tareas, antes de las cuotas normales.
//  - rescate: titulos que ya tuvieron una fuente buena y ahora no tienen ninguna viva; se prueban TODAS sus copias (sin esperar el retroceso).
//  - vigilancia: servidores fijados, repasados a menudo para detectar un error enseguida.
//  - confirmar: servidores recien validados que aun no son estables (okN < 3), para fijarlos pronto.
// Elige los titulos mas expuestos para buscarles nuevas copias: sin fuente viva (rescate) o con una sola; peliculas y series primero, mas nuevas antes.
function titulosObjetivo(items, pin, now, baseFn, tipoFn, buscados, max) {
  const grupos = new Map()
  for (const x of Object.values(items)) {
    const k = baseFn(x.title)
    if (!k || k.length < 4) continue
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(x)
  }
  const cand = []
  for (const [k, arr] of grupos) {
    if (buscados && buscados[k] && now - buscados[k] < 24 * HOUR) continue
    const vivos = arr.filter(x => x.ok && !(x.fails || 0) && now - x.ok <= 12 * HOUR)
    const tuvoOk = arr.some(x => x.ok && now - x.ok <= 7 * 24 * HOUR)
    if (!tuvoOk) continue
    const riesgo = vivos.length === 0
    // Solo la hay subtitulada: se le busca una copia doblada aunque el enlace este sano, una vez por semana.
    const sub = !riesgo && tipoFn(vivos[0]) === 'peliculas' && vivos.every(Medidor.soloSub)
    if (sub && buscados && now - (buscados[k] || 0) < 7 * 24 * HOUR) continue
    if (!riesgo && !sub && (vivos.length >= 2 || (pin && pin[k]))) continue
    const ref = vivos[0] || arr.slice().sort((a, b) => (b.ok || 0) - (a.ok || 0))[0]
    const titulo = String(ref.title || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
    if (titulo.length < 4 || titulo.length > 60) continue
    // Capitulos sueltos no se buscan uno a uno; los archivos se buscan sin extension.
    if (/\b(cap[ií]tulo|episodio|cap\.?|temporada)\s*\d+|\bs\d{1,2}\s*e\d{1,3}\b|\b\d{1,2}x\d{1,2}\b/i.test(titulo)) continue
    const sinExt = titulo.replace(/\.(mp4|mkv|avi|webm|m3u8?)$/i, '').trim()
    const tituloLimpio = sub ? sinExt.replace(/\b(?:19|20)\d\d\b/g, ' ').replace(/\s*\b(?:\d{3,4}p\b.*|cam\b.*|sub(?:s|titulad[oa]s?)?\b.*)$/i, '').replace(/\s+/g, ' ').trim() || sinExt : sinExt
    if (tituloLimpio.length < 4) continue
    const tipo = tipoFn(ref), queja = !riesgo && tipo === 'peliculas' && (ref.appMal > 0 || Medidor.lenta(ref.med)) // una sola copia y ademas se pega: es la que mas necesita otra
    cand.push({ k, titulo: tituloLimpio, tipo, riesgo, anio: anioDe(ref) || 0, ...(sub ? { sub: true } : {}), ...(queja ? { queja: true } : {}) })
  }
  const peso = c => (c.riesgo ? 100000 : 0) + (c.queja ? 80000 : 0) + (c.sub ? 50000 : 0) + (c.tipo === 'peliculas' ? 30000 : c.tipo === 'series' ? 20000 : 0) + c.anio
  cand.sort((a, b) => peso(b) - peso(a))
  return cand.slice(0, max)
}

// Busqueda activa de servidores: para cada titulo expuesto, busca su nombre en listas M3U de GitHub y agrega esas listas como fuentes.
async function buscarServidores(state, items, errors) {
  const token = githubToken()
  if (!token) return { omitido: true, nuevos: 0 }
  if (!Limites.libre(LIM, 'github-codigo', now)) return { omitido: true, nuevos: 0, espera: true }
  if (!state.buscados) state.buscados = {}
  for (const k of Object.keys(state.buscados)) if (now - state.buscados[k] > 7 * 24 * HOUR) delete state.buscados[k]
  const objetivos = titulosObjetivo(items, state.pin || {}, now, baseTitulo, tipoCandidato, state.buscados, Limites.consultas(LIMITES.servidoresConsultas || 6, NEC, LIM, 'github-codigo', 14))
  const headers = { authorization: 'Bearer ' + token }
  let nuevos = 0
  for (const o of objetivos) {
    state.buscados[o.k] = now
    try {
      const q = '"' + o.titulo.replace(/"/g, '') + '" extension:m3u8'
      const data = await getJson('https://api.github.com/search/code?q=' + encodeURIComponent(q) + '&per_page=20', headers)
      for (const it of (data.items || [])) {
        const repo = it.repository && it.repository.full_name
        const p = it.path || ''
        if (!repo || !/\.m3u8?$/i.test(p) || /(^|\/)(node_modules|\.git|test|tests)\//i.test(p)) continue
        const raw = 'https://raw.githubusercontent.com/' + repo + '/HEAD/' + p.split('/').map(encodeURIComponent).join('/')
        const grupo = o.tipo === 'peliculas' ? 'Películas' : o.tipo === 'series' ? 'Series' : 'TV'
        if (addFeed(state, { url: raw, origen: 'servidores:' + repo, grupo, cap: 40, confianza: 0 })) { state.feeds[raw].objetivo = o.k; nuevos++ }
      }
    } catch (e) {
      const lim = e && (e.status === 403 || e.status === 429)
      errors.push('GitHub servidores: ' + (lim ? 'limite' : (e && e.message || 'error')))
      if (lim) break
    }
    await new Promise(r => setTimeout(r, 2500))
  }
  state.busquedaServidores = { titulos: objetivos.map(o => o.titulo), nuevos, fecha: now }
  return { omitido: false, nuevos, titulos: objetivos.length }
}

// Busqueda fuera de GitHub (sin clave): GitLab y Codeberg (listas M3U en repos publicos) e Internet Archive (peliculas por titulo).
const WEB_QUERIES = ['iptv', 'm3u', 'peliculas m3u', 'iptv latino', 'iptv español', 'listas iptv', 'canales tv m3u', 'cine latino m3u', 'series latino m3u', 'series español', 'series castellano m3u', 'telenovelas m3u', 'anime latino m3u', 'caricaturas latino', 'series completas m3u', 'iptv chile', 'iptv mexico', 'iptv argentina', 'iptv colombia', 'iptv peru', 'iptv espana', 'iptv venezuela', 'iptv ecuador', 'iptv bolivia', 'iptv uruguay', 'iptv paraguay', 'iptv centroamerica', 'iptv caribe', 'tv en vivo', 'canales hd', 'deportes en vivo', 'canales infantiles', 'noticias en vivo', 'peliculas hd', 'vod latino', 'playlist tv', 'm3u8 hls', 'free tv', 'canales abiertos', 'iptv lista', 'tv latam', 'cine español', 'estrenos m3u', 'novelas m3u', 'documentales m3u', 'musica tv m3u', '24/7', 'canales 24/7', 'tv 24/7', 'iptv hbo', 'iptv cine premium', 'iptv warner amc', 'iptv deportes latino', 'iptv chile tvn mega', 'iptv mexico azteca', 'iptv espana tdt', 'peliculas 2026', 'peliculas 2025', 'estrenos 2026', 'peliculas terror latino', 'peliculas animadas latino', 'series completas latino', 'telenovelas latino', 'pluto tv latino', 'samsung tv plus latino', 'canales fast latino', 'series 24/7', 'caricaturas 24/7', 'peliculas 24/7', 'anime 24/7', 'fast channels', 'canales tematicos', 'simpsons']
async function listaForja(base, state, errors, q, nombre) {
  let nuevos = 0
  const host = nombre === 'gitea' ? 'gitea.com' : 'codeberg.org' // Codeberg y Gitea.com comparten la misma API
  const pag = 1 + (Math.floor((state.webIdx || 0) / WEB_QUERIES.length) % 3) // cada vuelta completa de consultas lee la pagina siguiente
  const repos = nombre === 'gitlab'
    ? ((await getJson('https://gitlab.com/api/v4/projects?search=' + encodeURIComponent(q) + '&order_by=last_activity_at&per_page=20&page=' + pag)) || []).map(r => ({ id: r.id, full: r.path_with_namespace, rama: r.default_branch || 'main' }))
    : (((await getJson('https://' + host + '/api/v1/repos/search?q=' + encodeURIComponent(q) + '&sort=updated&limit=15&page=' + pag)).data) || []).map(r => ({ id: r.full_name, full: r.full_name, rama: r.default_branch || 'main' }))
  for (const r of repos) {
    try {
      const archivos = nombre === 'gitlab'
        ? (await getJson('https://gitlab.com/api/v4/projects/' + r.id + '/repository/tree?recursive=true&per_page=100&ref=' + encodeURIComponent(r.rama))).map(f => ({ path: f.path, tipo: f.type === 'blob' ? 'file' : 'dir' }))
        : ((await getJson('https://' + host + '/api/v1/repos/' + r.full + '/git/trees/' + encodeURIComponent(r.rama) + '?recursive=true&per_page=200')).tree || []).map(f => ({ path: f.path, tipo: f.type === 'blob' ? 'file' : 'dir', size: f.size }))
      for (const f of archivos.filter(x => x.tipo === 'file' && /\.m3u8?$/i.test(x.path) && !/(^|\/)(node_modules|\.git|test|tests)\//i.test(x.path) && (!x.size || x.size < 8000000)).slice(0, 10)) {
        const raw = nombre === 'gitlab'
          ? 'https://gitlab.com/' + r.full + '/-/raw/' + r.rama + '/' + f.path.split('/').map(encodeURIComponent).join('/')
          : 'https://' + host + '/' + r.full + '/raw/branch/' + r.rama + '/' + f.path.split('/').map(encodeURIComponent).join('/')
        const lp = (f.path + ' ' + r.full).toLowerCase()
        const grupo = /movie|pelicula|película|cine|film|estreno/.test(lp) ? 'Películas' : /serie|tvshow/.test(lp) ? 'Series' : 'TV'
        if (addFeed(state, { url: raw, origen: nombre + ':' + r.full, grupo, cap: grupo === 'TV' ? 200 : 1500, confianza: 0 })) nuevos++
      }
    } catch (e) { if (e && (e.status === 429 || e.status === 403)) { if (!e.espera) errors.push(nombre + ' limite'); break } }
  }
  return nuevos
}

async function archivePorTitulo(state, items, errors, objetivos) {
  let nuevos = 0
  for (const o of objetivos.filter(x => x.tipo === 'peliculas').slice(0, 3)) {
    try {
      const q = 'title:("' + o.titulo.replace(/["()]/g, '') + '") AND mediatype:movies AND (language:(spa OR es OR Spanish) OR subject:(latino OR espanol OR castellano))'
      const d = await getJson('https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q) + '&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=year&rows=3&output=json')
      for (const doc of (d.response && d.response.docs) || []) {
        const meta = await getJson('https://archive.org/metadata/' + encodeURIComponent(doc.identifier))
        const f = (meta.files || []).filter(x => /\.(mp4|mkv|webm)$/i.test(x.name) && +x.size > 5e7 && +x.size < 4e9).sort((a, b) => (+a.size) - (+b.size))[0]
        if (!f) continue
        const url = 'https://archive.org/download/' + encodeURIComponent(doc.identifier) + '/' + f.name.split('/').map(encodeURIComponent).join('/')
        if (items[url]) continue
        const anio = String(doc.year || '').slice(0, 4)
        const t = clean(doc.title || o.titulo)
        const item = makeItem({ url, title: anio && !/\(\d{4}\)/.test(t) ? t + ' (' + anio + ')' : t, attrs: { 'tvg-name': t }, group: '', groupOverride: 'Películas' }, { url: 'https://archive.org', origen: 'archive-titulo', grupo: 'Películas' })
        item.group = 'Películas'
        items[url] = item
        nuevos++
      }
    } catch (e) { errors.push('Archive titulo: ' + (e && e.message || 'error')) }
  }
  return nuevos
}

async function buscarServidoresWeb(state, items, errors) {
  if (state.lastWeb && now - state.lastWeb < 8 * 60000) return { omitido: true, nuevos: 0 }
  state.lastWeb = now
  let gitlab = 0, codeberg = 0, gitea = 0, archive = 0
  const consultas = []
  const mem = Cerebro.memoria(state)
  for (const q of Cerebro.elegir(WEB_QUERIES, mem.consultas.web, Limites.consultas(2 * mem.busqueda, NEC, LIM, 'gitlab', 6), now, Math.random, mem.explora)) {
    state.webIdx = (state.webIdx || 0) + 1
    const antes = gitlab + codeberg + gitea
    consultas.push(q)
    // Cada forja con su propio reloj: la que esta en espera por un limite se salta y las demas siguen.
    if (Limites.libre(LIM, 'gitlab', now)) { try { gitlab += await listaForja('gitlab', state, errors, q, 'gitlab') } catch (e) { if (!e.espera) errors.push('GitLab: ' + (e && e.message || 'error')) } }
    if (Limites.libre(LIM, 'codeberg', now)) { try { codeberg += await listaForja('codeberg', state, errors, q, 'codeberg') } catch (e) { if (!e.espera) errors.push('Codeberg: ' + (e && e.message || 'error')) } }
    if (Limites.libre(LIM, 'gitea', now)) { try { gitea += await listaForja('gitea', state, errors, q, 'gitea') } catch (e) { if (!e.espera) errors.push('Gitea: ' + (e && e.message || 'error')) } }
    Cerebro.registrar(mem.consultas.web, q, gitlab + codeberg + gitea - antes, now); NUEVAS_RONDA += gitlab + codeberg + gitea - antes
    await new Promise(r => setTimeout(r, 1500))
  }
  const objetivos = titulosObjetivo(items, state.pin || {}, now, baseTitulo, tipoCandidato, state.buscadosWeb || (state.buscadosWeb = {}), 3)
  for (const o of objetivos) state.buscadosWeb[o.k] = now
  try { archive = await archivePorTitulo(state, items, errors, objetivos) } catch (e) { errors.push('Archive: ' + (e && e.message || 'error')) }
  state.busquedaWeb = { consultas, gitlab, codeberg, gitea, archive, fecha: now }
  return { omitido: false, nuevos: gitlab + codeberg + gitea + archive, gitlab, codeberg, gitea, archive }
}

// Un enlace que fallo 8 veces no se abandona: se reintenta cada 3 dias (un servidor caido suele volver).
const REVIVIR_ENLACE = 72 * HOUR
// Una fuente retirada por bajo rendimiento se vuelve a evaluar a los 7 dias.
const REVIVIR_FUENTE = 7 * 24 * HOUR
function revivirFuentes(state, now) {
  let n = 0
  for (const f of Object.values(state.feeds)) {
    if (!f.retirada || f.bloqueada) continue
    if (!f.retiradaEn) { f.retiradaEn = now; continue }
    if (now - f.retiradaEn >= REVIVIR_FUENTE) { f.retirada = false; f.retiradaEn = 0; f.malas = 2; f.last = 0; n++ }
  }
  return n
}

// Cuantos titulos vivos tienen respaldo (2 o mas servidores) y cuantos dependen de uno solo.
function resumenRespaldo(items, baseFn, now) {
  const por = new Map()
  for (const x of Object.values(items)) {
    if (!x.ok || (x.fails || 0) || now - x.ok > 12 * HOUR) continue
    const k = baseFn(x.title)
    if (k) por.set(k, (por.get(k) || 0) + 1)
  }
  let unaFuente = 0, conRespaldo = 0
  for (const n of por.values()) n > 1 ? conRespaldo++ : unaFuente++
  return { titulosVivos: por.size, conRespaldo, unaFuente }
}

function planEstabilizacion(items, pin, now, baseFn, opt) {
  opt = opt || {}
  const maxRescate = opt.rescate ?? 400, maxVigilancia = opt.vigilancia ?? 300, maxConfirmar = opt.confirmar ?? 500
  const MIN = 60000
  const list = Object.values(items)
  // Peliculas: primero las del anio mas nuevo, luego bajando de anio (opt.anioFn devuelve 0 si no es pelicula).
  const an = opt.anioFn || (() => 0)
  const porAnio = (a, b) => an(b) - an(a)
  const vivo = x => x.ok && !(x.fails || 0) && now - x.ok <= 12 * HOUR
  const conOk = new Set(), vivos = new Set()
  for (const x of list) {
    const k = baseFn(x.title)
    if (!k) continue
    if (x.ok && now - x.ok <= 7 * 24 * HOUR) conOk.add(k)
    if (vivo(x)) vivos.add(k)
  }
  const usados = new Set()
  const tomar = (arr, max) => {
    const out = []
    for (const x of arr) { if (out.length >= max) break; if (!usados.has(x)) { usados.add(x); out.push(x) } }
    return out
  }
  // Rescate
  const enRiesgo = new Set()
  const cand = []
  for (const x of list) {
    const k = baseFn(x.title)
    if (!k || !conOk.has(k) || vivos.has(k) || (x.fails || 0) >= 8) continue
    if (x.checked && now - x.checked < 15 * MIN) continue
    enRiesgo.add(k)
    cand.push(x)
  }
  cand.sort((a, b) => porAnio(a, b) || (a.checked ? 1 : 0) - (b.checked ? 1 : 0) || (a.fails || 0) - (b.fails || 0) || (b.ok || 0) - (a.ok || 0))
  const rescate = tomar(cand, maxRescate)
  // Vigilancia de los fijados
  const fijados = Object.values(pin || {}).map(u => items[u]).filter(x => x && !DE_ARCHIVE(x) && (!x.checked || now - x.checked >= 30 * MIN))
  fijados.sort((a, b) => porAnio(a, b) || (a.checked || 0) - (b.checked || 0))
  const vigilancia = tomar(fijados, maxVigilancia)
  // Confirmar los que aun no son estables
  const conf = list.filter(x => vivo(x) && !DE_ARCHIVE(x) && (x.okN || 0) < 3 && now - (x.checked || 0) >= 20 * MIN)
  const sinPin = x => (pin && pin[baseFn(x.title)] ? 1 : 0)
  conf.sort((a, b) => sinPin(a) - sinPin(b) || porAnio(a, b) || (b.okN || 0) - (a.okN || 0) || (a.checked || 0) - (b.checked || 0))
  const confirmar = tomar(conf, maxConfirmar)
  return { rescate, vigilancia, confirmar, lista: [...rescate, ...vigilancia, ...confirmar], resumen: { rescate: rescate.length, vigilancia: vigilancia.length, confirmar: confirmar.length, titulosEnRiesgo: enRiesgo.size } }
}
function actualizarFijados(pin, items, now, baseFn) {
  const vivo = it => it && it.ok && now - it.ok <= 120 * HOUR && (it.fails || 0) < 3
  let nuevos = 0, caidos = 0, mejoras = 0
  for (const k of Object.keys(pin)) if (!vivo(items[pin[k]])) { delete pin[k]; caidos++ }
  const mejor = {}
  for (const it of Object.values(items)) {
    if (!it.ok || (it.fails || 0) || (it.okN || 0) < 2 || now - it.ok > 24 * HOUR) continue
    const k = baseFn(it.title)
    if (!k || pin[k]) continue
    if (!mejor[k] || (it.okN || 0) > (mejor[k].okN || 0)) mejor[k] = it
  }
  for (const [k, it] of Object.entries(mejor)) { pin[k] = it.url; nuevos++ }
  // Mejora automatica: si aparece un servidor claramente mejor (>= 2 puntos de calidad, estable y sin fallos), reemplaza al fijado.
  for (const it of Object.values(items)) {
    if (!it.ok || (it.fails || 0) || (it.okN || 0) < 3 || now - it.ok > 24 * HOUR) continue
    const k = baseFn(it.title), actual = k && pin[k] && items[pin[k]]
    if (!actual || actual === it) continue
    if (calidadEnlace(it, it.url) >= calidadEnlace(actual, actual.url) + 2) { pin[k] = it.url; mejoras++ }
  }
  return { nuevos, caidos, mejoras, total: Object.keys(pin).length }
}

module.exports = {
  bloqueado, rendimientoFuentes, REGIONALES, candidatoDeLista, diversificar, claveRespaldo, prepararIdentidad, baseTitulo,
  validate,
  actualizarFijados, parseM3U, episode, key, clean, attr, tipoCandidato, regionDe, inferirGeo,
  idrTS, ordenarLive, planesSeries, validateHls, comaFueraDeComillas, repararTitulo, bloqueado, anioDe, controlCalidad, discoverPeliculas, podarItems, descubrirVecindario, repararEnlaces, senuelosReportados, codecsTS, detectarSenuelos, huellaSegmento, validateHls, planEstabilizacion, revivirFuentes, resumenRespaldo, titulosObjetivo, calidadEnlace, puntaje, anioDe, esLatino, groupFor, buildCatalog, save, FILES
}
