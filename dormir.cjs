// Para dormir: sonidos (lluvia, mar, ruido blanco...) y musica suave de Internet Archive, solo con licencia Creative Commons o dominio publico cedido por el autor.
// Un sonido = una tarjeta por tipo, con varias grabaciones. Un disco = una tarjeta. Salen dentro de podcasts.json; memoria en podcasts-estado.json (campo dor).
'use strict'
const Cerebro = require('./cerebro.cjs')
const H = 3600000, DIA = 24 * H, SITIO = 'https://jmbozo.github.io/iptv-lista/marca/dormir/'
const MAX_MUSICA = 40, MAX_GRAB = 8
const simple = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// tipo: [nombre en español, que es, palabras del titulo, imagen]
const TIPOS = [
  ['tormenta', 'Tormenta', 'Truenos lejanos y lluvia.', /\b(?:thunder\w*|tormenta|truenos)\b/],
  ['lluvia', 'Lluvia', 'Lluvia suave y constante.', /\b(?:rain|rainfall|lluvia)\b/],
  ['mar', 'Mar', 'Olas que van y vienen.', /\b(?:ocean|sea sounds?|sea waves?|waves|surf|olas|mar)\b/],
  ['blanco', 'Ruido blanco', 'Un sonido parejo que tapa los ruidos de afuera.', /\b(?:white noise|ruido blanco)\b/],
  ['rosa', 'Ruido rosa y marrón', 'Como el ruido blanco, pero más grave y suave.', /\b(?:pink noise|brown(?:ian)? noise|ruido (?:rosa|marron))\b/],
  ['fuego', 'Chimenea', 'Leña que cruje al fuego.', /\b(?:fire ?place|campfire|crackling fire|chimenea|fogata)\b/],
  ['agua', 'Río y arroyo', 'Agua que corre.', /\b(?:river|stream|creek|brook|waterfall|running water|arroyo|rio|cascada)\b/],
  ['noche', 'Noche de campo', 'Grillos y ranas a lo lejos.', /\b(?:crickets?|night sounds?|frogs?|grillos)\b/],
  ['bosque', 'Bosque', 'Pájaros y viento entre los árboles.', /\b(?:forest|nature sounds?|birds?|birdsong|bosque|pajaros)\b/],
]
// Un sonido se acepta solo si TODO su titulo habla de sonidos: asi no entran grupos, programas de radio ni libros que nombran la lluvia o el mar.
const VOCES = new Set(('rain rains rainfall rainy raining thunder thunders thunderstorm thunderstorms storm storms lluvia tormenta truenos ocean oceans sea seas waves wave surf beach shore coast mar olas playa white pink brown brownian noise noises ruido blanco rosa marron fireplace fire campfire crackling chimenea fogata river stream creek brook waterfall waterfalls water running flowing babbling arroyo rio cascada agua crickets cricket night nighttime frogs frog toads spring peepers grillos noche forest woods birds bird birdsong bosque pajaros wind breeze trees '
  + 'nature natural ambience ambient ambiance atmosphere environment environmental sound sounds sonido sonidos soundscape soundscapes recording recordings recorded field audio stereo binaural hd loop looped seamless '
  + 'relaxing relaxation relax calming calm soothing gentle light heavy soft steady distant quiet peaceful deep smoothed pure long summer winter autumn evening morning midnight tropical jungle mountain lake pond country rural sleep sleeping sleepy dream study focus baby comfort tinnitus masker masking relief dormir relajante relajantes para '
  + 'hour hours minute minutes min mins hr hrs hora horas minutos ten two three one eight of the a an and in on at with by for from to y de del la el con en no music mp3 wav flac vol volume part pt track').split(' '))
