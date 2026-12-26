// Buscador de peliculas: encuentra peliculas en español (o subtituladas) en Internet Archive, por su API publica.
// Solo entra una pelicula si TMDB la reconoce: mismo titulo y, segun lo que se sepa, mismo año y misma duracion. Asi no entran clases, clips ni cosas mal rotuladas.
// Solo obras libres: con licencia abierta (Creative Commons o dominio publico) declarada en la ficha, o estrenadas hace mas de 95 años. Fuera las copias con marcas de sitios pirata y el cine comercial mal declarado como libre.
// Lo que entra es candidato: pasa por la misma validacion que lo demas. Estado en state.pelisBusq.
'use strict'
const Cerebro = require('./cerebro.cjs'), Series = require('./series.cjs')
const HORA = 3600000, DIA = 24 * HORA, clave = Series.clave
const plano = s => String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()

const V = 'mediatype:movies AND ', ES = 'language:(spa OR Spanish OR español OR es)', LAT = 'title:(latino OR castellano OR español)', SUB = 'title:(subtitulada OR subtitulado OR "sub español" OR "subtitulos en español")'
const CONSULTAS = [
  V + ES + ' AND title:(pelicula)', V + LAT + ' AND title:(pelicula OR film)', V + ES + ' AND subject:(pelicula OR peliculas)', V + ES + ' AND collection:(feature_films)', V + ES + ' AND subject:(cine)', V + ES + ' AND subject:(film OR movie OR "feature film")',
  V + ES + ' AND subject:("cine mexicano")', V + ES + ' AND subject:("cine argentino")', V + ES + ' AND subject:("cine español")', V + ES + ' AND subject:("cine chileno")', V + ES + ' AND subject:(chile) AND title:(pelicula)', V + ES + ' AND subject:("cine colombiano" OR "cine peruano" OR "cine venezolano" OR "cine cubano" OR "cine uruguayo")',
  V + ES + ' AND subject:(terror OR horror)', V + ES + ' AND subject:(comedia)', V + ES + ' AND subject:(drama)', V + ES + ' AND subject:(accion OR aventuras)', V + ES + ' AND subject:("ciencia ficcion")', V + ES + ' AND subject:(western)', V + ES + ' AND subject:(suspenso OR misterio OR policial)', V + ES + ' AND subject:(animacion) AND title:(pelicula)', V + ES + ' AND subject:(documental)',
  V + LAT + ' AND title:(1080p OR 720p OR dvdrip OR bdrip)', V + LAT + ' AND subject:(pelicula OR peliculas OR cine)', V + 'title:("audio latino" OR "español latino") AND subject:(pelicula OR cine OR movie)', V + SUB, V + SUB + ' AND subject:(cine OR film OR movie)',
  ...['1930 TO 1949', '1950 TO 1959', '1960 TO 1969', '1970 TO 1979', '1980 TO 1989', '1990 TO 1999', '2000 TO 2009', '2010 TO 2019', '2020 TO 2027'].map(a => V + ES + ' AND year:[' + a + '] AND subject:(cine OR pelicula OR film)')
]

