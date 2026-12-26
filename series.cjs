// Buscador de series: encuentra series en español en Internet Archive (API publica) y arma sus capitulos en orden.
// En cada ronda hace pocas busquedas (el cerebro prefiere las que rinden), pone lo hallado en una cola por puntaje y abre las mejores fichas.
// Lo que entra es candidato: pasa por la misma validacion que canales y peliculas. Estado en state.seriesBusq.
'use strict'
const Cerebro = require('./cerebro.cjs')
const HORA = 3600000, DIA = 24 * HORA
const plano = s => String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
const clave = s => plano(s).replace(/[^a-z0-9]+/g, ' ').replace(/^(?:el|la|los|las|the) /, '').trim()

const V = 'mediatype:movies AND ', ES = 'language:(spa OR Spanish OR español OR es)'
const LAT = 'title:(latino OR castellano OR español)'
const CONSULTAS = [
  V + ES + ' AND title:(temporada)', V + ES + ' AND title:("serie completa")', V + ES + ' AND title:(capitulos OR capítulos)', V + ES + ' AND title:(serie)', V + ES + ' AND title:(episodios OR episodio)',
  V + LAT + ' AND title:(temporada)', V + LAT + ' AND title:("serie completa" OR completa)', V + LAT + ' AND title:(serie OR capitulos)', V + LAT + ' AND title:(season)',
  V + ES + ' AND title:(telenovela OR teleserie OR novela)', V + ES + ' AND subject:(telenovela OR teleserie OR novela)', V + 'subject:("telenovela argentina" OR "telenovela mexicana" OR "telenovela chilena" OR "telenovela colombiana" OR "telenovela venezolana")',
  V + ES + ' AND subject:("serie de television" OR "serie de tv" OR "series de tv" OR serie)', V + ES + ' AND subject:(chile) AND title:(serie OR temporada OR capitulo OR teleserie)', V + 'title:(teleserie) AND subject:(chile OR tvn OR "canal 13" OR mega)',
  V + ES + ' AND subject:(anime)', V + LAT + ' AND subject:(anime)', V + LAT + ' AND title:(anime)', V + ES + ' AND subject:(caricaturas OR caricatura OR "dibujos animados" OR "series animadas")', V + LAT + ' AND subject:(cartoon OR cartoons OR "animated series")',
  V + ES + ' AND subject:(infantil OR niños) AND title:(temporada OR serie OR capitulos)', V + ES + ' AND subject:(comedia OR sitcom) AND title:(temporada OR serie OR capitulos)', V + ES + ' AND subject:("audio latino")', V + ES + ' AND subject:(miniserie) ',
  V + 'title:(miniserie) AND ' + ES, V + ES + ' AND title:(t1 OR t2 OR t3 OR s01 OR s02)', V + 'title:("audio latino")', V + ES + ' AND subject:(retro OR clasica) AND title:(serie OR temporada)', V + ES + ' AND subject:(documental) AND title:(serie OR temporada)', V + ES + ' AND title:(tokusatsu OR "super sentai" OR "power rangers")'
]