const soloSonido = t => t.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').every(w => /^\d+$/.test(w) || VOCES.has(w))
const HAY_SONIDO = /\b(?:nature|sounds?|field recording|soundscape|noise|relax\w*|sleep\w*|ambien\w*|meditat\w*|sonidos?|dormir|water|environment\w*)\b/
const GENTE = /\b(?:radio|podcast|band|show|records?|recordings inc|public|church|library|show)\b/
// Musica: tiene que decir para que sirve (dormir, relajarse) y que es (ambiental, piano...), y no traer nada que hable, cante o golpee.
const CALMA = /\b(?:sleep|sleeping|sleep music|relax|relaxing|relaxation|calm|calming|soothing|lullab(?:y|ies)|meditation|meditative|yoga|gentle|peaceful|tranquil\w*|serene|dormir|relajante|zen|quiet)\b/g
const ES_MUSICA = /\b(?:music|musica|ambient|piano|instrumental|drone|new age|acoustic|harp|guitar|soundscapes?|soundscape)\b/
const NO_MUSICA = /\b(?:noise\w*|industrial|techno|house|drum\w*|beats?|bass|dnb|jungle|breakcore|hip ?hop|rap|punk|rock|metal|core|vaporwave|glitch|idm|electro\w*|edm|dance|trance|dub\w*|harsh|dark|horror|paralysis|death|dead|war|nightmare|experimental|avant\w*|improv\w*|sermon|podcast|radio|lecture|talk|speech|spoken|voice|vocals?|guided|audiobook|book|story|stories|soundtracks?|ost|cd ?rip|rip|bootleg|vinyl|cassette|jesus|christ\w*|church|gospel|hymns?|worship|quran|islam\w*|mantras?|sutras?|buddh\w*|bardo|liberation|chant\w*|reiki|kundalini|hypno\w*|subliminal|asmr|remix\w*|mix|dj|live|poolrooms|liminal|commercial|jazz|pop|folk|funk|soul|singer|psychedelic|psy\w*|sleepless|insomnia|mashup|lyrics|songs?|ep|away|bjork|sampler|compilation|v\/a|va|various artists|\w+\.(?:com|net|org))\b/
/** Solo licencias que el autor entrega: CC o CC0. La "marca de dominio publico" la pone cualquiera y suele tapar discos con dueño. */
const libre = l => /creativecommons\.org\/(?:licenses\/by|publicdomain\/zero)/i.test(l || '')
/** Un disco comercial subido como CC0: solo se cree CC0 en grabaciones de sonido; en musica, CC con autor. */
const libreMusica = l => /creativecommons\.org\/licenses\/by/i.test(l || '')