// No son peliculas: series, predicas, clases, noticieros, clips; ni contenido para adultos.
const NO = /\b(temporadas?|season|capitulos?|episodios?|episode|serie|series|teleserie|telenovela|novela|miniserie|s\d{1,2}\s?e\d{1,3}|\d{1,2}x\d{2}|ova|ovas|anime completo|sermon|predica|predicas|biblia|biblica|biblico|evangelio|misa|iglesia|rosario|curso|clases?|tutorial|seminario|conferencia|charla|taller|gameplay|gaming|let'?s play|podcast|radio|radionovela|audiolibro|noticiero|noticias|telesur|informativo|entrevista|partido|futbol|campeonato|trailers?|teaser|avance|promo|promos|comerciales|tandas?|bloopers|making of|detras de camaras|como se hizo|opening|intro|soundtrack|karaoke|concierto|videoclip|escenas?|fragmento|clip|clips|mugen|rom|roms|coleccion|saga|pack|trilogia|peliculas)\b|\[\d+\s*\/\s*\d+\]/
const ADULTO = /\b(hentai|h3nt4i|xxx|porno?|erotic\w*|erotismo|softcore|sexploitation|nudis\w*|yaoi|ecchi|desnudas?)\b|\+\s*18|18\s*\+/
const VE_ES = /\b(latino|castellano|espanol|spanish|doblad[ao])\b/, ESPANOL = /\b(spa|es|spanish|espanol|castellano|latino)\b/
const OTRO = /\b(portugues|portuguese|legendado|dublado|italiano|russian subs?|english dub)\b/

const PIRATA = /\b(?:web-?\s?dl|web-?\s?rip|b[dr]-?\s?rip|dvd-?\s?rip|dvd-?\s?scr|hd-?\s?(?:cam|ts|rip)|cam-?rip|remux|x\.?26[45]|h\.?26[45]-\w+|yts|yify|rarbg|amzn|nf|dsnp|hmax|cinecalidad|cuevana|pelisplus|pelis-?\w*|gnula|repelis\w*|mega|torrent|utorrent|mkv-?\w*|netflix|hbo|disney\+?|amazon prime|estreno|estrenos)\b/
const VIEJA = new Date().getFullYear() - 96, LIBRE = /creativecommons\.org|publicdomain/i
/** ¿Es una obra libre? det: datos de TMDB (recaudacion y presupuesto delatan cine comercial con una licencia falsa). */
const libre = (md, anio, det) => (anio > 0 && anio <= VIEJA) || (LIBRE.test(String(md && md.licenseurl || '')) && !((det && det.revenue > 0 || det && det.budget > 5e6) && anio >= 1960))

const RUIDO = /[\s:,\-–—.|/]*(?:\b(?:pel[ií]cula|film)\s+(?:completa|colombiana|mexicana|argentina|chilena|espa[ñn]ola|peruana|cubana|venezolana|en\s|de\s+acci[oó]n)|\b(?:peli|pel[ií]cula|movie)?\s*completa\b|\b(?:en\s+)?(?:audio\s+)?(?:espa[ñn]ol|latino|castellano|spanish)\b|\baudio\b|\bdoblad[ao]\b|\bsubt?(?:itul\w*|s|ts?)?\b|\b(?:1080|720|576|540|480|406|360|240)\s?[pi]?\b|\b(?:full\s*)?hd\b|\b(?:dvd|bd|br|web|tv|vhs|hd)\s?-?rip\b|\b(?:dvd|vhs|blu-?ray|bluray|mkv|mp4|avi|x26[45]|h26[45]|remux|web-?dl|remasteri\w*|restaurad[ao])\b|\bonline\b)/i
const LIBRES = ' AND (licenseurl:(*creativecommons* OR *publicdomain*) OR year:[1890 TO ' + VIEJA + '])'
/** Titulos posibles (del mas al menos probable) y año, segun el nombre de la ficha. */
function nombrePeli(titulo) {
  let s = String(titulo || '').normalize('NFC').replace(/[\u25A0-\u27BF\uFE0F|¦•·¨"“”«»#]|\p{Extended_Pictographic}/gu, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const tope = new Date().getFullYear() + 1, anios = [...s.matchAll(/(?<!\d)((?:19[1-9]|20[0-3])\d)(?!\d|p\b)/g)].filter(m => +m[1] <= tope && m.index > 0)
  const par = /[(\[]\s*((?:19[1-9]|20[0-3])\d)\s*[)\]]/.exec(s), anio = par ? +par[1] : anios.length ? +anios[anios.length - 1][1] : 0
  s = s.replace(/^\s*(?:(?:ver|descargar|mira|utorrent|pel[ií]cula|peli|film|cine)\b[\s:\-–—]*)+(?=\S{2})/i, '')
  const alias = [...s.matchAll(/\(([^()]{3,60})\)/g)].map(m => m[1].trim()).filter(x => /\p{L}{3}/u.test(x) && !/\d{3}/.test(x) && x.search(RUIDO) !== 0)
  let k = anio ? s.search(new RegExp('[\\s(\\[\\-–—.,:]*' + anio)) : -1; if (k >= 2) s = s.slice(0, k)
  s = s.replace(/\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}/g, ' '); k = s.search(RUIDO); if (k >= 2) s = s.slice(0, k)
  const pule = x => x.replace(/^[\s\-–—:.,'’/(\[]+|[\s\-–—:.,'’/(\[]+$/g, '').replace(/\s+/g, ' ').trim()
  s = pule(s); const l = [s, ...s.split(/\s*\/\s*|\s+[-–—]\s+|\s+aka\s+/i).map(pule), ...alias.map(pule)]
  return { l: [...new Set(l)].filter(x => clave(x).length > 1).slice(0, 4), anio }
}

const uno = x => Array.isArray(x) ? x.join(' ') : String(x || '')
/** ¿La ficha parece una pelicula en español o subtitulada? Devuelve su puntaje, o 0. */
function puntaje(d) {
  const t = plano(d.title), tm = plano(uno(d.subject)), id = plano(d.identifier), l = plano(uno(d.language))
  if (!t || /^(tiktok|youtube|twitter|instagram|facebook|telesur|tv-)/.test(id) || NO.test(t) || ADULTO.test(t + ' ' + tm) || OTRO.test(t) || PIRATA.test(t + ' ' + id.replace(/[._]+/g, ' '))) return 0
  if (!ESPANOL.test(l) && !VE_ES.test(t) && !/\bsubt?(itulad[ao]s?|itulos)?\b.*\besp/.test(t)) return 0
  const n = nombrePeli(d.title); if (!n.l.length) return 0
  const cine = /\b(pelicula|peliculas|cine|film|films|movie|movies|largometraje|feature)\b/.test(t + ' ' + tm); if (!cine && !n.anio) return 0
  return Math.round((2 + Math.log10(1 + (+d.downloads || 0)) * 2 + (n.anio ? 3 : 0) + (n.anio >= 2000 ? 1 : 0) + (cine ? 1 : 0) + (/\b(chile|chilena|chileno)\b/.test(t + ' ' + tm) ? 3 : 0) + (/\blatino\b/.test(t + ' ' + tm) ? 1 : 0)) * 10) / 10
}

/** El video de la pelicula dentro de la ficha: uno solo y largo. Devuelve { f, seg } o null. */
function archivo(files) {
  const base = new Map()
  for (const f of files || []) {
    const n = String(f.name || ''), ext = (/\.(mp4|m4v|webm|mkv)$/i.exec(n) || [])[1]; if (!ext || String(f.private) === 'true') continue
    const mb = +f.size / 1e6, seg = /:/.test(f.length || '') ? String(f.length).split(':').reduce((a, b) => a * 60 + +b, 0) : +f.length || 0
    if (!(mb >= 80 && mb <= 4000) || (seg ? seg < 2700 || seg > 18000 : mb < 200)) continue
    const k = n.replace(/\.(mp4|m4v|webm|mkv)$/i, '').replace(/\.ia$/i, ''), rango = /\.ia\.mp4$/i.test(n) ? 0 : /mp4|m4v/i.test(ext) ? (/h\.264/i.test(f.format) ? 1 : 2) : /webm/i.test(ext) ? 3 : 4
    const v = base.get(k); if (!v || rango < v.rango) base.set(k, { f: n, rango, seg: seg || (v && v.seg) || 0 }); else if (!v.seg) v.seg = seg
  }
  return base.size === 1 ? [...base.values()][0] : null // varias peliculas o partes en una ficha: no se sabe cual es cual
}

/** Candidatas de TMDB con el mismo titulo. Con año, a lo mas uno de diferencia. */
function mismas(j, nombre, anio) {
  const k = clave(nombre)
  return ((j && j.results) || []).filter(x => !x.adult && (clave(x.title) === k || clave(x.original_title) === k)).map(x => ({ id: x.id, n: x.title, o: x.original_title, a: +String(x.release_date || '').slice(0, 4) || 0, v: x.vote_count || 0, es: x.original_language === 'es' }))
    .filter(x => x.a && (!anio || Math.abs(x.a - anio) <= 1)).sort((a, b) => (anio ? Math.abs(a.a - anio) - Math.abs(b.a - anio) : 0) || b.v - a.v).slice(0, 3)
}
/** Confirma la identidad con la duracion. Sin año en el titulo, la duracion tiene que calzar casi justa. */
const calza = (seg, min, conAnio) => conAnio ? !seg || !min || Math.abs(seg / 60 - min) <= Math.max(10, min * 0.15) : !!seg && !!min && Math.abs(seg / 60 - min) <= Math.max(4, min * 0.05)

async function identificar(titulo, seg, dep) {
  const b = nombrePeli(titulo)
  for (const n of b.l) {
    for (const c of mismas(await dep.tmdb(n), n, b.anio)) { const d = await dep.detalle(c.id); if (d && !d.adult && calza(seg, d.runtime, b.anio > 0)) return Object.assign(c, { det: d }) }
  }
  return null
}

/** Cuanto trabajar: mas si la cola esta corta, menos si la fuente se queja. */
function esfuerzo(e) {
  const lim = (x, a, b) => Math.max(a, Math.min(b, Math.round(x))), cola = Object.keys(e.cola || {}).length, r = e.ritmo || 1, seco = (e.secas || 0) >= 3
  return { consultas: lim(4 * r * (cola < 80 ? 2 : cola > 800 ? 0.5 : 1), 1, 10), fichas: lim(24 * r, 8, 48), explora: seco ? 0.6 : null }
}

/**
 * Una pasada. dep: { json(url), tmdb(nombre), detalle(id), agregar({url,titulo,anio}) -> bool, copias: Map 'clave|año' -> copias sanas, total }
 * op: { ahora, consultas, fichas, tope, ms, azar }
 */
async function ronda(state, dep, op) {
  const e = state.pelisBusq || (state.pelisBusq = {}); e.v = 1; for (const k of ['cola', 'vistos', 'pag', 'apr', 'tem']) e[k] = e[k] || {}
  op = Object.assign({ tope: 6000, ms: 75000, azar: Math.random }, esfuerzo(e), op); const ahora = op.ahora || Date.now(), ini = Date.now(), queda = () => Date.now() - ini < op.ms
  const mem = Cerebro.memoria(state), reg = mem.consultas.cine || (mem.consultas.cine = {}), copias = dep.copias || new Map(), r = { consultas: 0, halladas: 0, fichas: 0, peliculas: 0, copias: 0, descartadas: 0, errores: 0, nombres: [] }
  let limite = false, sinTmdb = false; const error = x => { if (x && (x.status === 429 || x.status === 403)) limite = true; r.errores++; r.ultimoError = String(x && x.message || 'error').slice(0, 80) }
  if (!dep.tmdb || !dep.detalle) return { sinClave: true, peliculas: 0 } // sin TMDB no hay como confirmar que es: mejor no sumar nada
  for (const id in e.vistos) if (e.vistos[id] <= ahora) delete e.vistos[id]
  await Promise.all(Cerebro.elegir(CONSULTAS.concat(Object.keys(e.apr)), reg, op.consultas, ahora, op.azar, op.explora || mem.explora).map(async q => {
    const p = e.pag[q] || (e.pag[q] = { d: 1, n: 1, u: 0 }), nuevo = p.u % 3 === 2, pg = nuevo ? p.n : p.d; let n = 0
    try {
      const j = await dep.json('https://archive.org/advancedsearch.php?output=json&rows=100&page=' + pg + '&sort%5B%5D=' + encodeURIComponent(nuevo ? 'publicdate desc' : 'downloads desc') + ['identifier', 'title', 'language', 'downloads', 'subject'].map(f => '&fl%5B%5D=' + f).join('') + '&q=' + encodeURIComponent(q + LIBRES))
      const docs = (j.response && j.response.docs) || []; r.consultas++; p.u++; const sig = docs.length < 100 || pg >= 60 ? 1 : pg + 1; if (nuevo) p.n = Math.min(sig, 3); else p.d = sig
      for (const d of docs) { if (e.vistos[d.identifier] || e.cola[d.identifier]) continue; const x = puntaje(d); if (!x) { e.vistos[d.identifier] = ahora + 180 * DIA; continue } e.cola[d.identifier] = [x, String(d.title).slice(0, 160)]; n++ }
      r.halladas += n; Cerebro.registrar(reg, q, n, ahora)
    } catch (x) { error(x) }
  }))
  const lista = Object.entries(e.cola).sort((a, b) => b[1][0] - a[1][0]); let i = 0, total = dep.total || 0
  const una = async () => {
    while (i < lista.length && r.fichas < op.fichas && total < op.tope && queda() && !limite && !sinTmdb) {
      const [id, [, titulo]] = lista[i++]; r.fichas++
      const fuera = dias => { delete e.cola[id]; e.vistos[id] = ahora + dias * DIA }
      try {
        const m = await dep.json('https://archive.org/metadata/' + encodeURIComponent(id)), md = m.metadata || {}
        const a = m.is_dark || md['access-restricted-item'] === 'true' || ADULTO.test(plano(uno(md.subject) + ' ' + uno(md.description))) ? null : archivo(m.files); if (!a) { r.descartadas++; fuera(120); continue }
        let q; try { q = await identificar(titulo, a.seg, dep) } catch (x) { sinTmdb = true; error({ message: 'TMDB: ' + (x && x.message || 'error') }); continue } // la ficha sigue en cola
        if (!q || PIRATA.test(plano(a.f).replace(/[._]+/g, ' ')) || !libre(md, q.a, q.det)) { r.descartadas++; fuera(120); continue }
        const k = clave(q.n) + '|' + q.a, k2 = clave(q.o) + '|' + q.a, hay = Math.max(copias.get(k) || 0, copias.get(k2) || 0)
        if (hay >= 2) { fuera(30); continue } // ya tiene repuesto
        fuera(60)
        if (dep.agregar({ url: Series.direccion(id, a.f), titulo: q.n + ' (' + q.a + ')', anio: q.a })) { total++; copias.set(k, hay + 1); Series.aprender(e, md, ahora); if (hay) r.copias++; else { r.peliculas++; if (r.nombres.length < 20) r.nombres.push(q.n + ' (' + q.a + ')') } }
      } catch (x) { error(x); if (e.cola[id] && !(x && (x.status === 429 || x.espera))) { e.cola[id][0] = Math.round((e.cola[id][0] - 3) * 10) / 10; if (e.cola[id][0] < 0) fuera(30) } }
    }
  }
  await Promise.all([una(), una(), una()])
  const c2 = Object.entries(e.cola); if (c2.length > 3000) e.cola = Object.fromEntries(c2.sort((a, b) => b[1][0] - a[1][0]).slice(0, 3000))
  Series.podar(e, reg)
  const usado = (Date.now() - ini) / op.ms, r0 = e.ritmo || 1
  e.ritmo = Math.round(100 * (limite ? Math.max(0.4, r0 * 0.5) : r.errores > 3 ? Math.max(0.4, r0 * 0.8) : usado < 0.6 ? Math.min(2, r0 * 1.2) : usado > 0.95 ? Math.max(0.6, r0 * 0.9) : r0)) / 100
  e.secas = r.peliculas ? 0 : (e.secas || 0) + 1
  r.ritmo = e.ritmo; r.aprendidas = Object.keys(e.apr).length; r.enCola = Object.keys(e.cola).length; r.total = total; e.fecha = ahora
  return r
}
module.exports = { ronda, puntaje, nombrePeli, archivo, libre, mismas, calza, identificar, CONSULTAS }
