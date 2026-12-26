// Medidor de peliculas: que idioma trae de verdad cada copia, cuanto pesa y si su servidor alcanza a entregarla.
//  - No mide todo: elige solo donde el dato cambia una decision (ver elegir).
//  - Lee trozos de pocos KB de la cabecera del archivo; la velocidad se prueba solo si la pelicula es pesada o alguien reporto que se pego.
//  - juntar: entre copias de la misma pelicula deja al frente la doblada que carga bien y, entre esas, la de mayor resolucion; las demas quedan como respaldo. No quita ninguna pelicula.
// it.med = { t: cuando, es: 1 con audio en español | 0 sin el | falta: no se sabe, m: Mbps que necesita, h: alto de la imagen llevado a 16:9 (1080, 720...; 0 no se pudo leer), gb, dr: 1 si trae restos de una proteccion (pssh) aunque el video no este cifrado: la TV Samsung lo deja en negro, v: Mbps que entrega, n: intentos sin leer }
'use strict'
const HORA = 3600000, DIA = 24 * HORA
const ES = /^(?:es|spa)(?:[-_]|$)|latin|castell|espa[nñ]ol/i, NADA = /^(?:und|mul|mis|zxx|unk|qaa)?$/i
const MARCA_SUB = /\bsub(?:s|titulad[oa]s?)?\b|\bvose?\b/i, MARCA_DOB = /latino|\blat\b|castellano|\bdual\b|doblad[oa]|espa[nñ]ol latino/i
const PESADA = 3 // desde estos Mbps vale la pena probar si el servidor alcanza
const HOLGURA = 1.15

// ---- idioma y duracion desde la cabecera ----
/** Alto equivalente en 16:9: una pelicula panoramica de 1920x800 es 1080. */
const alto = (w, h) => Math.max(h, Math.round(w * 9 / 16))
/** Matroska: pistas y duracion. Un audio sin idioma escrito queda como '' (el formato lo da por ingles, pero casi nunca es cierto). */
function leerMkv(b) {
  const num = (p, id) => { let f = b[p], n = 1, m = 0x80; if (!f) return [0, 0]; while (!(f & m)) { n++; m >>= 1 } let x = id ? f : f & (m - 1); for (let i = 1; i < n; i++) x = x * 256 + b[p + i]; return [x, n] }
  const hijos = (p, fin, f) => { while (p < fin - 1 && p < b.length - 2) { const [id, a] = num(p, true), [t, c] = num(p + a); if (!a || !c) return; f(id, p + a + c, t); p += a + c + t } }
  let segundos = 0, audio = null, subs = [], h = 0
  hijos(0, b.length, (id, d) => { if (id !== 0x18538067) return // Segment
    hijos(d, b.length, (id2, d2, t2) => {
      if (id2 === 0x1549a966) { let esc = 1e6, dur = 0; hijos(d2, d2 + t2, (i, q, t) => { if (q + t > b.length) return; if (i === 0x2ad7b1) esc = b.readUIntBE(q, Math.min(t, 6)); if (i === 0x4489) dur = t === 4 ? b.readFloatBE(q) : t === 8 ? b.readDoubleBE(q) : 0 }); segundos = dur * esc / 1e9 }
      if (id2 === 0x1654ae6b) { audio = []; hijos(d2, d2 + t2, (i, q, t) => { if (i !== 0xae) return; let tipo = 0, l = '', n = '', w = 0, a = 0; hijos(q, q + t, (i2, q2, t3) => { const s = () => b.toString('utf8', q2, q2 + t3).replace(/\0/g, ''); if (i2 === 0x83) tipo = b[q2]; else if (i2 === 0x22b59d) l = s(); else if (i2 === 0x22b59c) l = l || s(); else if (i2 === 0x536e) n = s(); else if (i2 === 0xe0) hijos(q2, q2 + t3, (i3, q3, t4) => { if (q3 + t4 > b.length || t4 > 6 || !t4) return; if (i3 === 0xb0) w = b.readUIntBE(q3, t4); else if (i3 === 0xba) a = b.readUIntBE(q3, t4) }) }); if (tipo === 1) h = Math.max(h, alto(w, a)); if (tipo === 2) audio.push({ l, n }); else if (tipo === 17) subs.push({ l, n }) }) }
    })
  })
  return audio ? { segundos, audio, subs, h } : null
}
/** MP4: salta de caja en caja pidiendo solo sus primeros bytes. trozo(desde, bytes) -> Buffer. */
async function leerMp4(trozo, total, ini) {
  const lee = (p, n) => p + n <= ini.length ? ini.slice(p, p + n) : trozo(p, n)
  const cajas = async (p, fin, f, max) => { for (let k = 0; k < max && p + 8 <= fin; k++) { const h = await lee(p, 16); if (h.length < 8) return; let t = h.readUInt32BE(0), c = 8; if (t === 1 && h.length >= 16) { t = Number(h.readBigUInt64BE(8)); c = 16 } else if (t === 0) t = fin - p; if (t < 8) return; if (await f(h.toString('latin1', 4, 8), p + c, p + t)) return; p += t } }
  let moov = null; await cajas(0, total, (id, d, fin) => { if (id === 'moov') moov = [d, fin]; return id === 'moov' }, 12)
  if (!moov) return null
  let segundos = 0, h = 0, dr = 0; const audio = [], subs = []
  await cajas(moov[0], moov[1], async (id, d, fin) => {
    if (id === 'mvhd') { const b = await lee(d, 32); if (b.length === 32) segundos = b[0] === 1 ? Number(b.readBigUInt64BE(24)) / b.readUInt32BE(20) : b.readUInt32BE(16) / b.readUInt32BE(12) }
    if (id === 'pssh') dr = 1
    if (id !== 'trak') return
    const b = await lee(d, Math.min(1200, fin - d)), m = b.indexOf('mdhd'), k = b.indexOf('hdlr'); if (m < 0 || k < 0 || k + 16 > b.length) return
    const c = b.readUInt16BE(m + 4 + (b[m + 4] === 1 ? 32 : 20)), l = [c >> 10 & 31, c >> 5 & 31, c & 31].map(x => String.fromCharCode(x + 96)).join(''), tipo = b.toString('latin1', k + 12, k + 16)
    if (tipo === 'vide') { const q = b.indexOf('tkhd'), f = q + 4 + (b[q + 4] === 1 ? 88 : 76); if (q >= 0 && f + 8 <= b.length) h = Math.max(h, alto(b.readUInt32BE(f) >>> 16, b.readUInt32BE(f + 4) >>> 16)) } else if (tipo === 'soun') audio.push({ l, n: '' }); else if (/sbtl|text|subt/.test(tipo)) subs.push({ l, n: '' })
  }, 24)
  return audio.length ? { segundos, audio, subs, h, dr } : null
}
/** 1 si algun audio es español; 0 si se sabe que no; undefined si no se puede asegurar. */
function idioma(p, titulo) {
  const es = x => ES.test(x.l) || ES.test(x.n)
  if (p.audio.some(es)) return 1
  if (MARCA_DOB.test(titulo || '')) return undefined // el titulo dice doblada: una etiqueta mal puesta no la contradice
  if (p.audio.some(x => NADA.test(x.l) || x.l === '')) return undefined
  // "eng" a secas es lo que ponen por defecto muchos programas: solo se cree si ademas hay subtitulos en español o el titulo lo dice.
  if (p.audio.every(x => /^en/i.test(x.l)) && !p.subs.some(es) && !MARCA_SUB.test(titulo || '')) return undefined
  return 0
}

