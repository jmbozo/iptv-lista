// Busqueda urgente: una pelicula se pega en la TV y hay que encontrarle otra copia mientras la persona espera.
//  indice    (en cada ronda) por cada pelicula publicada, los demas enlaces que la memoria conoce de esa misma pelicula. Va a candidatas.json, fuera del repositorio.
//  buscar    (en el receptor) los prueba todos a la vez y devuelve los que de verdad abren, el mejor primero.
//  faltos    (en cada ronda) enlaces sin probar de peliculas con una sola copia: entran antes a la validacion.
//  aplicar   (en cada ronda) lo que hallo una urgencia queda como respaldo fijo.
// Solo enlaces que ya estaban en las listas publicas: aqui no se rastrea nada. Lo que no aparezca lo busca la ronda siguiente.
'use strict'
const Medidor = require('./medidor.cjs')
const HORA = 3600000
const simple = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const casa = u => { try { return new URL(u).host } catch { return '' } }
const VIDEO = /^(?:mp4|mkv|m4v|mov|m3u8)$/i, ext = u => (/\.(\w{2,5})(?:[?#]|$)/.exec(String(u)) || [])[1] || ''
/** Muerto de verdad: muchos intentos y siempre lo mismo. Lo demas merece otra prueba. */
const muerto = it => (it.fails || 0) >= 5 && /^(?:formato_invalido|no_encontrado)$/.test(it.motivo || '')

/** Nombres con que se reconoce una pelicula: titulo limpio, titulo oficial y cartel de TMDB (mismo cartel = misma obra), siempre con el año. */
function claves(t, y, titulosEs, te) {
  const r = new Set(), n = Medidor.clave({ t, y }); if (!n) return r
  r.add(n); if (te) r.add(simple(te) + '|' + y)
  const c = (titulosEs || {})[n]; if (c && c.n) r.add(simple(c.n) + '|' + y); if (c && c.p) r.add('p' + c.p)
  return r
}
/** datos: catalogo final; pelis: todos los enlaces de peliculas de la memoria; anio(it). -> { url publicada: [otras] } */
function indice(datos, pelis, o) {
  const por = new Map(), r = {}, casas = new Map()
  for (const it of pelis) { const h = casa(it.url), c = casas.get(h) || casas.set(h, { n: 0, ok: 0 }).get(h); if (it.checked) c.n++; if (it.ok && (it.fails || 0) < 3) c.ok++ }
  const cerrada = u => { const c = casas.get(casa(u)); return c.n >= 40 && !c.ok } // servidor probado muchas veces y sin nada vivo: no se le hace perder tiempo a quien espera
  for (const it of pelis) {
    if (it.appFalla || muerto(it) || cerrada(it.url) || !VIDEO.test(ext(it.url))) continue
    for (const k of claves(it.title, o.anio(it), o.titulosEs)) (por.get(k) || por.set(k, []).get(k)).push(it)
  }
  for (const x of datos) {
    if (x.du || !o.esPeli(x)) continue
    const ya = new Set([x.u].concat(x.a || [])), l = new Set()
    for (const k of claves(x.t, x.y, o.titulosEs, x.te)) for (const it of por.get(k) || []) if (!ya.has(it.url) && !(o.bloqueado && o.bloqueado(it))) l.add(it)
    if (l.size) r[x.u] = [...l].sort((a, b) => (b.ok ? 1 : 0) - (a.ok ? 1 : 0) || (a.fails || 0) - (b.fails || 0)).slice(0, 12).map(it => it.url)
  }
  return r
}
/** Las candidatas que ya se sabe que andan quedan de respaldo fijo (hasta 4 por pelicula): la app cambia sola sin preguntar a nadie. */
function sumar(datos, ind, item) {
  let n = 0
  for (const x of datos) {
    const l = ind[x.u]; if (!l) continue
    const a = x.a || [], sanas = l.filter(u => { const it = item(u); return it && it.ok && !(it.fails || 0) && (x.su || !Medidor.soloSub(it)) }).slice(0, Math.max(0, 4 - a.length))
    if (sanas.length) { x.a = a.concat(sanas); n++; ind[x.u] = l.filter(u => !sanas.includes(u)); if (!ind[x.u].length) delete ind[x.u] }
  }
  return n
}
/** Enlaces sin probar de peliculas que hoy tienen una sola copia sana; primero las que se pegan. */
function faltos(pelis, o) {
  const g = new Map(), r = []
  for (const it of pelis) for (const k of claves(it.title, o.anio(it), o.titulosEs)) (g.get(k) || g.set(k, []).get(k)).push(it)
  const visto = new Set()
  for (const l of g.values()) {
    const sanas = l.filter(x => x.ok && !(x.fails || 0)); if (sanas.length !== 1) continue
    for (const x of l) if (!x.checked && !visto.has(x)) { visto.add(x); r.push({ x, p: (sanas[0].appMal > 0 ? 2 : 0) + (Medidor.lenta(sanas[0].med) ? 1 : 0), y: o.anio(x) }) }
  }
  return r.sort((a, b) => b.p - a.p || b.y - a.y).map(q => q.x)
}

/** Prueba una copia: que abra, que se lea y en que idioma viene. */
async function probar(url, o) {
  const t = Date.now()
  if (/m3u8/i.test(ext(url))) { const r = await o.texto(url, 9000); if (!/^\s*#EXTM3U/.test(r)) throw new Error('formato'); return { u: url, ms: Date.now() - t, med: { t: o.ahora } } }
  const med = await Medidor.medir({ url, title: '' }, { ahora: o.ahora, rango: o.rango })
  if (med.n || !(med.gb >= 0.05)) throw new Error('formato')
  return { u: url, ms: Date.now() - t, med }
}
/**
 * l: enlaces por probar. o: { de: la que se pego, sub: la original ya era subtitulada, ms: tope, rango, texto }.
 * o.segura: copia liviana del mismo archivo; con esa basta.
 * Vuelve apenas hay una buena en español (con un respiro para que llegue una mejor) o al agotarse la lista o el tiempo.
 */
function buscar(l, o) {
  o = Object.assign({ ms: 22000, respiro: 1500, max: 3 }, o); o.ahora = o.ahora || Date.now()
  const ini = Date.now(), buenas = [], lenta = casa(o.de)
  const nota = b => (b.med.es === 1 ? 0 : b.med.es === 0 ? 100 : 10) + (Medidor.lenta(b.med) ? 40 : 0) + (casa(b.u) === lenta && b.u !== o.segura ? 20 : 0) + b.ms / 2000
  return new Promise(listo => {
    let quedan = l.length, fin = false, reloj, pausa
    const cerrar = () => { if (fin) return; fin = true; clearTimeout(reloj); clearTimeout(pausa); listo({ urls: buenas.sort((a, b) => nota(a) - nota(b)).slice(0, o.max), probadas: l.length - quedan, ms: Date.now() - ini }) }
    if (!quedan) { cerrar(); return }
    reloj = setTimeout(cerrar, o.ms)
    for (const u of l) probar(u, o).then(b => { if (!fin && (b.med.es !== 0 || o.sub)) { buenas.push(b); if (b.med.es !== 0 && (b.u === o.segura || casa(b.u) !== lenta && !Medidor.lenta(b.med)) && !pausa) pausa = setTimeout(cerrar, o.respiro) } }, () => {}).then(() => { if (!--quedan) cerrar() })
  })
}
/** texto: lineas { t, de, u, med } que dejo el receptor. Marca esos enlaces como sanos; devuelve cuantos. */
function aplicar(texto, items, ahora) {
  let n = 0
  for (const ln of String(texto || '').split('\n')) {
    let h; try { h = JSON.parse(ln) } catch { continue }
    const it = h && items[h.u]; if (!it || !(h.t > ahora - 72 * HORA) || h.t > ahora + HORA || h.t <= (it.checked || 0)) continue
    it.ok = it.checked = h.t; it.fails = 0; it.motivo = ''; it.okN = (it.okN || 0) + 1; it.tot = (it.tot || 0) + 1
    if (!it.formato) it.formato = /m3u8/i.test(ext(h.u)) ? 'hls' : ext(h.u).toLowerCase(); if (h.med && h.med.gb) it.med = h.med; n++
  }
  return n
}
module.exports = { claves, indice, sumar, faltos, probar, buscar, aplicar, muerto }