const Q = ' AND mediatype:audio AND licenseurl:*creativecommons* AND NOT collection:(librivoxaudio OR podcasts OR audio_religion OR audio_podcast)'
const CONSULTAS = {
  s: ['title:("rain sounds" OR "sound of rain" OR rainfall)', 'title:(thunderstorm OR "thunder and rain")', 'title:("ocean waves" OR "ocean sounds" OR "sea waves" OR "sea sounds")', 'title:("white noise" OR "ruido blanco")', 'title:("pink noise" OR "brown noise")', 'title:(fireplace OR campfire)', 'title:(creek OR stream OR waterfall OR river) AND subject:("field recording" OR nature OR water)', 'title:(crickets OR "night sounds" OR frogs)', 'title:("forest sounds" OR "nature sounds" OR birdsong)', 'title:rain AND subject:("field recording" OR nature)', 'title:(waves OR surf) AND subject:("field recording" OR nature OR ocean)'],
  m: ['subject:("sleep music" OR "music for sleep")', 'subject:("relaxing music" OR "relaxation music" OR "musica relajante")', 'title:sleep AND subject:ambient', 'title:(relaxing OR relaxation) AND subject:(ambient OR meditation)', 'title:(meditation OR yoga) AND subject:(ambient OR music)', 'title:(lullaby OR lullabies) AND subject:(ambient OR piano OR instrumental)', 'title:(calm OR peaceful OR soothing) AND subject:(ambient OR piano)', 'subject:(ambient) AND subject:(relaxing OR sleep OR calm)', 'subject:(piano) AND subject:(relaxing OR calm OR sleep)', 'subject:("deep sleep" OR "ambient sleep")']
}
const texto = d => simple([d.title].concat(d.subject || []).join(' '))
/** Que es: { c: 's', tipo } | { c: 'm' } | null. */
function clasificar(d) {
  const t = simple(d.title).replace(/_+/g, ' ').trim(), todo = texto(d), quien = simple([].concat(d.creator || []).join(' '))
  if (!t || GENTE.test(quien)) return null
  if (libre(d.licenseurl) && soloSonido(t) && HAY_SONIDO.test(todo) && !/\b(?:music|piano|voice|remix)\b/.test(t.replace(/\bno music\b/, ''))) { const x = TIPOS.find(x => x[3].test(t)); if (x) return +d.downloads < (x[0] === 'blanco' || x[0] === 'rosa' ? 500 : 60) ? null : { c: 's', tipo: x[0] } }
  if (+d.downloads < 60 || !quien || !libreMusica(d.licenseurl) || !ES_MUSICA.test(todo) || NO_MUSICA.test(todo + ' ' + quien)) return null
  return new Set(todo.match(CALMA) || []).size >= (t.search(CALMA) >= 0 ? 2 : 3) ? { c: 'm' } : null // con una sola etiqueta suelta se colaba musica movida
}
const seg = s => { s = String(s || ''); return Math.round(/:/.test(s) ? s.split(':').reduce((a, x) => a * 60 + (+x || 0), 0) : +s || 0) }
/** Pistas MP3 de un item, una por grabacion. minimo: segundos. */
function pistas(id, files, minimo) {
  const r = [], ya = new Set()
  for (const f of files || []) {
    if (!/\.mp3$/i.test(f.name) || /_64kb|_sample|preview/i.test(f.name) || f.private === 'true') continue
    const s = seg(f.length), base = f.name.replace(/(?:_vbr)?\.mp3$/i, ''); if (s < minimo || s > 14 * 3600 || +f.size > 500e6 || ya.has(base)) continue
    ya.add(base); r.push({ u: 'https://archive.org/download/' + id + '/' + f.name.split('/').map(encodeURIComponent).join('/'), t: String(f.title || base.split('/').pop()).replace(/_/g, ' ').replace(/^\s*\d{1,2}[\s.-]+/, '').trim().slice(0, 90), n: parseInt(f.track, 10) || 999, s })
  }
  return r.sort((a, b) => a.n - b.n)
}
const limpiarTitulo = (s, autor) => { s = String(s).normalize('NFKC').replace(/【([^】]*)】/g, '$1 -').replace(/\s*[[(][^\])]*[\])]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()
  if (/\s[-:]\s/.test(s) && (simple(s).startsWith(simple(autor).slice(0, 12)) || /^[A-Z]{2,}[-\d]/.test(s))) s = s.replace(/^.*?\s[-:]\s/, '')
  return (s.replace(/\s*-?\s*(?:royalty|copyright) free.*$/i, '').replace(/^["“]|["”]$/g, '') || String(autor)).slice(0, 80) }