/** Trozo de un archivo para el medidor: { b, total, ms } (ms desde el primer dato). En las pruebas de velocidad, lo que alcance a llegar sirve. */
async function rango(url, desde, bytes, ms) {
  const c = new AbortController(), reloj = setTimeout(() => c.abort(), ms), partes = []; let n = 0, t0 = 0, total = 0
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'IPTV-lista/1.0 (uso personal)', range: 'bytes=' + desde + '-' + (desde + bytes - 1) }, signal: c.signal })
    if (r.status !== 206) throw new Error('HTTP ' + r.status + ' sin rango')
    total = +((r.headers.get('content-range') || '').split('/')[1]) || 0
    for await (const d of r.body) { if (!t0) t0 = Date.now(); partes.push(Buffer.from(d)); n += d.length; if (n >= bytes) break }
  } catch (e) { if (!n || bytes < 1e6) throw e } finally { clearTimeout(reloj); c.abort() }
  return { b: Buffer.concat(partes), total, ms: t0 ? Date.now() - t0 : 0 }
}

// ---- medir una copia ----
// Las pruebas de velocidad van de a una: dos a la vez se quitan conexion y salen lentas sin serlo (medido 26-12-2026).
let cola = Promise.resolve()
const deAUna = f => { const p = cola.then(f); cola = p.catch(() => {}); return p }
/** o.rango(url, desde, bytes, ms) -> { b, total, ms } (ms = tiempo desde el primer dato). */
/** Pistas de audio y subtitulos de un archivo, sin medir velocidad. */
async function pistas(url, o) {
  const r = await o.rango(url, 0, 65536, 12000)
  return r.b.readUInt32BE(0) === 0x1a45dfa3 ? leerMkv(r.b) : r.b.toString('latin1', 4, 8) === 'ftyp' && r.total ? leerMp4(async (p, n) => (await o.rango(url, p, n, 9000)).b, r.total, r.b) : null
}
async function medir(it, o) {
  const url = it.url, r = await o.rango(url, 0, 65536, 12000), total = r.total || 0, med = { t: o.ahora }
  const trozo = async (p, n) => (await o.rango(url, p, n, 9000)).b
  const p = r.b.readUInt32BE(0) === 0x1a45dfa3 ? leerMkv(r.b) : r.b.toString('latin1', 4, 8) === 'ftyp' && total ? await leerMp4(trozo, total, r.b) : null
  if (total) med.gb = Math.round(total / 1e7) / 100
  if (p) {
    const e = idioma(p, it.title); if (e !== undefined) med.es = e
    med.h = p.h || 0; if (p.dr) med.dr = 1
    if (p.segundos > 600 && total) med.m = Math.round(total * 8 / p.segundos / 1e5) / 10
  } else med.n = ((it.med && it.med.n) || 0) + 1
  const antes = it.med // solo faltaba la resolucion: la velocidad medida hace poco sigue valiendo
  if (antes && antes.v !== undefined && antes.h === undefined && !lenta(antes) && o.ahora - antes.t < 7 * DIA) med.v = antes.v
  else if (!(o.fin && Date.now() > o.fin) && total > 5e7 && (med.m >= PESADA || !med.m && total > 2.5e9 || it.appMal)) {
    med.v = await deAUna(async () => {
      let v = 0
      for (const parte of [0.4, 0.7]) { // una sola muestra lenta no condena a nadie: se confirma en otro punto y vale la mejor
        const q = await o.rango(url, Math.floor(total * parte), 3e6, 7000).catch(() => null)
        if (q && q.b.length > 60000) v = Math.max(v, Math.round(q.b.length * 8 / Math.max(1, q.ms) / 100) / 10)
        if (!lenta({ m: med.m, v })) break
      }
      return v
    })
  }
  return med
}
const lenta = m => !!m && m.v !== undefined && m.v < (m.m || PESADA) * HOLGURA
/** Solo subtitulada: medido, o dicho por el titulo si no se pudo medir. */
const soloSub = it => { const m = it.med, t = it.title || ''; return m && m.es !== undefined ? !m.es : MARCA_SUB.test(t) && !MARCA_DOB.test(t) }

