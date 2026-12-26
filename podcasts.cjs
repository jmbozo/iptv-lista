// Podcasts: descubre los mas escuchados (listas publicas de Apple, sin clave), deja solo los que estan en español, lee sus RSS y arma
// podcasts.json (indice con las filas ya ordenadas) y podcasts/<i>.json (ultimos capitulos de cada uno; la app lo pide al abrirlo).
// Los audios son los que cada autor publica para cualquier reproductor. Uso suelto: node podcasts.cjs [--todo]
//  - Descubrir: una vez al dia. Chile pesa mas; despues Latinoamerica y España.
//  - Ampliar: en cada ronda, unas pocas busquedas mas (otros paises, temas, mas programas de los autores buenos). El cerebro repite las que rinden.
//  - Leer: cada podcast a su ritmo (aprende cada cuanto publica), con peticion condicional (si no cambio, no se baja) y corte apenas hay 30 capitulos.
//  - Dormir: sonidos y musica suave de Internet Archive (dormir.cjs) y los podcasts que sirven para eso, en cuatro filas propias.
//  - Cuidar: comprueba que el audio abra; si falla espera cada vez mas, y sale recien tras varios fallos seguidos.
'use strict'
const Cerebro = require('./cerebro.cjs'), Dormir = require('./dormir.cjs')
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto')
const UA = 'IPTV-lista/1.0 (uso personal)', H = 3600000, CAPS = 30, MAX = 300, FALLOS = 5
const PAISES = [['cl', 1], ['mx', 0.4], ['ar', 0.4], ['es', 0.35], ['co', 0.3], ['pe', 0.3]]
// Tema propio -> generos de Apple. El orden es el de las filas.
const TEMAS = [['Noticias', [1489]], ['Humor', [1303]], ['Deportes', [1545]], ['Historia', [1487]], ['Crímenes reales', [1488]], ['Sociedad y cultura', [1324, 1301]], ['Negocios', [1321, 1511]], ['Bienestar', [1512]],
  ['Cine y televisión', [1309]], ['Ciencia y tecnología', [1533, 1318]], ['Aprender', [1304]], ['Música', [1310]], ['Ficción', [1483]], ['Infantil', [1305]], ['Fe', [1314]], ['Pasatiempos', [1502]]]
const TEMA = new Map(); TEMAS.forEach(([, ids], n) => ids.forEach(i => TEMA.set(i, n)))

