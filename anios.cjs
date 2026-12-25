// Motor de años: busca el año de las peliculas que no lo traen en el titulo (buscador abierto de IMDb, sin claves).
// Un año equivocado es peor que ninguno: solo se acepta un titulo casi identico y sin ambiguedad. Resultado en cache.
// Funciones puras (la red se inyecta) para poder probarlas.
'use strict'
const P = require('./portadas.cjs')
const DIA = 86400000

// Año del mejor candidato o 0 si no hay uno confiable (titulo casi identico y todos los parecidos con el mismo año).
const TIPOS_PELICULA = ['movie', 'tvMovie'], TIPOS_SERIE = ['tvSeries', 'tvMiniSeries']
function elegirAnio(respuesta, titulo, tipos) {
  const ok = tipos || TIPOS_PELICULA
  const lista = ((respuesta && respuesta.d) || []).filter(x => x && x.y > 1900 && (ok.includes(x.qid) || (!tipos && x.q === 'feature')))
  const c = lista.slice(0, 5).map(x => ({ y: x.y, sim: Math.max(P.similitud(titulo, x.l), P.similitud(titulo, x.s || '')) })).filter(x => x.sim >= 0.85)
  if (!c.length) return 0
  const top = Math.max(...c.map(x => x.sim))
  const mejores = c.filter(x => x.sim >= top - 0.001)
  return new Set(mejores.map(x => x.y)).size === 1 ? mejores[0].y : 0
}

// datos: items del catalogo (t, y, g, f). tipoFn(x) devuelve 'pelicula' para las peliculas. cache: { clave: { y, t } } persistente.
async function completar(datos, cache, opt) {
  const { tipoFn, serieFn, fetchJson, ahora = Date.now(), max = 40, pausa = 350 } = opt
  const info = { consultados: 0, hallados: 0, aplicados: 0, pendientes: 0, corregidos: 0, limite: false }
  const clave = x => P.claveTitulo(x.t)
  // Autocorreccion: si el mismo titulo aparece con un año explicito distinto al guardado, el cache se descarta y el titulo queda como ambiguo (sin año).
  for (const x of datos) {
    if (!(x.y > 0)) continue
    const k = clave(x), v = cache[k]
    if (v && v.y && v.y !== x.y) { cache[k] = { y: 0, t: ahora, amb: true }; info.corregidos++ }
  }
  const sin = datos.filter(x => !(x.y > 0) && tipoFn(x) === 'pelicula' && clave(x).length >= 3)
  const vistas = new Set(), cola = []
  for (const x of sin) {
    const k = clave(x), v = cache[k]
    if (vistas.has(k)) continue
    vistas.add(k)
    if (v && ahora - v.t < (v.y ? 90 : v.amb ? 60 : 14) * DIA) continue
    cola.push(x)
  }
  info.pendientes = cola.length
  for (const x of cola.slice(0, max)) {
    const k = clave(x), u = P.urlBusqueda(x.t)
    if (!u) continue
    try {
      const y = elegirAnio(await fetchJson(u), x.t)
      cache[k] = { y, t: ahora }
      info.consultados++; if (y) info.hallados++
    } catch (e) { if (e && e.status) { info.limite = true; break } }
    if (pausa) await new Promise(r => setTimeout(r, pausa))
  }
  for (const x of sin) { const v = cache[clave(x)]; if (v && v.y) { x.y = v.y; info.aplicados++ } }
  // Series: el año de estreno de la serie (no el del capitulo) para ordenarlas por lanzamiento. Va en x.sy, una consulta por serie.
  if (serieFn) {
    const nombres = new Map() // clave de serie -> nombre
    for (const x of datos) { if (tipoFn(x) !== 'serie') continue; const n = serieFn(x); if (n && P.claveTitulo(n).length >= 3) nombres.set('s|' + P.claveTitulo(n), n) }
    let hechas = 0
    for (const [k, n] of nombres) {
      const v = cache[k]
      if (v && ahora - v.t < (v.y ? 180 : 21) * DIA) continue
      if (info.consultados + hechas >= max || info.limite) break
      const u = P.urlBusqueda(n); if (!u) continue
      try { const y = elegirAnio(await fetchJson(u), n, TIPOS_SERIE); cache[k] = { y, t: ahora }; hechas++; if (y) info.hallados++ } catch (e) { if (e && e.status) { info.limite = true; break } }
      if (pausa) await new Promise(r => setTimeout(r, pausa))
    }
    info.consultados += hechas
    for (const x of datos) { if (tipoFn(x) !== 'serie') continue; const n = serieFn(x); const v = n && cache['s|' + P.claveTitulo(n)]; if (v && v.y) { x.sy = v.y; info.series = (info.series || 0) + 1 } }
  }
  info.pendientes = Math.max(0, info.pendientes - info.consultados)
  return info
}
module.exports = { elegirAnio, completar }
