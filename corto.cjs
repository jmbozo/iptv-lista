// Catalogo corto para apps: lo justo para pintar y reproducir, sin los respaldos (van aparte y se piden al abrir un canal).
//  - catalogo-corto.json: { v, n, cats, items: [{i,t,u,l,f,p,y,k,d,tp,mp,su,dr,du}] }  (k = indice en cats)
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
/** op.novedades: memoria de novedades; op.desde(url): cuando se vio por primera vez. */
function escribir(datos, dir, op = {}) {
  const fs = require('fs'), r = armar(datos); let nov = null
  if (op.novedades) try { nov = r.corto.nov = require('./novedades.cjs').calcular(op.novedades, r.corto.items, op.ahora || Date.now(), op.desde && (o => op.desde(o.u))) } catch (e) { nov = { error: e.message } }
  fs.writeFileSync(dir + '/catalogo-corto.json', JSON.stringify(r.corto))
  fs.writeFileSync(dir + '/catalogo-respaldos.json', JSON.stringify(r.respaldos))
  return { items: r.corto.n, conRespaldo: Object.keys(r.respaldos).length, seriesUnidas: r.seriesUnidas, novedades: nov }
}
module.exports = { armar, escribir }