const clave = s => Math.max(1, zlib.crc32(Buffer.from(String(s))) & 0x7fffffff)
const simple = s => String(s || '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// ---- texto ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ntilde: 'ñ', Ntilde: 'Ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', uuml: 'ü', iquest: '¿', iexcl: '¡', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', bull: '•' }
const punto = n => { try { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '' } catch { return '' } }
const entidades = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, h, n) => d ? punto(+d) : h ? punto(parseInt(h, 16)) : ENT[n] === undefined ? m : ENT[n])
/** Texto plano de un campo del RSS: sin CDATA, etiquetas ni entidades (a veces vienen codificadas dos veces). */
function plano(s) {
  let t = String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  for (let k = 0; k < 2; k++) t = entidades(t).replace(/<(?:br|\/p|\/li|\/div)[^>]*>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
  return t.replace(/[\u200b-\u200f\u2028-\u202e\ufeff]/g, '').replace(/[ \t\u00a0]+/g, ' ')
}
const cortar = (s, n) => s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '').replace(/[\s,;:.–-]+$/, '') + '…'
/** Descripcion util: sin enlaces, correos, etiquetas ni la publicidad de las plataformas. */
function resumen(s, n) {
  const l = plano(String(s || '').slice(0, 6000)).split(/\n+/).map(x => x.replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/gi, '').replace(/(?:^|\s)[#@][\p{L}\p{N}_]+/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter(x => x.length > 2 && !/privacy information|personal data for advertising|privacy policy|ad choices|hosted on acast|acast\.com|omnystudio|megaphone|hosted by simplecast|política de privacidad|support this podcast|s[ií]guenos en|suscr[ií]bete a|\binstagram\b.*:|^(?:instagram|facebook|twitter|tiktok|youtube|spotify|x)\b/i.test(x))
  return cortar(l.join(' ').replace(/\s*[|•·-]\s*$/, '').trim(), n)
}
/** Titulos gritados pasan a frase; se respetan las siglas cortas de los titulos normales. */
function titulo(s) {
  const t = plano(s).replace(/\s+/g, ' ').trim(), letras = t.replace(/[^\p{L}]/gu, '')
  if (letras.length < 10 || letras.replace(/[^\p{Lu}]/gu, '').length / letras.length < 0.8) return cortar(t, 140)
  return cortar(t.toLowerCase().replace(/(^|[.!?:|]\s+|[¿¡«"“(]\s*)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()), 140)
}

// ---- idioma: manda el texto; la etiqueta del RSS suele venir mal puesta ----
const PALABRAS = {
  es: 'el los las una del con para por que este esta como más pero sobre nos hoy episodio capítulo desde qué y en su lo se son muy todo cuando entre',
  en: 'the and of to in is with for this that on we our from you are his how what about by it at an',
  pt: 'os uma não com para você são mais sobre como dos das no na em ao pela seu episódio isso muito já o e do da',
  fr: 'le les des une est pour dans avec sur ce cette nous vous qui du au et aux par plus épisode', it: 'il gli della che per con una sono di non questo nel è dei alla e le', de: 'der die das und ist mit für von ein eine auf nicht wir den im zu', ca: 'els amb per és dels aquest aquesta això però més avui',
  sv: 'och att det som en på är av för med den till inte om ett jag vi har ska hur från när avsnitt i veckan', no: 'og det som en på er av for med den til ikke om et jeg vi har skal hvordan fra når episode i', nl: 'het een van niet voor zijn wij ik hoe aflevering naar ook met'
}
const LISTAS = Object.entries(PALABRAS).map(([k, v]) => [k, new Set(v.split(' '))])
function idioma(txt, etiqueta) {
  const w = String(txt || '').toLowerCase().match(/\p{L}+/gu) || [], n = {}
  for (const x of w) for (const [k, s] of LISTAS) if (s.has(x)) n[k] = (n[k] || 0) + 1
  n.es = (n.es || 0) + (String(txt).match(/[ñ¿¡]/gi) || []).length * 2; if (n.sv || n.no) { const k = (String(txt).match(/[åäöøæ]/gi) || []).length * 2; if (n.sv) n.sv += k; if (n.no) n.no += k }
  const o = Object.entries(n).sort((a, b) => b[1] - a[1])
  if (!o.length || o[0][1] < 6 || o[1] && o[0][1] === o[1][1]) return String(etiqueta || '').slice(0, 2).toLowerCase() || (o[0] && o[0][1] ? o[0][0] : '')
  return o[0][0]
}

// ---- RSS ----
const campo = (b, n) => { const m = new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>', 'i').exec(b); return m ? m[1] : '' }
const atributo = (e, n) => { const m = new RegExp('\\b' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(e || ''); return m ? entidades(m[1] || m[2] || '').trim() : '' }
function segundos(s) {
  s = plano(s).trim(); if (/^\d+(?:\.\d+)?$/.test(s)) { const n = Math.round(+s); return n > 86400 ? 0 : n }
  if (!/^\d+(?::\d+){1,2}$/.test(s)) return 0
  const n = s.split(':').reduce((a, x) => a * 60 + +x, 0); return n > 86400 ? 0 : n
}
/** { titulo, autor, texto, idioma, caps: [{ i, t, u, d (minutos desde 1970), s (segundos), x }] } de lo mas nuevo a lo mas viejo. */
function leerRss(xml, ahora = Date.now()) {
  const k = xml.search(/<item[\s>]/i), cab = k < 0 ? xml : xml.slice(0, k), caps = [], ya = new Set()
  for (const m of xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)) {
    const b = m[1], e = (/<enclosure\b[^>]*>/i.exec(b) || [])[0], u = atributo(e, 'url'), tipo = atributo(e, 'type')
    if (!/^https?:\/\//i.test(u) || /^(?:image|text|application\/pdf)/i.test(tipo) || /trailer|bonus-ad/i.test(campo(b, 'itunes:episodeType'))) continue
    const f = Date.parse(plano(campo(b, 'pubDate')).trim()), t = titulo(campo(b, 'title') || campo(b, 'itunes:title')), i = clave(plano(campo(b, 'guid')).trim() || u)
    if (!t || ya.has(i) || f > ahora + 24 * H) continue
    ya.add(i); const c = { i, t, u, d: f ? Math.floor(f / 60000) : 0, s: segundos(campo(b, 'itunes:duration')) }
    const x = resumen(campo(b, 'description') || campo(b, 'itunes:summary') || campo(b, 'content:encoded'), 280); if (x && simple(x) !== simple(t)) c.x = x
    caps.push(c)
  }
  // Un texto que se repite en casi todos los capitulos es un aviso de la plataforma, no una descripcion.
  const veces = {}; for (const c of caps) if (c.x) veces[c.x] = (veces[c.x] || 0) + 1
  for (const c of caps) if (c.x && veces[c.x] >= 3 && veces[c.x] > caps.length / 4) delete c.x
  caps.sort((a, b) => b.d - a.d)
  return { titulo: titulo(campo(cab, 'title')), autor: plano(campo(cab, 'itunes:author')).trim(), texto: resumen(campo(cab, 'description') || campo(cab, 'itunes:summary'), 400), idioma: plano(campo(cab, 'language')).trim(), caps: caps.slice(0, CAPS) }
}
/** Lee solo lo necesario: corta al juntar 30 capitulos, salvo que el RSS venga del mas viejo al mas nuevo. */
async function bajarRss(url, cond, espera = 12000) {
  let reloj; const c = new AbortController(), vivo = () => { clearTimeout(reloj); reloj = setTimeout(() => c.abort(), espera) }, tope = setTimeout(() => c.abort(), 30000), h = { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' }
  if (cond && cond.et) h['if-none-match'] = cond.et; if (cond && cond.lm) h['if-modified-since'] = cond.lm
  vivo() // el reloj parte de nuevo con cada trozo: se corta al que se queda pegado, no al que es largo
  try {
    const r = await fetch(url, { headers: h, signal: c.signal })
    if (r.status === 304) return { igual: true }
    if (!r.ok) throw new Error('HTTP ' + r.status)
    // Se cuenta solo dentro de cada trozo (con la cola del anterior): unir todo cada vez congela el proceso con RSS de varios MB.
    const trozos = []; let n = 0, bytes = 0, cola = '', viejoPrimero = null
    for await (const z of r.body) {
      vivo(); const q = Buffer.from(z.buffer, z.byteOffset, z.byteLength); trozos.push(q); bytes += q.length
      const s = cola + q.toString('latin1'); for (let k = -1; (k = s.indexOf('</item>', k + 1)) >= 0;) n++
      cola = s.slice(-6)
      if (viejoPrimero === null && n >= 5) { const f = [...Buffer.concat(trozos).toString('latin1').matchAll(/<pubDate>(?:<!\[CDATA\[)?([^<\]]*)/gi)].map(m => Date.parse(m[1])).filter(Boolean).slice(-5); viejoPrimero = f[0] < f[f.length - 1] }
      if (n >= CAPS + 5 && viejoPrimero === false || bytes > 25e6) break // salir del ciclo ya cierra la descarga; abortar aqui lo contaria como fallo
    }
    const t = new TextDecoder(/(?:iso-8859-1|latin1|windows-1252)/i.test(r.headers.get('content-type') || '') ? 'windows-1252' : 'utf-8').decode(Buffer.concat(trozos))
    return { xml: t, et: r.headers.get('etag') || '', lm: r.headers.get('last-modified') || '' }
  } finally { clearTimeout(reloj); clearTimeout(tope) }
}
/** Devuelve el enlace que abre (https si el servidor lo ofrece) o '' si ninguno. */
async function probarAudio(u) {
  const op = /^http:/i.test(u) ? [u.replace(/^http:/i, 'https:'), u] : [u]
  for (const x of op) {
    const c = new AbortController(), reloj = setTimeout(() => c.abort(), 9000)
    try { const r = await fetch(x, { headers: { 'user-agent': UA, range: 'bytes=0-1023' }, signal: c.signal }); if (r.ok && !/text\/html|xml|json/i.test(r.headers.get('content-type') || '')) return x } catch { } finally { clearTimeout(reloj); c.abort() }
  }
  return ''
}

// ---- ritmo ----
/** Horas entre capitulos (mediana de los ultimos). */
function cadencia(caps) {
  const d = caps.slice(0, 9).map(c => c.d).filter(Boolean), z = []
  for (let k = 1; k < d.length; k++) z.push((d[k - 1] - d[k]) / 60)
  z.sort((a, b) => a - b); return z.length ? Math.max(1, z[z.length >> 1]) : 168
}
/** Cuando volver a mirar: cerca de la hora en que suele publicar; si va atrasado, cada vez menos seguido; si esta dormido, cada 3 dias. */
function proxima(caps, ahora) {
  const cad = cadencia(caps), ult = caps.length ? caps[0].d * 60000 : 0, sin = (ahora - ult) / H
  if (sin > 24 * 90) return ahora + 72 * H
  const prev = ult + cad * H
  if (prev > ahora) return Math.max(ahora + H, Math.min(prev, ahora + 12 * H))
  return ahora + Math.min(12, Math.max(1, (sin - cad) / 4)) * H
}

// ---- descubrir ----
async function conTope(l, n, f) { let k = 0; await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (k < l.length) await f(l[k++]) })) }
async function json(u) { const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) }); if (!r.ok) { const e = new Error('HTTP ' + r.status); e.codigo = r.status; throw e } return r.json() }

/** Puntaje de cada podcast: su lugar en cada lista por el peso del pais; las listas por tema suman para tener variedad. listas: [{ pais, tema, ids }] */
function puntuar(listas) {
  const m = new Map(), peso = new Map(PAISES)
  for (const { pais, tema, ids } of listas) ids.forEach((id, k) => {
    const x = m.get(id) || { id, p: 0, r: {} }, v = (1 - k / Math.max(ids.length, 1)) * (peso.get(pais) || 0.2)
    if (tema == null) { x.p += v; x.r[pais] = k + 1 } else x.p += v * 0.5
    m.set(id, x)
  })
  return m
}
async function descubrir(traer = json) {
  const pedidos = PAISES.map(([pais]) => ({ pais, tema: null }))
  for (const [, ids] of TEMAS) pedidos.push({ pais: 'cl', tema: ids[0] }, { pais: 'mx', tema: ids[0] })
  const listas = []; let frenado = false, fallos = 0
  await conTope(pedidos, 4, async p => {
    if (frenado) return
    try {
      const j = await traer(`https://itunes.apple.com/${p.pais}/rss/toppodcasts/limit=${p.tema ? 40 : 100}${p.tema ? '/genre=' + p.tema : ''}/json`), e = j.feed && j.feed.entry
      const ids = [].concat(e || []).map(x => x.id && x.id.attributes && x.id.attributes['im:id']).filter(Boolean); if (ids.length) listas.push({ ...p, ids })
    } catch (e) { fallos++; if (e.codigo === 429 || e.codigo === 403) frenado = true } // no se insiste: se sigue mañana
  })
  if (!listas.some(l => l.tema == null)) throw new Error('sin listas de podcasts')
  const m = puntuar(listas), orden = [...m.values()].sort((a, b) => b.p - a.p).slice(0, 600), fichas = []
  for (let k = 0; k < orden.length; k += 150) { const j = await traer('https://itunes.apple.com/lookup?country=cl&id=' + orden.slice(k, k + 150).map(x => x.id).join(',')); fichas.push(...(j.results || [])) }
  const por = new Map(fichas.filter(f => /^https?:/.test(f.feedUrl || '')).map(f => [String(f.collectionId), f]))
  return { fallos, frenado, l: orden.filter(x => por.has(x.id)).map(x => Object.assign({ id: x.id, p: Math.round(x.p * 1000) / 1000, r: x.r }, ficha(por.get(x.id)))) }
}
/** Datos de un podcast segun Apple. */
function ficha(f) {
  const g = (f.genreIds || []).map(Number).find(n => TEMA.has(n))
  return { t: titulo(f.collectionName), a: plano(f.artistName).trim(), f: f.feedUrl, g: g === undefined ? -1 : TEMA.get(g), l: String(f.artworkUrl600 || f.artworkUrl100 || '').replace(/\/\d+x\d+bb(\.\w+)$/, '/400x400bb$1'), e: f.collectionExplicitness === 'explicit' ? 1 : 0 }
}

// ---- ampliar: busquedas que el motor va eligiendo solo ----
const MAS = ['uy', 'ec', 've', 'bo', 'py', 'cr', 'pa', 'gt', 'sv', 'hn', 'ni', 'do'], PESO = new Map([...PAISES, ...MAS.map(p => [p, 0.28])])
const CONSULTAS = [
  ...MAS.map(p => 'top:' + p),
  ...[...PESO.keys()].flatMap(p => TEMAS.flatMap(([, ids]) => ids.map(g => 'top:' + p + ':' + g))),
  ...['chile', 'podcast chileno', 'radio chile', 'humor chileno', 'historia de chile', 'futbol chileno', 'noticias chile', 'cooperativa', 'radio biobio', 'tele13 radio', 'radio adn chile', 'emprendimiento chile', 'cultura chilena', 'conversaciones chile'].map(t => 'bus:' + t)
]
const DIAS = 10 // cuanto vale un hallazgo si ninguna lista lo repite
/** Valor de un podcast: su lugar en las listas diarias o, si es mejor, su mejor hallazgo vigente (no se suman: estar en muchas listas chicas no lo hace mas escuchado).
 *  Lo chileno suma un poco, y lo ya publicado tambien, para que lo nuevo entre solo si es claramente mejor. */
const CUPO = 40 // lugares para descubrimientos: los de las listas diarias no compiten con ellos
const NO_ES_PODCAST = /\b(?:dj\w*|deejay|(?:re|mega)?mix(?:es|er|ers|tapes?)?|mezclas|er[oó]tic[oa]s?)\b|mix\b/i // mezclas de musica y relatos eroticos
const CHILE = /\bchil(?:e|en[oa]s?)\b/i
function valor(x, ahora) {
  const v = Math.max(x.p || 0, ...Object.values(x.mq || {}).map(([v, t]) => ahora - t < DIAS * 24 * H ? Math.min(0.35, v) : 0))
  return v <= 0 ? 0 : v + (CHILE.test([x.t, x.a, x.x].join(' ')) ? 0.1 : 0) + (x.pu ? 0.04 : 0)
}
/** Hace unas pocas busquedas y anota lo hallado en est.p. Lo que rinde se mide despues: cuenta solo el que resulta estar en español y sano. */
async function ampliar(est, ahora, op = {}) {
  const a = est.amp || (est.amp = { reg: {}, apr: {}, ritmo: 1, hasta: 0, seguidos: 0 }), traer = op.traer || json, r = { consultas: 0, halladas: 0, ritmo: a.ritmo, aprendidas: Object.keys(a.apr).length }
  if (ahora < a.hasta) return Object.assign(r, { espera: true })
  const libres = CONSULTAS.concat(Object.keys(a.apr)).filter(q => !(a.reg[q] && ahora - a.reg[q].ult < 20 * H)), porAutor = new Map(); for (const x of Object.values(est.p)) if (x.a) porAutor.set(x.a, Math.max(porAutor.get(x.a) || 0, valor(x, ahora)))
  const qs = Cerebro.elegir(libres, a.reg, op.consultas || Math.max(1, Math.round(5 * a.ritmo)), ahora, op.azar, 0.25), hall = new Map()
  const pon = (id, pais, v, q, f) => { const h = hall.get(id) || { m: {}, q, f }; h.m[pais] = Math.max(h.m[pais] || 0, v); h.f = h.f || f; hall.set(id, h) }
  const vale = h => Math.min(0.35, Math.max(...Object.values(h.m))) + 0.1 > (est.corte || 0) // sin la ficha aun no se sabe si es chileno
  const tope = Date.now() + 20000; let limite = false
  await conTope(qs, 2, async q => {
    if (limite || Date.now() > tope) return
    try {
      const [tipo, b, g] = [q.slice(0, 3), ...(q.startsWith('top:') ? q.slice(4).split(':') : [q.slice(4)])]
      if (tipo === 'top') {
        const j = await traer(`https://itunes.apple.com/${b}/rss/toppodcasts/limit=100${g ? '/genre=' + g : ''}/json`), ids = [].concat((j.feed && j.feed.entry) || []).map(x => x.id && x.id.attributes && x.id.attributes['im:id']).filter(Boolean)
        ids.forEach((id, k) => pon(id, b, (1 - k / ids.length) * (PESO.get(b) || 0.28) * (g ? 0.5 : 1), q))
      } else {
        // Apple no dice cuanto se escucha: solo entra si esta activo y tiene historia, y vale una parte de lo que vale su autor.
        const j = await traer('https://itunes.apple.com/search?media=podcast&country=cl&limit=50&term=' + encodeURIComponent(b) + (tipo === 'aut' ? '&attribute=artistTerm' : '')), l = (j.results || []).filter(f => f.collectionId && (f.trackCount || 0) >= 10 && ahora - Date.parse(f.releaseDate) < 45 * 24 * H && (tipo !== 'aut' || simple(f.artistName) === simple(b)))
        l.forEach((f, k) => pon(String(f.collectionId), tipo, tipo === 'aut' ? Math.min(0.35, 0.4 * (porAutor.get(b) || 0)) : 0.28 * (1 - k / 50), q, f))
      }
      r.consultas++; Cerebro.registrar(a.reg, q, 0, ahora)
    } catch (e) { if (e.codigo === 429 || e.codigo === 403) limite = true; r.errores = (r.errores || 0) + 1 }
  })
  const faltan = [...hall].filter(([id, h]) => !est.p[id] && !h.f && vale(h)).map(([id]) => id).slice(0, 300)
  try { for (let k = 0; k < faltan.length && !limite; k += 150) { const j = await traer('https://itunes.apple.com/lookup?country=cl&id=' + faltan.slice(k, k + 150).join(',')); for (const f of j.results || []) { const h = hall.get(String(f.collectionId)); if (h) h.f = f } } } catch (e) { if (e.codigo === 429 || e.codigo === 403) limite = true; r.errores = (r.errores || 0) + 1 }
  for (const [id, h] of hall) {
    let x = est.p[id]; const m = {}; for (const k in h.m) m[k] = [Math.round(h.m[k] * 1000) / 1000, ahora]
    if (!x) { if (!h.f || !/^https?:/.test(h.f.feedUrl || '')) continue; x = Object.assign({ sig: 0, fa: 0, id, p: 0, r: {}, q: h.q, mq: m }, ficha(h.f)); if (NO_ES_PODCAST.test(x.t + ' ' + x.a) || valor(x, ahora) <= (est.corte || 0)) continue; est.p[id] = x; r.halladas++ }
    else x.mq = Object.assign(x.mq || {}, m)
  }
  if (limite) { a.seguidos++; a.hasta = ahora + Math.min(24 * 60, 10 * 2 ** a.seguidos) * 60000; a.ritmo = Math.max(0.4, a.ritmo * 0.5); r.limite = true } else { a.seguidos = 0; a.ritmo = Math.min(2, Math.round(a.ritmo * 115) / 100) }
  r.ritmo = a.ritmo; return r
}
/** Tras leer: premia la busqueda que trajo algo bueno, aprende autores de lo publicado y olvida lo que no sirve. */
function aprender(est, publicados, ahora) {
  const a = est.amp; if (!a) return
  const pub = new Set(publicados.map(x => x.id))
  for (const x of Object.values(est.p)) if (x.q && pub.has(x.id)) { if (a.reg[x.q]) a.reg[x.q].nuevos++; delete x.q }
  const autores = new Set(publicados.map(x => 'aut:' + x.a).filter(q => q.length >= 8 && q.length <= 64))
  for (const q of autores) if (!a.apr[q]) a.apr[q] = ahora
  for (const q in a.apr) if (!autores.has(q)) { delete a.apr[q]; delete a.reg[q] }
  for (const x of Object.values(est.p)) for (const k in x.mq || {}) if (ahora - x.mq[k][1] >= DIAS * 24 * H) delete x.mq[k]
}

// ---- indice ----
/** lista: podcasts sanos con { ...ficha, x, d, n }. Las filas vienen armadas de aqui: cambiar su orden o nombre no pide una app nueva. */
function indice(lista, ahora) {
  const ya = new Set(), u = lista.slice().sort((a, b) => valor(b, ahora) - valor(a, ahora)).filter(x => { const k = simple(x.t); if (ya.has(k)) return false; ya.add(k); return true }), hall = u.filter(x => !(x.p > 0)), diarios = u.length - hall.length, si = new Set(hall.slice(0, Math.max(CUPO, MAX - diarios)))
  let lugar = MAX - si.size; const l = u.filter(x => x.p > 0 ? lugar-- > 0 : si.has(x))
  const pos = new Map(l.map((x, k) => [x, k])), filas = [], fila = (t, xs, min, max, k) => { if (xs.length >= min) filas.push(Object.assign({ t, i: xs.slice(0, max).map(x => pos.get(x)) }, k ? { k } : {})) }
  const pais = (...ps) => l.filter(x => ps.some(p => x.r[p])).sort((a, b) => Math.min(...ps.map(p => a.r[p] || 999)) - Math.min(...ps.map(p => b.r[p] || 999)))
  fila('Lo más escuchado en Chile', pais('cl'), 3, 20, 'puesto')
  fila('Capítulos nuevos', l.filter(x => x.d * 60000 > ahora - 30 * H), 4, 30)
  TEMAS.forEach(([t], n) => fila(t, l.filter(x => x.g === n), 4, 60))
  fila('Lo más escuchado en Latinoamérica', pais('mx', 'ar', 'co', 'pe'), 4, 40)
  fila('Lo más escuchado en España', pais('es'), 4, 40)
  return { v: 1, temas: TEMAS.map(t => t[0]), filas, items: l.map(x => { const o = { i: clave(x.id), t: x.t, a: x.a, l: x.l, g: x.g, d: x.d, n: x.n }; if (x.x) o.x = x.x; if (x.e) o.e = 1; return o }) }
}

async function jsonArchive(u) { const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { codigo: r.status }); return r.json() }
/** Una pasada: descubre si toca, lee los que toca y escribe solo lo que cambio. Nunca pasa de op.ms. */
async function ronda(dir, op = {}) {
  const ahora = op.ahora || Date.now(), fin = Date.now() + (op.ms || 45000), carpeta = path.join(dir, 'podcasts'), aEst = path.join(dir, 'podcasts-estado.json')
  let est; try { est = JSON.parse(fs.readFileSync(aEst, 'utf8')) } catch { est = { v: 1, buscado: 0, p: {} } }
  const r = { leidos: 0, sinCambio: 0, cortados: 0, fallos: 0, otroIdioma: 0 }
  if (ahora - est.buscado > 24 * H && ahora > (est.espera || 0)) try {
    const d = await (op.descubrir || descubrir)(); r.descubiertos = d.l.length; est.buscado = ahora; est.fBusca = 0
    for (const k in est.p) { est.p[k].p *= 0.6; est.p[k].r = {} } // el que sale de las listas baja de a poco, no desaparece de un dia para otro
    for (const x of d.l) est.p[x.id] = Object.assign(est.p[x.id] || { sig: 0, fa: 0 }, x)
  } catch (e) { r.error = e.message; est.fBusca = (est.fBusca || 0) + 1; est.espera = ahora + Math.min(24, 2 ** est.fBusca) * H }
  if (op.ampliar !== false) try { r.ampliar = await ampliar(est, ahora, op.ampliar || {}) } catch (e) { r.ampliar = { error: e.message } }
  const dormir = op.dormir === false ? null : Dormir.ronda(est, Object.assign({ json: jsonArchive, probar: async u => !!(await probarAudio(u)) }, op.dormirDep), Object.assign({ ahora, ms: 30000 }, op.dormir)).catch(e => ({ error: e.message })) // a la vez que los RSS
  // Un hallazgo que no le gana al mas debil de los publicados no se lee: espera a que otra lista lo suba.
  const toca = Object.values(est.p).filter(x => x.sig <= ahora && (x.d || x.p > 0 || valor(x, ahora) > (est.corte || 0))).sort((a, b) => (a.d ? 1 : 0) - (b.d ? 1 : 0) || valor(b, ahora) - valor(a, ahora)).slice(0, op.max || 60)
  fs.mkdirSync(carpeta, { recursive: true })
  const escribir = (f, t) => { try { if (fs.readFileSync(f, 'utf8') === t) return false } catch { } fs.writeFileSync(f + '.tmp', t); fs.renameSync(f + '.tmp', f); return true }
  const bajar = op.bajar || bajarRss, probar = op.probar || probarAudio
  await conTope(toca, op.hilos || 8, async x => {
    if (Date.now() > fin) { r.cortados++; return }
    const arch = path.join(carpeta, clave(x.id) + '.json')
    try {
      const b = await bajar(x.f, fs.existsSync(arch) ? x : null); r.leidos++
      if (b.igual) { r.sinCambio++; x.fa = 0; x.sig = proxima(JSON.parse(fs.readFileSync(arch, 'utf8')).caps, ahora); return }
      const f = leerRss(b.xml, ahora), id = idioma([f.texto, ...f.caps.map(c => c.t + ' ' + (c.x || ''))].join(' '), f.idioma)
      x.id_ = id; if (id !== 'es') { r.otroIdioma++; x.sig = ahora + 14 * 24 * H; x.d = 0; return }
      if (!f.caps.length) throw new Error('sin capítulos')
      if (f.caps[0].i !== x.u0 || x.fa) { const u = await probar(f.caps[0].u); if (!u) throw new Error('el audio no abre'); x.s = /^http:/i.test(f.caps[0].u) && /^https:/i.test(u) ? 1 : 0; x.u0 = f.caps[0].i }
      if (x.s) for (const c of f.caps) c.u = c.u.replace(/^http:/i, 'https:')
      x.et = b.et; x.lm = b.lm; x.x = f.texto; x.d = f.caps[0].d; x.n = f.caps.length; x.fa = 0; x.sig = proxima(f.caps, ahora)
      escribir(arch, JSON.stringify({ v: 1, i: clave(x.id), caps: f.caps }))
    } catch (e) { r.fallos++; x.fa = (x.fa || 0) + 1; x.err = String(e.message).slice(0, 60); x.sig = ahora + Math.min(48, 2 ** x.fa) * H }
  })
  if (dormir) r.dormir = await dormir
  const vivos = Object.values(est.p).filter(x => x.d && x.id_ === 'es' && x.fa < FALLOS && ahora - x.d * 60000 < 400 * 24 * H && fs.existsSync(path.join(carpeta, clave(x.id) + '.json')))
  const k = indice(vivos, ahora), porClave = new Map(vivos.map(x => [clave(x.id), x])), pub = k.items.map(x => porClave.get(x.i)); for (const x of Object.values(est.p)) delete x.pu; for (const x of pub) x.pu = 1; { const h = pub.filter(x => !(x.p > 0)); est.corte = h.length >= CUPO ? Math.min(...h.map(x => valor(x, ahora))) : 0; r.hallazgos = h.length } aprender(est, pub, ahora)
  const noche = Dormir.sumar(k, est, clave); for (const t of noche) escribir(path.join(carpeta, t.i + '.json'), JSON.stringify({ v: 1, i: t.i, caps: t.caps })); r.podcasts = k.items.length - noche.length // el tope de 300 no cuenta estas tarjetas
  const rev = crypto.createHash('sha1').update(JSON.stringify(k)).digest('hex').slice(0, 12)
  // Limpieza: lo que ya nadie escucha sale del estado, y su archivo con el.
  for (const id in est.p) if (valor(est.p[id], ahora) < 0.01) delete est.p[id]
  const sobra = Object.values(est.p).filter(x => !x.d && x.id_ !== 'es').sort((a, b) => valor(b, ahora) - valor(a, ahora)).slice(500); for (const x of sobra) delete est.p[x.id]
  const quedan = new Set(k.items.map(x => x.i + '.json')); for (const f of fs.readdirSync(carpeta)) if (/^\d+\.json$/.test(f) && !quedan.has(f)) { fs.unlinkSync(path.join(carpeta, f)); const x = Object.values(est.p).find(y => clave(y.id) + '.json' === f); if (x) { x.et = x.lm = '' } }
  escribir(path.join(dir, 'podcasts.json'), JSON.stringify(k)); escribir(aEst, JSON.stringify(est))
  return Object.assign(r, { rev, total: r.podcasts, sueno: noche.length, filas: k.filas.length, conocidos: Object.keys(est.p).length, pendientes: Object.values(est.p).filter(x => x.sig <= ahora && (x.d || x.p > 0 || valor(x, ahora) > est.corte)).length, enEspera: Object.values(est.p).filter(x => !x.d && !x.id_).length, corte: Math.round(est.corte * 1000) / 1000, nuevos: vivos.filter(x => x.d * 60000 > ahora - 30 * H).length })
}
module.exports = { clave, plano, resumen, titulo, idioma, segundos, leerRss, cadencia, proxima, puntuar, indice, ronda, ampliar, aprender, valor, CONSULTAS, TEMAS }
if (require.main === module) { const t = Date.now(); ronda(__dirname, process.argv.includes('--todo') ? { max: 700, ms: 50000, hilos: 10 } : {}).then(r => { console.log(JSON.stringify(r), Math.round((Date.now() - t) / 1000) + ' s'); process.exit(0) }, e => { console.error(e); process.exit(1) }) }
