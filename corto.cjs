// Catalogo corto para apps: lo justo para pintar y reproducir, sin los respaldos (van aparte y se piden al abrir un canal).
//  - catalogo-corto.json: { v, n, cats, items: [{i,t,u,l,f,p,y,k,d,tp,mp,su,dr,du}] }  (k = indice en cats)
//  - catalogo-app.json: lo mismo para las apps nuevas, con una sola ficha por serie { ..., nc: cuantos capitulos, sid, r }; los capitulos van en series/<sid>.json y se piden al abrir la serie (r = su revision)
//  - catalogo-respaldos.json: { "<i>": [urls] } solo para los canales que tienen respaldo
// Funciones puras; escribir a disco lo hace el generador.
'use strict'
const Cat = require('./categorias.cjs')
// Servidores de imagenes que mandan de http a https: Android no sigue ese salto y la imagen no aparece (medido 25-12-2026).
const SOLO_HTTPS = /^http:\/\/((?:[\w.-]+\.)?(?:acsta\.net|allocine\.fr|postimg\.cc|imgur\.com|gkpb\.com\.br|m3u\.cl|jn19television\.com)\/)/i
const CODIGO = /^\s*(?:LATAM|LAT|CINE|KIDS|SERIES|CUL|ENT|VAR|NOV|REL|INT|NOT|DEP|MUS|CL|CHI|MX|AR|CO|PE|PY|UY|EC|VE|BO|ES|US)\s*\|\s*(?=\S)/
function armar(datos) {
  const Tit = require('./titulos.cjs'), cats = [], idx = new Map(), items = [], resp = {}
  let limpios = 0
  const gs = Cat.gruposSerie(datos), ord = new Map() // series sin numero en el titulo: se agrupan por el nombre del grupo
  datos.forEach((x, i) => {
    const c = x.cat || ''
    if (!idx.has(c)) { idx.set(c, cats.length); cats.push(c) }
    const o = { i, t: x.t, u: x.u, k: idx.get(c) }
    const tp = Cat.tipo(x, gs) // tipo decidido en el servidor para que las apps no adivinen: p = pelicula, s = serie capitulo; sin campo = en vivo
    const lim = Tit.limpiar(x.t, tp === 'pelicula' ? 'p' : tp === 'serie' ? 's' : 'v', x.y); const ver = tp === 'pelicula' ? Tit.escribir(x.te || lim) : tp === 'serie' ? Tit.escribir(lim) : lim; if (ver !== x.t) { o.t = ver; limpios++ } // titulo legible; el original sigue en catalogo.json
    if (x.l) o.l = x.l.replace(SOLO_HTTPS, 'https://$1')
    if (x.f) o.f = x.f
    if (x.p) o.p = x.p
    if (x.y) o.y = x.y
    if (x.fb) o.b = x.fb // imagen horizontal sin texto (ruta de TMDB) para portadas grandes
    if (x.ca) { o.ca = x.ca; if (x.cq) o.cq = 1 } // calificacion de TMDB en decimas (78 = 7,8); cq = con muchos votos
    if (x.sy) o.sy = x.sy // año de estreno de la serie (IMDb), para ordenar series por lanzamiento
    if (x.d) o.d = 1
    if (x.su) o.su = 1 // solo subtitulada: no se encontro audio en español
    if (x.dr) o.dr = 1 // trae restos de proteccion: la app de Samsung lo abre con su segundo reproductor
    if (x.du) o.du = 1 // otra copia de una pelicula que ya tiene tarjeta: la app no la lista, pero la conserva para lo que se estaba viendo
    if (tp === 'pelicula') o.tp = 'p'
    else if (tp === 'serie') { o.tp = 's'; const si = Cat.serieInfo(x, gs, ord); if (si) { o.sn = si.n; o.st = si.t; o.se = si.e } } // sn = nombre de la serie, st = temporada, se = capitulo
    if (x.appMec) o.mp = x.appMec // mecanismo que aprendio el cerebro para este canal (solo si hay datos)
    items.push(o)
    if (Array.isArray(x.a) && x.a.length) resp[i] = x.a
  })
  // "CL | ESPN Premium" se muestra "ESPN Premium": solo en pantalla (la identidad del canal no cambia) y solo si ese nombre no lo usa otro canal.
  const corto = o => o.t.replace(CODIGO, ''), usos = new Map()
  for (const o of items) if (!o.tp) { const n = corto(o).toLowerCase(); usos.set(n, (usos.get(n) || 0) + 1) }
  for (const o of items) if (!o.tp && CODIGO.test(o.t) && usos.get(corto(o).toLowerCase()) === 1) o.t = corto(o)
  const unidas = require('./identidad.cjs').unificar(items) // une nombres de la misma serie
  for (const o of items) if (o.sn) o.sn = Tit.escribir(o.sn)
  return { corto: { v: 1, n: items.length, cats, items, tl: limpios }, respaldos: resp, seriesUnidas: unidas }
}
const CARTEL = /media-amazon\.com|(?:tmdb|themoviedb)\.org\/t\/p\//, huella = (s, n) => require('crypto').createHash('sha1').update(s).digest('hex').slice(0, n)
const TOPE_VIEJO = 24000 // capitulos que lee de una vez una app anterior a los capitulos aparte: mas la pondria pesada
/** Separa los capitulos: una ficha por serie en el catalogo y un archivo por serie. Puro. */
function separar(corto, respaldos) {
  const g = new Map(), items = [], archivos = {}, orden = (a, b) => (a.st || 1) - (b.st || 1) || (a.se || 0) - (b.se || 0) || a.i - b.i
  for (const o of corto.items) if (o.sn) { let l = g.get(o.sn); if (!l) { g.set(o.sn, l = []); items.push(l) } l.push(o) } else items.push(o)
  const comun = (l, k) => { const n = new Map(); for (const o of l) if (o[k] !== undefined) n.set(o[k], (n.get(o[k]) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]) }, max = (l, k) => l.reduce((m, o) => Math.max(m, o[k] || 0), 0)
  for (let j = 0; j < items.length; j++) {
    const l = items[j]; if (!Array.isArray(l)) continue
    l.sort(orden); const f = Object.assign({}, l[0]), ls = comun(l, 'l'), b = comun(l, 'b')[0]
    f.k = comun(l, 'k')[0]; const im = ls.find(x => CARTEL.test(x)) || ls.find(x => !x.includes('archive.org/services/img')) || ls[0]; if (im) f.l = im
    if (b) f.b = b; for (const k of ['ca', 'cq', 'sy']) { const v = max(l, k); if (v) f[k] = v }
    let sid = huella(require('./identidad.cjs').clave(f.sn) || f.sn, 10); while (archivos[sid]) sid = huella(sid, 10)
    const c = l.map(o => { const x = { t: o.t, u: o.u, st: o.st || 1, se: o.se || 0 }; for (const k of ['f', 'p', 'y', 'd', 'su', 'dr', 'mp']) if (o[k]) x[k] = o[k]; if (o.l && o.l !== f.l) x.l = o.l; if (respaldos[o.i]) x.a = respaldos[o.i]; return x })
    f.nc = l.length; f.sid = sid; f.r = huella(JSON.stringify([f.sn, c]), 8); archivos[sid] = { v: 1, s: f.sn, r: f.r, c }; items[j] = f
  }
  return { app: Object.assign({}, corto, { v: 2, n: corto.n, items }), archivos }
}
/** Para las apps anteriores: si hay mas capitulos que el tope, quedan las series que llegaron primero, siempre enteras. */
function recortar(corto, tope, desde) {
  const g = new Map(); let n = 0
  for (const o of corto.items) if (o.sn) { n++; const s = g.get(o.sn) || g.set(o.sn, { n: 0, d: Infinity }).get(o.sn); s.n++; s.d = Math.min(s.d, (desde && desde(o)) || Infinity) }
  if (n <= tope) return corto
  let q = tope; const si = new Set(); for (const [k, s] of [...g].sort((a, b) => a[1].d - b[1].d || (a[0] < b[0] ? -1 : 1))) if (s.n <= q) { q -= s.n; si.add(k) }
  const items = corto.items.filter(o => !o.sn || si.has(o.sn)); return Object.assign({}, corto, { n: items.length, items })
}
/** op.novedades: memoria de novedades; op.desde(url): cuando se vio por primera vez. */
function escribir(datos, dir, op = {}) {
  const fs = require('fs'), r = armar(datos); let nov = null
  if (op.novedades) try { nov = r.corto.nov = require('./novedades.cjs').calcular(op.novedades, r.corto.items, op.ahora || Date.now(), op.desde && (o => op.desde(o.u))) } catch (e) { nov = { error: e.message } }
  const s = separar(r.corto, r.respaldos), D = dir + '/series', bueno = /^[0-9a-f]{10}\.json$/; let cambiadas = 0
  fs.mkdirSync(D, { recursive: true })
  for (const id in s.archivos) { const f = D + '/' + id + '.json', t = JSON.stringify(s.archivos[id]); let ya = ''; try { ya = fs.readFileSync(f, 'utf8') } catch { /* serie nueva */ } if (ya !== t) { fs.writeFileSync(f, t); cambiadas++ } }
  for (const f of fs.readdirSync(D)) if (bueno.test(f) && !s.archivos[f.slice(0, 10)]) fs.unlinkSync(D + '/' + f)
  fs.writeFileSync(dir + '/catalogo-app.json', JSON.stringify(s.app)) // despues de los capitulos: nunca anuncia una serie que aun no esta
  fs.writeFileSync(dir + '/catalogo-corto.json', JSON.stringify(recortar(r.corto, TOPE_VIEJO, op.desde && (o => op.desde(o.u)))))
  fs.writeFileSync(dir + '/catalogo-respaldos.json', JSON.stringify(r.respaldos))
  return { items: r.corto.n, conRespaldo: Object.keys(r.respaldos).length, seriesUnidas: r.seriesUnidas, novedades: nov, series: { total: Object.keys(s.archivos).length, cambiadas } }
}
module.exports = { armar, escribir, separar, recortar }