// ---- que vale la pena medir ----
const simple = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/**
 * l: [{ it, clave, y }] de peliculas publicadas. Devuelve las que conviene medir ahora, por orden de utilidad:
 * 1 alguien reporto que se pega, 2 hay varias copias y hay que elegir, 3 el titulo dice subtitulada, 4 es de este año o del anterior (lo que mas se abre).
 * Las antiguas, unicas y sin quejas no se tocan. El idioma no cambia: solo se repite lo lento (a los 2 dias), lo reclamado (1), lo que no se pudo leer y lo que se midio antes de anotar la resolucion.
 */
function elegir(l, ahora, max) {
  const anio = new Date(ahora).getFullYear(), copias = new Map(), r = []
  for (const x of l) if (x.clave) copias.set(x.clave, (copias.get(x.clave) || 0) + 1)
  for (const x of l) {
    if (!/^(?:mp4|mkv|m4v|mov)$/i.test(x.it.formato || '')) continue
    const m = x.it.med, queja = x.it.appMal > 0, peso = queja ? 4 : copias.get(x.clave) > 1 ? 3 : MARCA_SUB.test(x.it.title || '') ? 2 : x.y >= anio - 1 ? 1 : 0
    if (!peso) continue
    if (m) { const cada = m.n ? m.h === undefined && m.m ? Math.min(24, m.n) * HORA : Math.min(30, 2 ** m.n) * DIA : m.h === undefined ? 0 : queja ? DIA : lenta(m) ? 2 * DIA : Infinity; if (ahora - m.t < cada) continue }
    r.push({ it: x.it, peso: peso + (m ? 0 : 0.5), y: x.y || 0 })
  }
  r.sort((a, b) => b.peso - a.peso || b.y - a.y)
  return { lista: r.slice(0, max).map(x => x.it), pendientes: Math.max(0, r.length - max) }
}
async function ronda(l, o) {
  const { lista, pendientes } = elegir(l, o.ahora, o.max || 40), fin = Date.now() + (o.ms || 60000); let i = 0, medidas = 0, fallas = 0
  const lleno = new Set(), casa = u => { try { return new URL(u).hostname.split('.').slice(-2).join('.') } catch { return '' } } // servidor que pidio bajar el ritmo: se deja tranquilo hasta la otra ronda
  // Lo que siga a medias al cumplirse el plazo no detiene la ronda: lo ya medido queda anotado.
  let reloj; const tope = new Promise(r => { reloj = setTimeout(r, (o.ms || 60000) + (o.gracia || 15000)) }), oo = Object.assign({ fin }, o)
  await Promise.race([tope, Promise.all(Array.from({ length: o.hilos || 4 }, async () => {
    while (i < lista.length && Date.now() < fin) { const it = lista[i++], h = casa(it.url); if (lleno.has(h)) continue; try { it.med = await medir(it, oo); medidas++ } catch (e) { if (/\b(?:429|503)\b/.test(e && e.message)) { lleno.add(h); continue } fallas++; it.med = Object.assign({}, it.med, { t: o.ahora, n: ((it.med && it.med.n) || 0) + 1 }) } }
  }))]); clearTimeout(reloj)
  return Object.assign({ medidas, fallas, pendientes: pendientes + Math.max(0, lista.length - i) }, resumen(l.map(x => x.it)))
}
const resumen = its => { const m = its.filter(x => x.med); return { conDato: m.length, dobladas: m.filter(x => x.med.es === 1).length, subtituladas: its.filter(soloSub).length, lentas: m.filter(x => lenta(x.med)).length } }

