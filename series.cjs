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
function puntaje(d) {
  const uno = x => Array.isArray(x) ? x.join(' ') : String(x || ''), t = plano(d.title), tm = plano(uno(d.subject)), id = plano(d.identifier), l = plano(uno(d.language))
  if (!t || /^(tiktok|youtube|twitter|instagram|facebook)-/.test(id) || NO.test(t) || /\b(hentai|xxx|porno?|erotic\w*|podcast|gameplay|sermon|predica)\b/.test(tm)) return 0
  const es = /\b(spa|es|spanish|espanol|castellano|latino)\b/.test(l) || VE_ES.test(t) || /\b(audio latino|espanol latino|latino|castellano)\b/.test(tm)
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

/**
 * Una pasada. dep: { json(url), tmdb(nombre) o null, agregar({url,titulo,grupo}) -> bool, tengo: Set 'clave|t' ya disponibles, total: capitulos del Archive que ya hay }
 * op: { ahora, consultas, fichas, tope, porSerie, ms, azar }
 */
async function ronda(state, dep, op) {
  op = Object.assign({ consultas: 4, fichas: 16, tope: 9000, porSerie: 450, ms: 60000, azar: Math.random }, op); const ahora = op.ahora || Date.now(), ini = Date.now(), queda = () => Date.now() - ini < op.ms
  const e = state.seriesBusq || (state.seriesBusq = {}); e.v = 1; e.cola = e.cola || {}; e.vistos = e.vistos || {}; e.pag = e.pag || {}
  const mem = Cerebro.memoria(state), reg = mem.consultas.serie || (mem.consultas.serie = {}), r = { consultas: 0, halladas: 0, fichas: 0, series: 0, capitulos: 0, descartadas: 0, errores: 0, nombres: [] }
  let limite = false; const error = x => { if (x && (x.status === 429 || x.status === 403)) limite = true; r.errores++; r.ultimoError = String(x && x.message || 'error').slice(0, 80) }
  const qs = Cerebro.elegir(CONSULTAS, reg, op.consultas, ahora, op.azar, mem.explora)
  await Promise.all(qs.map(async q => {
    // Alterna lo mas visto con lo recien subido; cada uso avanza una pagina y al terminar vuelve al inicio.
    const p = e.pag[q] || (e.pag[q] = { d: 1, n: 1, u: 0 }), nuevo = p.u % 3 === 2, pg = nuevo ? p.n : p.d; let n = 0
    try {
      const j = await dep.json('https://archive.org/advancedsearch.php?output=json&rows=100&page=' + pg + '&sort%5B%5D=' + encodeURIComponent(nuevo ? 'publicdate desc' : 'downloads desc') + ['identifier', 'title', 'language', 'downloads', 'subject'].map(f => '&fl%5B%5D=' + f).join('') + '&q=' + encodeURIComponent(q))
      const docs = (j.response && j.response.docs) || []; r.consultas++; p.u++; const sig = docs.length < 100 || pg >= 30 ? 1 : pg + 1; if (nuevo) p.n = Math.min(sig, 3); else p.d = sig
      for (const d of docs) { if (e.vistos[d.identifier] || e.cola[d.identifier]) continue; const x = puntaje(d); if (!x) { e.vistos[d.identifier] = ahora + 180 * DIA; continue } e.cola[d.identifier] = [x, String(d.title).slice(0, 160)]; n++ }
      r.halladas += n; Cerebro.registrar(reg, q, n, ahora)
    } catch (x) { error(x) }
  }))
  for (const id in e.vistos) if (e.vistos[id] <= ahora) delete e.vistos[id] // cumplido el plazo, se puede volver a mirar
  const lista = Object.entries(e.cola).sort((a, b) => b[1][0] - a[1][0]); let i = 0, total = dep.total || 0
  const una = async () => {
    while (i < lista.length && r.fichas < op.fichas && total < op.tope && queda() && !limite) {
      const [id, [, titulo]] = lista[i++], b = nombreSerie(titulo)
      if (b.t && dep.tengo.has(clave(b.n) + '|' + b.t)) { delete e.cola[id]; e.vistos[id] = ahora + 20 * DIA; continue } // ya esta; se mira de nuevo por si la otra copia desaparece
      r.fichas++
      try {
        const m = await dep.json('https://archive.org/metadata/' + encodeURIComponent(id)); const md = m.metadata || {}
        delete e.cola[id]; e.vistos[id] = ahora + 20 * DIA
        let cs = m.is_dark || md['access-restricted-item'] === 'true' ? [] : capitulos(m.files, b.n, b.t); if (cs.length < 3) { r.descartadas++; e.vistos[id] = ahora + 90 * DIA; continue }
        let q = null; if (dep.tmdb) try { q = identificar(await dep.tmdb(b.n), b.n, b.anio) } catch { q = null }
        // Sin identidad conocida solo entra si de verdad parece serie: varios capitulos de duracion pareja.
        if (!q) { const ds = cs.map(c => c.s).filter(Boolean).sort((x, y) => x - y), md2 = ds[ds.length >> 1] || 0; if (cs.length < 6 || md2 < 480 || ds.filter(x => x > md2 * 0.5 && x < md2 * 1.7).length < ds.length * 0.7) { r.descartadas++; e.vistos[id] = ahora + 90 * DIA; continue } }
        const n = q ? q.n : b.n, g = q ? q.g : /novela|teleserie/i.test(titulo + ' ' + (md.subject || '')) ? 'Telenovelas' : /anime|infantil|caricatura|dibujos/i.test(titulo + ' ' + (md.subject || '')) ? 'Series infantiles y anime' : 'Series'
        cs = cs.filter(c => !dep.tengo.has(clave(n) + '|' + c.t)).slice(0, op.porSerie); let k = 0
        for (const c of cs) if (total < op.tope && dep.agregar({ url: direccion(id, c.f), titulo: n + ' - T' + c.t + ' E' + dos(c.e) + (c.n ? ' - ' + c.n : ''), grupo: g })) { k++; total++ }
        if (k) { new Set(cs.map(c => c.t)).forEach(t => { dep.tengo.add(clave(n) + '|' + t); dep.tengo.add(clave(b.n) + '|' + t) }); r.series++; r.capitulos += k; if (r.nombres.length < 20) r.nombres.push(n + ' (' + k + ')') }
      } catch (x) { error(x); if (e.cola[id] && !(x && (x.status === 429 || x.espera))) { e.cola[id][0] = Math.round((e.cola[id][0] - 3) * 10) / 10; if (e.cola[id][0] < 0) { delete e.cola[id]; e.vistos[id] = ahora + 30 * DIA } } }
    }
  }
  await Promise.all([una(), una(), una(), una()])
  // La cola guarda solo las mejores, para que la memoria no crezca sin limite.
  const c2 = Object.entries(e.cola); if (c2.length > 3000) { c2.sort((a, b) => b[1][0] - a[1][0]); e.cola = Object.fromEntries(c2.slice(0, 3000)) }
  r.enCola = Object.keys(e.cola).length; r.total = total; e.fecha = ahora; e.sumadas = (e.sumadas || 0) + r.capitulos
  return r
}
module.exports = { ronda, puntaje, nombreSerie, capitulos, identificar, clave, direccion, CONSULTAS }