// No son series: predicas, clases, partidas, noticieros, recortes; y contenido para adultos.
const NO = /\b(sermon|predica|predicas|biblia|biblico|biblica|misa|evangelio|iglesia|rosario|curso|clases?|tutorial|seminario|conferencia|taller|gameplay|gaming|let'?s play|podcast|radio|radionovela|audiolibro|noticiero|noticias|informativo|partido|futbol|campeonato|liga|trailer|promo|promos|comerciales|tanda|tandas|bloopers|opening|openings|intro|intros|soundtrack|karaoke|concierto|videoclip|mugen|rom|roms|manga|comic|comics|hentai|h3nt4i|xxx|porno?|erotic\w*|yaoi|ecchi)\b/
const PELI = /\b(peli ?cula|peliculas|movie|film|cortometraje|corto|ova|especial)\b/, SERIE = /\b(serie|series|temporadas?|capitulos?|episodios?|teleserie|telenovela|novela|miniserie|season|anime|completa)\b/
const VE_ES = /\b(latino|castellano|espanol|spanish|spa|dual)\b/, OTRO = /\b(por|pt|portugues|portuguese|ita|italian|italiano|fre|fra|french|ger|deu|german|ara|arabic|rus|russian|hin|hindi|tur|turkish|cat|catalan|eng|english|jpn|japanese|kor|korean|chi|chinese)\b/

const ORD = { primera: 1, segunda: 2, tercera: 3, cuarta: 4, quinta: 5, sexta: 6, septima: 7, octava: 8, novena: 9, decima: 10 }
const ROM = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 }
/** Nombre limpio y temporada segun el titulo de la ficha. t = 0: varias o no lo dice. */
function nombreSerie(titulo) {
  let s = String(titulo || '').normalize('NFC').replace(/[\u25A0-\u27BF\uFE0F|¦•·]|\p{Extended_Pictographic}/gu, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const p = plano(s); let t = 0, m
  if (/temporadas?\s*\d+\s*(?:a|al|-|y|,|hasta)\s*(?:la\s*)?\d+|temporadas\b|todas las temp/.test(p)) t = 0
  else if ((m = /\btemp(?:orada)?\.?\s*#?\s*0*(\d{1,2})\b|\b0*(\d{1,2})\s*(?:a|ª|°|º|era|da|ta)?\.?\s*temporada|\bseason\s*0*(\d{1,2})\b|\b[ts]\s?-?\s?0*(\d{1,2})\b(?!\s*[%\d])/.exec(p))) t = +(m[1] || m[2] || m[3] || m[4])
  else if ((m = /\b(primera|segunda|tercera|cuarta|quinta|sexta|septima|octava|novena|decima)\s+temporada/.exec(p))) t = ORD[m[1]]
  else if ((m = /\b(?:temporada|t)\s?(viii|vii|vi|iv|v|iii|ii|i)\b/.exec(p))) t = ROM[m[1]]
  const anio = +((/\b((?:19[5-9]|20[0-3])\d)\b/.exec(s) || [])[1] || 0)
  s = s.replace(/\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}/g, ' ').replace(/^\s*(?:(?:ver|descargar|mira|serie|telenovela|teleserie|novela|anime|miniserie)\b[\s:\-–—]*)+/i, '')
  // Se corta en la primera marca que ya no es nombre: temporada, capitulo, idioma, calidad, año.
  const corte = /[\s:,\-–—.]*(?:\b(?:la\s+)?(?:primera|segunda|tercera|cuarta|quinta|sexta|s[eé]ptima|octava|novena|d[eé]cima|\d{1,2}(?:ª|°|º|era|da|ta|a)?)\s+temporada\b|\btemp(?:orada)?s?\b|\bseason\b|\b[ts]\s?-?\s?\d{1,2}\b|\b[ts]\d{1,2}\s?e\d|\b\d{1,2}x\d{1,3}\b|\b(?:cap[ií]tulos?|cap|episodios?|ep)\b\.?|\b(?:la\s+)?(?:mini)?serie\s+(?:completa|animada|de\s+(?:tv|televisi[oó]n)|en\s+espa|espa[ñn]ol|latin)|\bcompleta?\b|\b(?:en\s+)?(?:audio\s+)?(?:espa[ñn]ol|latino|castellano|spanish)\b|\baudio\b|\bdoblad[ao]\b|\bsub(?:titulad[ao]s?)?\b|\b(?:1080|720|540|480|360)p?\b|\b(?:full\s*)?hd\b|\bonline\b|\btodos\s+los\b|\bserie\s*\/|\b(?:19[5-9]|20[0-3])\d\b|\b\d{1,3}\s*\/\s*\d{1,3}\b)/i
  const k = s.search(corte); if (k >= 2) s = s.slice(0, k)
  s = s.replace(/^[\s\-–—:.,"'“”]+|[\s\-–—:.,"'“”(\[]+$/g, '').replace(/\s*[:\-–—]\s*(?:la|el)$/i, '').replace(/\s+/g, ' ').trim()
  if (s && s === s.toUpperCase() && /\p{L}{4}/u.test(s)) s = s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (x, a, b) => a + b.toUpperCase())
  return { n: s, t, anio }
}

/** ¿La ficha del buscador parece una serie en español? Devuelve su puntaje, o 0. */
function puntaje(d, enEsp) {
  const uno = x => Array.isArray(x) ? x.join(' ') : String(x || ''), t = plano(d.title), tm = plano(uno(d.subject)), id = plano(d.identifier), l = plano(uno(d.language))
  if (!t || /^(tiktok|youtube|twitter|instagram|facebook)-/.test(id) || NO.test(t) || /\b(hentai|xxx|porno?|erotic\w*|podcast|gameplay|sermon|predica)\b/.test(tm)) return 0
  const es = /\b(spa|es|spanish|espanol|castellano|latino)\b/.test(l) || VE_ES.test(t) || /\b(audio latino|espanol latino|latino|castellano)\b/.test(tm) || (!!enEsp && !OTRO.test(l + ' ' + t)) // enEsp: se busco por nombre y la obra es de habla hispana
  if (!es || (OTRO.test(l) && !/\b(spa|es|spanish|espanol)\b/.test(l) && !VE_ES.test(t))) return 0
  if (!SERIE.test(t) && !SERIE.test(tm) && !/\b[ts]\d{1,2}\b/.test(t)) return 0
  if (PELI.test(t) && !/\b(serie|temporada|capitulos|episodios)\b/.test(t)) return 0
  if (nombreSerie(d.title).n.length < 2) return 0
  return Math.round((2 + Math.log10(1 + (+d.downloads || 0)) * 2 + (/\b(completa|temporada|capitulos)\b/.test(t) ? 2 : 0) + (/\b(chile|chilena|tvn|canal 13)\b/.test(t + ' ' + tm) ? 3 : 0) + (/\blatino\b/.test(t + ' ' + tm) ? 1 : 0)) * 10) / 10
}

const orden = new Intl.Collator('es', { numeric: true, sensitivity: 'base' }).compare
/** Capitulos de una ficha: un archivo por capitulo (el mas liviano de abrir), con temporada, numero y nombre. */
function capitulos(archivos, nombre, tBase) {
  const base = new Map()
  for (const f of archivos || []) {
    const n = String(f.name || ''), ext = (/\.(mp4|m4v|webm|mkv)$/i.exec(n) || [])[1]; if (!ext) continue
    const mb = +f.size / 1e6, seg = /:/.test(f.length || '') ? String(f.length).split(':').reduce((a, b) => a * 60 + +b, 0) : +f.length || 0
    if (!(mb >= 5 && mb <= 2500) || (seg && seg < 240) || /\b(trailer|opening|ending|promo|sample|avance|intro)\b/i.test(plano(n.split('/').pop()).replace(/_/g, ' '))) continue
    const k = n.replace(/\.(mp4|m4v|webm|mkv)$/i, '').replace(/\.ia$/i, ''), rango = /\.ia\.mp4$/i.test(n) ? 0 : /mp4|m4v/i.test(ext) ? (/h\.264/i.test(f.format) ? 1 : 2) : /webm/i.test(ext) ? 3 : 4 // las versiones .ia y h.264 del Archive abren antes
    const v = base.get(k); if (!v || rango < v.rango) base.set(k, { k, name: n, rango, seg, private: f.private })
  }
  const l = [...base.values()].filter(x => String(x.private) !== 'true').sort((a, b) => orden(a.k, b.k)), nom = clave(nombre)
  for (const x of l) {
    const pz = x.k.split('/'), dir = plano(pz.slice(0, -1).join(' ')).replace(/_/g, ' '); let s = pz[pz.length - 1].replace(/_/g, ' ').replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/\b(?:1080|720|576|540|480|360)\s*p?\b|\bx26[45]\b|\bh\.?26[45]\b|\((?:19|20)\d\d\)/gi, ' ').normalize('NFC').replace(/\s+/g, ' ').trim()
    const md = /\b(?:temp(?:orada)?|season|t|s)\s*\.?\s*0*(\d{1,2})\b/.exec(dir); x.t = md ? +md[1] : 0; x.e = 0; let m, fin = -1
    // El nombre de la serie puede traer numeros ("90210", "3, 2, 1"): se quita antes de buscar el del capitulo.
    if (nom && clave(s).startsWith(nom + ' ')) { const q = nom.split(' '); const r = new RegExp('^\\W*(?:(?:el|la|los|las|the)\\s+)?' + q.map(w => [...w].map(c => c + '\\p{M}*').join('')).join('\\W+'), 'iu'); s = s.normalize('NFD').replace(r, ' ').normalize('NFC').trim() }
    if ((m = /\b[ST](?:emp(?:orada)?)?\s*\.?\s*(\d{1,2})\s*[-_. ]*(?:E|EP|Cap|Episodio|Cap[ií]tulo)\s*[-_. ]*(\d{1,3})(?!\d)/i.exec(s)) || (m = /(?:^|\D)(\d{1,2})x(\d{1,3})(?!\d)/i.exec(s))) { x.t = +m[1]; x.e = +m[2] }
    else if ((m = /(?:^|[^\p{L}])(?:cap[ií]tulo|cap|episodio|episode|epi|ep|e|parte|#)\s*[-_.:#]*\s*0*(\d{1,4})(?!\d)/iu.exec(s)) || (m = /^\W*0*(\d{1,4})(?=\s*[-._ )]|$)/.exec(s)) || (m = /\s0*(\d{1,3})(?=\s|$)/.exec(' ' + s))) x.e = +m[1]
    if (m) fin = m.index + m[0].length - (s[0] === ' ' || !/^\s/.test(m[0]) ? 0 : 0)
    let r = fin >= 0 ? s.slice(fin) : s
    r = r.replace(/^\s*(?:de\s+\d+)?[\s\-–—_.:)#]*/, '').replace(/^(?:cap[ií]tulo|episodio)\s*\d+\s*[-:.]*\s*/i, '').replace(/[([]?\b(?:completo|final completo|audio latino|espa[ñn]ol latino|latino|lat|castellano|hd|full hd|dvdrip|web-?dl|webrip|hdtv)\b[)\]]?/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—_.:()]+|[\s\-–—_.:(]+$/g, '').trim()
    x.n = /\p{L}{3}/u.test(r) && clave(r) !== nom && r.length <= 90 ? r : ''
  }
  // Si no todos traen numero, o muchos se repiten, manda el orden de los archivos.
  const t0 = tBase || 1; for (const x of l) if (!x.t) x.t = t0
  const ya = new Set(); let malos = 0; for (const x of l) { const k = x.t + '/' + x.e; if (!x.e || x.e > 999 || ya.has(k)) malos++; ya.add(k) }
  if (malos > l.length * 0.2) { const c = {}; for (const x of l) x.e = c[x.t] = (c[x.t] || 0) + 1 }
  const vistos = new Set(), r = []
  for (const x of l) { const k = x.t + '/' + x.e; if (!x.e || x.e > 999 || vistos.has(k)) continue; vistos.add(k); r.push({ t: x.t, e: x.e, n: x.n, f: x.name, s: x.seg }) }
  return r.sort((a, b) => a.t - b.t || a.e - b.e)
}

const dos = n => (n < 10 ? '0' : '') + n
const direccion = (id, f) => 'https://archive.org/download/' + encodeURIComponent(id) + '/' + f.split('/').map(encodeURIComponent).join('/')
/** Identidad en TMDB: solo si el nombre es el mismo. Da nombre en español, año y genero. */
function identificar(j, n, anio) {
  const k = clave(n), l = ((j && j.results) || []).filter(x => clave(x.name) === k || clave(x.original_name) === k); if (!l.length) return null
  l.sort((a, b) => (anio ? (Math.abs((+String(a.first_air_date).slice(0, 4) || 0) - anio) > 1) - (Math.abs((+String(b.first_air_date).slice(0, 4) || 0) - anio) > 1) : 0) || (b.vote_count || 0) - (a.vote_count || 0))
  const x = l[0], g = x.genre_ids || []
  return { n: x.name, votos: x.vote_count || 0, g: g.includes(10766) ? 'Telenovelas' : g.includes(10762) || (g.includes(16) && (x.original_language === 'ja' || g.includes(10751))) ? 'Series infantiles y anime' : 'Series' }
}

// ---- Ampliacion automatica ----------------------------------------------------------------
// Busquedas que el motor crea solo: de cada serie buena aprende quien la subio, en que coleccion esta y con que temas.
const GENERICO = /^(opensource|community|fav-|deemphasize|additional_|no-preview|movies|television|image|media|test|folkscanomy|mirrortube|stream_only|geo_restricted)/i
const TEMA_NO = /^(serie|series|temporada|espanol|latino|spanish|video|videos|tv|television|completa|capitulos?|castellano|audio latino)$/
const frase = s => String(s || '').replace(/["\\()\[\]{}:]/g, ' ').replace(/\s+/g, ' ').trim()
const lista = x => (Array.isArray(x) ? x : [x]).filter(Boolean).map(String)
function aprender(e, md, ahora) {
  const pon = q => { if (!e.apr[q]) e.apr[q] = ahora }
  for (const c of lista(md.creator).slice(0, 2)) { const f = frase(c); if (f.length >= 4 && f.length <= 60 && !/@|^(unknown|desconocido|varios|anonimo|n\/a|youtube)$/i.test(plano(f))) pon(V + 'creator:("' + f + '")') }
  for (const c of lista(md.collection)) if (/^[\w.-]{3,80}$/.test(c) && !GENERICO.test(c)) pon(V + 'collection:(' + c + ')')
  for (const s of lista(md.subject).flatMap(x => x.split(/[;,]/)).slice(0, 12)) { const f = plano(frase(s)); if (f.length < 4 || f.length > 40 || TEMA_NO.test(f)) continue; e.tem[f] = (e.tem[f] || 0) + 1; if (e.tem[f] === 3) pon(V + ES + ' AND subject:("' + f + '")') }
}
/** Olvida lo aprendido que no rinde y limita lo guardado. */
function podar(e, reg) {
  for (const q in e.apr) if (reg[q] && reg[q].usos >= 2 && !reg[q].nuevos) { delete e.apr[q]; delete reg[q] }
  const l = Object.keys(e.apr); if (l.length > 120) { const v = q => reg[q] ? reg[q].nuevos / reg[q].usos : 1; l.sort((a, b) => v(b) - v(a)).slice(120).forEach(q => { delete e.apr[q]; delete reg[q] }) }
  const t = Object.keys(e.tem); if (t.length > 1500) t.sort((a, b) => e.tem[b] - e.tem[a]).slice(1000).forEach(k => delete e.tem[k])
  for (const k of ['res', 'alias', 'obj']) { const ks = Object.keys(e[k] || {}); if (ks.length > 3000) ks.slice(0, ks.length - 3000).forEach(x => delete e[k][x]) }
}

/** Estado de cada temporada. eps: [{ n, t, e, id, titulo, malo }]. En riesgo = 30 % o mas de sus capitulos sin ninguna copia sana. */
function temporadas(eps) {
  const m = new Map()
  for (const x of eps) {
    const k = clave(x.n) + '|' + x.t; let s = m.get(k); if (!s) m.set(k, s = { n: x.n, t: x.t, caps: new Map(), ids: new Map(), titulos: new Map() })
    s.caps.set(x.e, s.caps.get(x.e) || !x.malo); if (!s.titulos.has(x.e) || !x.malo) s.titulos.set(x.e, x.titulo)
    const c = s.ids.get(x.id) || [0, 0]; c[x.malo ? 1 : 0]++; s.ids.set(x.id, c)
  }
  for (const s of m.values()) { const v = [...s.caps.values()]; s.riesgo = v.filter(b => !b).length >= v.length * 0.3; s.copias = [...s.ids.values()].filter(c => c[0] >= (c[0] + c[1]) * 0.7).length }
  return m
}

/** Que titulos concretos conviene buscar ahora, por urgencia: en riesgo, los que pide la gente, temporadas que faltan y los que tienen una sola copia. */
function objetivos(temps, e, ahora, n) {
  const por = new Map()
  for (const s of temps.values()) { const k = clave(s.n); if (k.length < 2) continue; const x = por.get(k) || { n: s.n, ts: new Set(), riesgo: false, una: false }; x.ts.add(s.t); x.riesgo = x.riesgo || s.riesgo; x.una = x.una || s.copias < 2; por.set(k, x) }
  const g = { riesgo: [], deseo: [], hueco: [], copia: [] }, libre = k => !(e.obj[k] > ahora)
  for (const [k, x] of por) { if (!libre(k)) continue; const mx = Math.max(...x.ts); g[x.riesgo ? 'riesgo' : mx > x.ts.size ? 'hueco' : 'copia'].push({ n: x.n, por: x.riesgo ? 'riesgo' : mx > x.ts.size ? 'hueco' : 'copia', es: true }) }
  for (const [nom, es] of e.deseo.l) { const k = clave(nom); if (libre(k) && !por.has(k)) g.deseo.push({ n: nom, por: 'deseo', es: !!es }) }
  const r = g.riesgo.splice(0, Math.ceil(n / 2)), o = ['deseo', 'hueco', 'copia', 'riesgo']
  for (let i = 0, vacias = 0; r.length < n && vacias < o.length; i++) { const x = g[o[i % o.length]].shift(); if (x) { r.push(x); vacias = 0 } else vacias++ }
  return r
}
const PAISES = ['', 'CL', 'MX', 'AR', 'CO', 'ES', 'VE', 'PE', 'UY']
/** Lista de deseos: lo mas visto en el mundo y en cada pais de habla hispana, segun TMDB. Avanza sola de pagina. */
async function desear(e, dep, ahora) {
  const d = e.deseo; if (!dep.lista || d.sig > ahora) return
  d.sig = ahora + (d.l.length < 120 ? 0.2 : 6) * HORA; const p = PAISES[d.i % PAISES.length], pg = 1 + Math.floor(d.i / PAISES.length) % 15
  const j = await dep.lista(d.i % 10 === 9 ? 'trending/tv/week?language=es-MX' : 'discover/tv?language=es-MX&sort_by=vote_count.desc&page=' + pg + (p ? '&with_origin_country=' + p : '')); d.i++
  const ya = new Set(d.l.map(x => clave(x[0]))); for (const x of (j && j.results) || []) { const k = clave(x.name); if (k.length > 1 && !ya.has(k) && !e.obj[k]) { ya.add(k); d.l.push([x.name, x.original_language === 'es' ? 1 : 0]) } }
  if (d.l.length > 500) d.l = d.l.slice(-500)
}
/** Cuanto trabajar en esta ronda: sube si todo va bien o falta material, baja si la fuente se queja. */
function esfuerzo(e) {
  const lim = (x, a, b) => Math.max(a, Math.min(b, Math.round(x))), cola = Object.keys(e.cola || {}).length, r = e.ritmo || 1, seco = (e.secas || 0) >= 3
  return { consultas: lim(4 * r * (cola < 80 ? 2 : cola > 800 ? 0.5 : 1), 1, 12), fichas: lim(16 * r, 6, 48), objetivos: lim(4 * r * (seco ? 2 : 1), 2, 12), explora: seco ? 0.6 : null }
}

/**
 * Una pasada. dep: { json(url), tmdb(nombre) o null, agregar({url,titulo,grupo}) -> bool, tengo: Set 'clave|t' ya disponibles, total: capitulos del Archive que ya hay }
 * op: { ahora, consultas, fichas, tope, porSerie, ms, azar }
 */
async function ronda(state, dep, op) {
  const e = state.seriesBusq || (state.seriesBusq = {}); e.v = 1; for (const k of ['cola', 'vistos', 'pag', 'apr', 'tem', 'obj', 'res', 'alias']) e[k] = e[k] || {}; e.deseo = e.deseo || { l: [], i: 0, sig: 0 }
  op = Object.assign({ tope: 9000, topeMax: 24000, mbMax: 6, porSerie: 450, ms: 75000, azar: Math.random }, esfuerzo(e), op); const ahora = op.ahora || Date.now(), ini = Date.now(), queda = () => Date.now() - ini < op.ms
  // El tope de capitulos crece solo mientras el catalogo de la app siga liviano.
  e.tope = Math.max(e.tope || 0, op.tope); if ((dep.total || 0) > e.tope * 0.9 && (dep.mb || 0) < op.mbMax) e.tope = Math.min(op.topeMax, e.tope + 1500)
  const tope = e.tope, temps = dep.temps || new Map(), alias = n => e.alias[clave(n)] || clave(n)
  const mem = Cerebro.memoria(state), reg = mem.consultas.serie || (mem.consultas.serie = {}), r = { consultas: 0, halladas: 0, fichas: 0, series: 0, capitulos: 0, copias: 0, recuperadas: [], objetivos: 0, descartadas: 0, errores: 0, nombres: [] }
  let limite = false; const error = x => { if (x && (x.status === 429 || x.status === 403)) limite = true; r.errores++; r.ultimoError = String(x && x.message || 'error').slice(0, 80) }
  // Una temporada en riesgo recupera primero las copias que ya se conocian.
  for (const [k, s] of temps) if (s.riesgo && e.res[k]) { for (const [id, tit] of e.res[k]) if (!s.ids.has(id)) { e.cola[id] = [60, tit]; delete e.vistos[id] } delete e.res[k] }
  await desear(e, dep, ahora).catch(() => {})
  const qs = Cerebro.elegir(CONSULTAS.concat(Object.keys(e.apr)), reg, op.consultas, ahora, op.azar, op.explora || mem.explora)
  const objs = objetivos(temps, e, ahora, op.objetivos), EXTRA = { riesgo: 40, hueco: 12, deseo: 15, copia: 4 }
  const porNombre = async o => {
    if (limite || !queda()) return
    try {
      const j = await dep.json('https://archive.org/advancedsearch.php?output=json&rows=50&page=1' + ['identifier', 'title', 'language', 'downloads', 'subject'].map(f => '&fl%5B%5D=' + f).join('') + '&q=' + encodeURIComponent(V + 'title:("' + frase(o.n) + '")')); let n = 0
      for (const d of (j.response && j.response.docs) || []) {
        const b = nombreSerie(d.title), k = alias(b.n); if (k !== clave(o.n)) continue
        const s = temps.get(k + '|' + b.t); if ((s && s.ids.has(d.identifier)) || (e.vistos[d.identifier] && !(o.por === 'riesgo' && s && s.riesgo))) continue
        const x = puntaje(d, o.es); if (!x) continue
        if (!e.cola[d.identifier]) n++; delete e.vistos[d.identifier]; e.cola[d.identifier] = [x + EXTRA[o.por], String(d.title).slice(0, 160)]
      }
      r.objetivos++; r.halladas += n; e.obj[clave(o.n)] = ahora + (o.por === 'riesgo' ? 6 * HORA : (n ? 7 : 21) * DIA)
    } catch (x) { error(x) }
  }
  let io = 0; const buscaNombres = async () => { while (io < objs.length) await porNombre(objs[io++]) }
  await Promise.all([buscaNombres(), buscaNombres(), ...qs.map(async q => {
    // Alterna lo mas visto con lo recien subido; cada uso avanza una pagina y al terminar vuelve al inicio.
    const p = e.pag[q] || (e.pag[q] = { d: 1, n: 1, u: 0 }), nuevo = p.u % 3 === 2, pg = nuevo ? p.n : p.d; let n = 0
    try {
      const j = await dep.json('https://archive.org/advancedsearch.php?output=json&rows=100&page=' + pg + '&sort%5B%5D=' + encodeURIComponent(nuevo ? 'publicdate desc' : 'downloads desc') + ['identifier', 'title', 'language', 'downloads', 'subject'].map(f => '&fl%5B%5D=' + f).join('') + '&q=' + encodeURIComponent(q))
      const docs = (j.response && j.response.docs) || []; r.consultas++; p.u++; const sig = docs.length < 100 || pg >= 30 ? 1 : pg + 1; if (nuevo) p.n = Math.min(sig, 3); else p.d = sig
      for (const d of docs) { if (e.vistos[d.identifier] || e.cola[d.identifier]) continue; const x = puntaje(d); if (!x) { e.vistos[d.identifier] = ahora + 180 * DIA; continue } e.cola[d.identifier] = [x, String(d.title).slice(0, 160)]; n++ }
      r.halladas += n; Cerebro.registrar(reg, q, n, ahora)
    } catch (x) { error(x) }
  })])
  for (const id in e.vistos) if (e.vistos[id] <= ahora) delete e.vistos[id] // cumplido el plazo, se puede volver a mirar
  const lista = Object.entries(e.cola).sort((a, b) => b[1][0] - a[1][0]); let i = 0, total = dep.total || 0
  // ¿Hace falta esta copia? Si la temporada no esta, si esta en riesgo, o si solo tiene una copia (repuesto, hasta un tercio del total).
  const falta = (k, id) => { if (!dep.tengo.has(k)) return 'nueva'; const s = temps.get(k); if (!s || s.ids.has(id)) return ''; return s.riesgo ? 'riesgo' : s.copias < 2 && (dep.copias || 0) + r.copias < tope * 0.35 ? 'copia' : '' }
  let abiertasCopia = 0
  const una = async () => {
    while (i < lista.length && r.fichas < op.fichas && total < tope && queda() && !limite) {
      const [id, [, titulo]] = lista[i++], b = nombreSerie(titulo)
      const kn = alias(b.n) + '|' + b.t, es = b.t ? falta(kn, id) : 'nueva'
      if (!es) { const rs = e.res[kn] || (e.res[kn] = []); if (rs.length < 3 && !rs.some(x => x[0] === id)) rs.push([id, titulo]); delete e.cola[id]; e.vistos[id] = ahora + 20 * DIA; continue } // ya hay de sobra: queda anotada como reserva
      if (es === 'copia' && ++abiertasCopia > op.fichas * 0.4) continue // los repuestos no quitan el lugar a lo nuevo
      r.fichas++
      try {
        const m = await dep.json('https://archive.org/metadata/' + encodeURIComponent(id)); const md = m.metadata || {}
        delete e.cola[id]; e.vistos[id] = ahora + 20 * DIA
        let cs = m.is_dark || md['access-restricted-item'] === 'true' ? [] : capitulos(m.files, b.n, b.t); if (cs.length < 3) { r.descartadas++; e.vistos[id] = ahora + 90 * DIA; continue }
        let q = null; if (dep.tmdb) try { q = identificar(await dep.tmdb(b.n), b.n, b.anio) } catch { q = null }
        // Sin identidad conocida solo entra si de verdad parece serie: varios capitulos de duracion pareja.
        if (!q) { const ds = cs.map(c => c.s).filter(Boolean).sort((x, y) => x - y), md2 = ds[ds.length >> 1] || 0; if (cs.length < 6 || md2 < 480 || ds.filter(x => x > md2 * 0.5 && x < md2 * 1.7).length < ds.length * 0.7) { r.descartadas++; e.vistos[id] = ahora + 90 * DIA; continue } }
        const n = q ? q.n : b.n, g = q ? q.g : /novela|teleserie/i.test(titulo + ' ' + (md.subject || '')) ? 'Telenovelas' : /anime|infantil|caricatura|dibujos/i.test(titulo + ' ' + (md.subject || '')) ? 'Series infantiles y anime' : 'Series'
        const kN = clave(n); e.alias[clave(b.n)] = kN; const por = {}; for (const c of cs) if (!(c.t in por)) por[c.t] = falta(kN + '|' + c.t, id)
        cs = cs.filter(c => por[c.t]).slice(0, op.porSerie); let k = 0, kc = 0
        // La copia usa el mismo titulo que el capitulo original: asi la app la toma como fuente de respaldo y no como otro capitulo.
        for (const c of cs) { const s = temps.get(kN + '|' + c.t); if (total < tope && dep.agregar({ url: direccion(id, c.f), titulo: (por[c.t] !== 'nueva' && s && s.titulos.get(c.e)) || n + ' - T' + c.t + ' E' + dos(c.e) + (c.n ? ' - ' + c.n : ''), grupo: g })) { total++; if (por[c.t] === 'nueva') k++; else kc++ } }
        r.copias += kc; if (k || kc) aprender(e, md, ahora)
        for (const t in por) if (por[t] !== 'nueva' && kc) { const s = temps.get(kN + '|' + t); if (s) { s.ids.set(id, [1, 0]); s.copias++; if (s.riesgo) { s.riesgo = false; r.recuperadas.push(s.n + ' T' + s.t) } } }
        if (k) { new Set(cs.map(c => c.t)).forEach(t => { dep.tengo.add(clave(n) + '|' + t); dep.tengo.add(clave(b.n) + '|' + t) }); r.series++; r.capitulos += k; if (r.nombres.length < 20) r.nombres.push(n + ' (' + k + ')') }
      } catch (x) { error(x); if (e.cola[id] && !(x && (x.status === 429 || x.espera))) { e.cola[id][0] = Math.round((e.cola[id][0] - 3) * 10) / 10; if (e.cola[id][0] < 0) { delete e.cola[id]; e.vistos[id] = ahora + 30 * DIA } } }
    }
  }
  await Promise.all([una(), una(), una(), una()])
  // La cola guarda solo las mejores, para que la memoria no crezca sin limite.
  const c2 = Object.entries(e.cola); if (c2.length > 3000) { c2.sort((a, b) => b[1][0] - a[1][0]); e.cola = Object.fromEntries(c2.slice(0, 3000)) }
  podar(e, reg)
  // Ritmo propio: baja a la mitad si la fuente limita; sube de a poco si termino sin problemas y con tiempo de sobra.
  const usado = (Date.now() - ini) / op.ms, r0 = e.ritmo || 1
  e.ritmo = Math.round(100 * (limite ? Math.max(0.4, r0 * 0.5) : r.errores > 3 ? Math.max(0.4, r0 * 0.8) : usado < 0.6 ? Math.min(3, r0 * 1.2) : usado > 0.95 ? Math.max(0.6, r0 * 0.9) : r0)) / 100
  e.secas = r.series ? 0 : (e.secas || 0) + 1
  r.ritmo = e.ritmo; r.tope = tope; r.aprendidas = Object.keys(e.apr).length; r.deseos = e.deseo.l.length; r.riesgo = [...temps.values()].filter(s => s.riesgo).length; r.conRepuesto = [...temps.values()].filter(s => s.copias > 1).length; r.temporadas = temps.size
  r.enCola = Object.keys(e.cola).length; r.total = total; e.fecha = ahora; e.sumadas = (e.sumadas || 0) + r.capitulos
  return r
}
module.exports = { ronda, puntaje, nombreSerie, capitulos, identificar, clave, direccion, temporadas, objetivos, esfuerzo, aprender, podar, CONSULTAS }