/** Una pasada corta. dep: { json(url), probar(u) }. */
async function ronda(est, dep, op = {}) {
  const e = est.dor || (est.dor = { reg: {}, cola: {}, vistos: {}, ok: {}, hasta: 0, seguidos: 0 }), ahora = op.ahora || Date.now(), ini = Date.now(), fin = ini + (op.ms || 20000)
  const r = { consultas: 0, halladas: 0, fichas: 0, nuevas: 0, errores: 0 }; if (ahora < e.hasta) return Object.assign(r, { espera: true })
  let limite = false; const error = x => { r.errores++; if (x && (x.codigo === 429 || x.codigo === 403)) limite = true }
  const lleno = Object.values(e.ok).filter(x => x.c === 'm').length >= MAX_MUSICA, todas = Object.entries(CONSULTAS).flatMap(([c, l]) => l.map(q => c + ':' + q)).filter(q => !e.reg[q] || ahora - e.reg[q].ult > 20 * H)
  for (const q of Cerebro.elegir(todas, e.reg, op.consultas || (lleno ? 1 : 3), ahora, op.azar)) {
    if (limite || Date.now() - ini > (op.ms || 20000) * 0.4) break // la mayor parte del tiempo es para revisar lo hallado
    try {
      const pg = 1 + ((e.reg[q] || {}).usos || 0) % 4, j = await dep.json('https://archive.org/advancedsearch.php?output=json&rows=80&page=' + pg + '&sort%5B%5D=downloads+desc' + ['identifier', 'title', 'creator', 'subject', 'licenseurl', 'downloads'].map(f => '&fl%5B%5D=' + f).join('') + '&q=' + encodeURIComponent(q.slice(2) + Q))
      r.consultas++; let n = 0
      for (const d of (j.response && j.response.docs) || []) { const id = d.identifier; if (e.vistos[id] || e.cola[id] || e.ok[id]) continue; const k = clasificar(d); if (!k) { e.vistos[id] = ahora + 120 * DIA; continue } e.cola[id] = Object.assign(k, { p: Math.round(Math.log10((+d.downloads || 0) + 1) * 100) / 100, q }); n++ }
      r.halladas += n; Cerebro.registrar(e.reg, q, 0, ahora)
    } catch (x) { error(x) }
  }
  const porTipo = {}; for (const x of Object.values(e.ok)) if (x.c === 's') porTipo[x.tipo] = (porTipo[x.tipo] || 0) + 1
  const urge = ([, x]) => x.p + (x.c === 's' ? Math.max(0, 5 - (porTipo[x.tipo] || 0)) : lleno ? -3 : 0)
  const orden = Object.entries(e.cola).sort((a, b) => urge(b) - urge(a)), son = orden.filter(x => x[1].c === 's'), mus = orden.filter(x => x[1].c === 'm'), mezcla = []
  for (let k = 0; k < Math.max(son.length, mus.length); k++) { if (son[k]) mezcla.push(son[k]); if (mus[k]) mezcla.push(mus[k]) } // uno y uno: ninguna de las dos espera a que la otra termine
  // Tambien se revisa cada 14 dias lo que ya esta.
  const viejas = Object.entries(e.ok).filter(([, x]) => ahora - x.v > 14 * DIA).slice(0, 4), cola = viejas.concat(mezcla.slice(0, op.fichas || 12)); let i = 0
  await Promise.all([1, 2, 3].map(async () => {
    while (i < cola.length && !limite && Date.now() < fin) {
      const [id, x] = cola[i++]
      try {
        const m = await dep.json('https://archive.org/metadata/' + encodeURIComponent(id)); r.fichas++; delete e.cola[id]
        const md = m.metadata || {}, k = clasificar({ title: md.title, subject: [].concat(md.subject || []), creator: md.creator, licenseurl: md.licenseurl, downloads: 1e6 }), ps = m.is_dark || !k || k.c !== x.c ? [] : pistas(id, m.files, x.c === 's' ? 240 : 90)
        const total = ps.reduce((a, p) => a + p.s, 0)
        if (!ps.length || x.c === 'm' && total < 900 || !(await dep.probar(ps[0].u))) { delete e.ok[id]; e.vistos[id] = ahora + 60 * DIA; continue }
        const autor = String([].concat(md.creator || [])[0] || ''); if (x.c === 'm' && !e.ok[id] && Object.values(e.ok).filter(o => o.c === 'm' && o.de === autor).length >= 2) { e.vistos[id] = ahora + 60 * DIA; continue }
        if (!e.ok[id]) { r.nuevas++; if (x.q && e.reg[x.q]) e.reg[x.q].nuevos++ }
        e.ok[id] = { c: x.c, tipo: k.tipo, p: x.p, v: ahora, de: autor, t: limpiarTitulo(md.title, [].concat(md.creator || [])[0] || ''), a: String([].concat(md.creator || [])[0] || '').replace(/\s*[(@].*$/, '').slice(0, 60), l: md.licenseurl, ps: x.c === 's' ? ps.sort((a, b) => b.s - a.s).slice(0, 2) : ps.slice(0, 20) }
      } catch (z) { error(z); x.p -= 0.5; if (x.p < -2) { delete e.cola[id]; e.vistos[id] = ahora + 30 * DIA } }
    }
  }))
  // Lo que sobra sale: los discos menos escuchados y las grabaciones de mas.
  const mu = Object.entries(e.ok).filter(([, x]) => x.c === 'm').sort((a, b) => b[1].p - a[1].p).slice(MAX_MUSICA); for (const [id] of mu) { delete e.ok[id]; e.vistos[id] = ahora + 30 * DIA }
  for (const [tipo] of TIPOS) for (const [id] of Object.entries(e.ok).filter(([, x]) => x.tipo === tipo).sort((a, b) => b[1].p - a[1].p).slice(12)) { delete e.ok[id]; e.vistos[id] = ahora + 60 * DIA }
  for (const id in e.vistos) if (e.vistos[id] <= ahora) delete e.vistos[id]
  if (limite) { e.seguidos++; e.hasta = ahora + Math.min(24 * 60, 15 * 2 ** e.seguidos) * 60000; r.limite = true } else e.seguidos = 0
  r.cola = Object.keys(e.cola).length; return r
}
/** Tarjetas y pistas para publicar: [{ i, t, a, l, x, z, d, caps }]. z: 's' se repite sin fin, 'm' musica. clave: la misma funcion de podcasts. */
function tarjetas(est, clave) {
  const ok = Object.entries((est.dor && est.dor.ok) || {}), r = []
  for (const [tipo, t, x] of TIPOS) {
    const g = ok.filter(([, o]) => o.tipo === tipo && o.c === 's').sort((a, b) => b[1].p - a[1].p || (a[0] < b[0] ? -1 : 1)).flatMap(([id, o]) => o.ps.slice(0, 1).map(p => ({ id, o, p }))).slice(0, MAX_GRAB); if (!g.length) continue
    r.push({ i: clave('dormir:' + tipo), t, a: 'Se repite sin fin', l: SITIO + tipo + '.jpg', x, z: 's', caps: g.map(({ o, p }, n) => ({ i: clave(p.u), t: t + ' ' + (n + 1), u: p.u, d: 0, s: p.s, x: 'Grabación de ' + (o.a || 'autor sin nombre') + ', en Internet Archive.' })) })
  }
  const por = {}
  for (const [id, o] of ok.filter(([, o]) => o.c === 'm').sort((a, b) => b[1].p - a[1].p || (a[0] < b[0] ? -1 : 1))) if ((por[simple(o.a)] = (por[simple(o.a)] || 0) + 1) <= 2) r.push({ i: clave('dormir:' + id), t: o.t, a: o.a || 'Internet Archive', l: SITIO + 'musica' + Math.floor(clave(id) / 7) % 4 + '.jpg', x: 'Música suave de ' + (o.a || 'autor sin nombre') + ', con licencia Creative Commons.', z: 'm', caps: o.ps.map(p => ({ i: clave(p.u), t: p.t, u: p.u, d: 0, s: p.s })) })
  return r
}
// Los podcasts que ya tenemos y sirven para esto. Se mira el titulo; la descripcion solo confirma.
const HISTORIAS = /\b(?:para dormir|dormir|duerme\w*|dormilon\w*|aburridas?|cuentos? de buenas noches|buenas noches)\b/, MEDITA = /\b(?:medita\w*|mindfulness|relajacion|relajante|relajate|yoga nidra)\b/, RUIDO = /\b(?:ruido blanco|sonidos? (?:para|de la naturaleza)|asmr)\b/
const tipoPodcast = x => { const t = simple(x.t); return RUIDO.test(t) ? 's' : MEDITA.test(t) ? 'e' : HISTORIAS.test(t) || /\bcuent\w*|historias?\b/.test(t) && /\bdormir\b/.test(simple(x.x)) ? 'h' : '' }
/** Agrega al indice de podcasts las tarjetas y las cuatro filas (n: 1 = de noche, tambien en Inicio). Devuelve las pistas por tarjeta. */
function sumar(k, est, clave) {
  const ts = tarjetas(est, clave), g = k.temas.push('Para dormir') - 1, por = { s: [], m: [], h: [], e: [] }
  k.items.forEach((x, n) => { const q = tipoPodcast(x); if (q) { por[q].push(n); x.z = 'h' } })
  const nuestros = { s: [], m: [] }; for (const t of ts) { nuestros[t.z].push(k.items.length); k.items.push({ i: t.i, t: t.t, a: t.a, l: t.l, g, d: 0, n: t.caps.length, x: t.x, z: t.z }) }
  const filas = [['Para dormir: sonidos', nuestros.s.concat(por.s)], ['Para dormir: música suave', nuestros.m], ['Para dormir: historias', por.h], ['Para dormir: meditación', por.e]].filter(f => f[1].length >= 2).map(([t, i]) => ({ t, i, n: 1 }))
  k.filas.splice(Math.min(3, k.filas.length), 0, ...filas); return ts
}
module.exports = { sumar, tipoPodcast,  ronda, tarjetas, clasificar, pistas, TIPOS, CONSULTAS }
