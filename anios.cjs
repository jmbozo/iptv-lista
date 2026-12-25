// Motor de años: busca el año de las peliculas que no lo traen en el titulo (buscador abierto de IMDb, sin claves).
// Un año equivocado es peor que ninguno: solo se acepta un titulo casi identico y sin ambiguedad. Resultado en cache.
// Funciones puras (la red se inyecta) para poder probarlas.
'use strict'
const P = require('./portadas.cjs')
const DIA = 86400000

// Año del mejor candidato o 0 si no hay uno confiable (titulo casi identico y todos los parecidos con el mismo año).
function elegirAnio(respuesta, titulo) {
  const lista = ((respuesta && respuesta.d) || []).filter(x => x && x.y > 1900 && (x.qid === 'movie' || x.qid === 'tvMovie' || x.q === 'feature'))
  const c = lista.slice(0, 5).map(x => ({ y: x.y, sim: Math.max(P.similitud(titulo, x.l), P.similitud(titulo, x.s || '')) })).filter(x => x.sim >= 0.85)
  if (!c.length) return 0
  const top = Math.max(...c.map(x => x.sim))
  const mejores = c.filter(x => x.sim >= top - 0.001)
  return new Set(mejores.map(x => x.y)).size === 1 ? mejores[0].y : 0
}

// datos: items del catalogo (t, y, g, f). tipoFn(x) devuelve 'pelicula' para las peliculas. cache: { clave: { y, t } } persistente.
async function completar(datos, cache, opt) {
  const { tipoFn, fetchJson, ahora = Date.now(), max = 40, pausa = 350 } = opt
  const info = { consultados: 0, hallados: 0, aplicados: 0, pendientes: 0, limite: false }
  const clave = x => P.claveTitulo(x.t)
  const sin = datos.filter(x => !(x.y > 0) && tipoFn(x) === 'pelicula' && clave(x).length >= 3)
  const vistas = new Set(), cola = []
  for (const x of sin) {
    const k = clave(x), v = cache[k]
    if (vistas.has(k)) continue
    vistas.add(k)
    if (v && ahora - v.t < (v.y ? 90 : 14) * DIA) continue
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
  info.pendientes = Math.max(0, info.pendientes - info.consultados)
  return info
}
module.exports = { elegirAnio, completar }