// ---- preferir la mejor copia ----
/** 0 = 1080 o mas, aunque venga recortada (4K no suma: pesa mucho mas y se nota poco), 2 = 720 o sin dato, 4 = menos. */
const nitidez = m => !m || !m.h ? 2 : m.h >= 900 ? 0 : m.h >= 650 ? 2 : 4
/** Una pesada solo compite de igual a igual si su servidor entrega el doble de lo que pide. */
const carga = m => { const p = m.m || (m.gb > 2.5 ? PESADA + 1 : 0); return p <= PESADA || m.v >= p * 2 ? 0 : m.v === undefined || p > 6 ? 5 : 3 }
/** Menor es mejor: primero que este en español, despues que cargue bien, despues que se vea mas nitida. */
function costo(it) {
  const m = it.med || {}
  return (soloSub(it) ? 100 : m.es === 1 ? 0 : 10) + (it.appFalla ? 60 : 0) + (lenta(m) ? 40 : 0) + ((it.fails || 0) > 0 ? 30 : 0) + (m.dr ? 25 : 0) + carga(m) + nitidez(m)
}
/** Lo mismo para ordenar enlaces dentro del generador (se resta de su calidad): 0 = sin datos. */
const ajuste = it => (costo(it) - 12) / 5
/** Entre copias sanas de la misma pelicula, la que se ve mejor sin perder en idioma ni en carga; si no hay, la misma. Solo decide con las dos medidas. */
function masNitida(x, copias) {
  const https = u => /^https:/i.test(u); if (!x.med || !x.med.h) return x
  let r = x
  for (const c of copias) if (c !== r && c.ok && !(c.fails || 0) && !c.sinIdr && !c.appFalla && c.med && c.med.h && (c.cors !== false || x.cors === false) && (https(c.url) || !https(x.url)) && c.med.es === x.med.es && soloSub(c) === soloSub(x) && (r.med.dr || nitidez(c.med) < nitidez(r.med)) && costo(c) < costo(r)) r = c
  return r
}
/**
 * datos: catalogo armado (t, te, y, u, a). Marca su = solo subtitulada y, entre copias con mismo titulo y año, du = copia que ya esta detras de otra.
 * Todas siguen en el catalogo; las apps muestran una tarjeta y usan las demas como otras fuentes.
 */
function juntar(datos, item, esPeli, max = 4) {
  const g = new Map(); let juntas = 0
  for (const x of datos) {
    delete x.su; delete x.du; delete x.dr
    if (!esPeli(x)) continue
    const it = item(x.u); if (it && soloSub(it)) x.su = 1; if (it && it.med && it.med.dr) x.dr = 1
    const k = it && clave(x); if (k) (g.get(k) || g.set(k, []).get(k)).push({ x, it })
  }
  for (const l of g.values()) {
    if (l.length < 2) continue
    l.sort((a, b) => costo(a.it) - costo(b.it))
    const p = l[0].x, otras = []; for (const { x } of l) for (const u of x === p ? x.a || [] : [x.u].concat(x.a || [])) if (u !== p.u && !otras.includes(u)) otras.push(u)
    p.a = otras.slice(0, max); for (const k of ['ca', 'cq', 'fb', 'te']) if (p[k] === undefined) { const c = l.find(q => q.x[k] !== undefined); if (c) p[k] = c.x[k] }
    for (const q of l.slice(1)) { q.x.du = 1; juntas++ }
  }
  return juntas
}
/** Misma pelicula = mismo titulo limpio y mismo año. Sin año no se junta: hay muchas peliculas distintas con el mismo nombre. */
function clave(x) { const t = simple(x.te || require('./titulos.cjs').limpiar(x.t, 'p', x.y)); return t.length > 1 && x.y ? t + '|' + x.y : '' }

module.exports = { rango, leerMkv, leerMp4, pistas, idioma, medir, elegir, ronda, costo, ajuste, masNitida, juntar, clave, soloSub, lenta, resumen }
