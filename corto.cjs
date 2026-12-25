// Catalogo corto para apps: lo justo para pintar y reproducir, sin los respaldos (van aparte y se piden al abrir un canal).
//  - catalogo-corto.json: { v, n, cats, items: [{i,t,u,l,f,p,y,k,d}] }  (k = indice en cats)
//  - catalogo-respaldos.json: { "<i>": [urls] } solo para los canales que tienen respaldo
// Funciones puras; escribir a disco lo hace el generador.
'use strict'
function armar(datos) {
  const cats = [], idx = new Map(), items = [], resp = {}
  datos.forEach((x, i) => {
    const c = x.cat || ''
    if (!idx.has(c)) { idx.set(c, cats.length); cats.push(c) }
    const o = { i, t: x.t, u: x.u, k: idx.get(c) }
    if (x.l) o.l = x.l
    if (x.f) o.f = x.f
    if (x.p) o.p = x.p
    if (x.y) o.y = x.y
    if (x.d) o.d = 1
    if (x.appMec) o.mp = x.appMec // mecanismo que aprendio el cerebro para este canal (solo si hay datos)
    items.push(o)
    if (Array.isArray(x.a) && x.a.length) resp[i] = x.a
  })
  return { corto: { v: 1, n: items.length, cats, items }, respaldos: resp }
}
function escribir(datos, dir) {
  const fs = require('fs'), r = armar(datos)
  fs.writeFileSync(dir + '/catalogo-corto.json', JSON.stringify(r.corto))
  fs.writeFileSync(dir + '/catalogo-respaldos.json', JSON.stringify(r.respaldos))
  return { items: r.corto.n, conRespaldo: Object.keys(r.respaldos).length }
}
module.exports = { armar, escribir }
