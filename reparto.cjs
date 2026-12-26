// Reparto del esfuerzo: cuantos enlaces prueba cada tipo (canales, peliculas, series) en la parte de la ronda que suma contenido.
// Cada tipo recibe segun lo que se espera ganar: pendientes por estrenar x cuantos resultan buenos (aprendido, con olvido). Ninguno baja de su minimo.
// Ademas aparta un cupo para lo que ya funciona y lleva demasiado sin revisarse. Memoria en state.reparto.
'use strict'
const TIPOS = ['tv', 'peliculas', 'series'], MINIMO = { tv: 0.2, peliculas: 0.2, series: 0.15 }, OLVIDO = 0.9

/** Aciertos estimados de cada tipo. Parte de un 20 % supuesto, que pesa como 20 pruebas. */
const acierto = (mem, k) => { const m = (mem && mem[k]) || {}; return ((m.buenos || 0) + 4) / ((m.probados || 0) + 20) }

/** Partes (suman 1). pend: { tipo: enlaces sin estrenar que se pueden probar }. freno: { tipo: 0..1 } si conviene ir mas lento. */
function partes(mem, pend, cupo, freno) {
  const valor = {}; let suma = 0
  for (const k of TIPOS) { valor[k] = acierto(mem, k) * Math.min(pend[k] || 0, cupo) * (freno && freno[k] != null ? freno[k] : 1); suma += valor[k] }
  const libre = 1 - TIPOS.reduce((a, k) => a + MINIMO[k], 0), r = {}
  for (const k of TIPOS) r[k] = MINIMO[k] + libre * (suma ? valor[k] / suma : 1 / TIPOS.length)
  return r
}
/** Orden para entregar lo que sobra: primero donde mas se acierta. */
const orden = (mem, freno) => TIPOS.slice().sort((a, b) => acierto(mem, b) * ((freno && freno[b]) || 1) - acierto(mem, a) * ((freno && freno[a]) || 1))

/** Anota los estrenos de la ronda. pruebas: [{ tipo, estreno, bien, perdonada }] */
function aprender(state, pruebas) {
  const mem = state.reparto || (state.reparto = {})
  for (const k of TIPOS) { const m = mem[k] || (mem[k] = { probados: 0, buenos: 0 }), l = pruebas.filter(p => p.tipo === k && p.estreno && !p.perdonada); if (!l.length) continue; m.probados = Math.round((m.probados * OLVIDO + l.length) * 10) / 10; m.buenos = Math.round((m.buenos * OLVIDO + l.filter(p => p.bien).length) * 10) / 10 }
  return mem
}

/** Lo que funciona y esta atrasado, primero lo mas atrasado. plazo(x): cada cuanto toca revisarlo (ms). */
function atrasados(items, ahora, plazo, max) {
  const l = []
  for (const x of items) { if (!x.ok || x.fails || !x.checked || ahora - x.ok > 120 * 3600000 && plazo(x) < 48 * 3600000) continue; const r = (ahora - x.checked) / plazo(x); if (r >= 1.5) l.push([r, x]) }
  return { total: l.length, lista: l.sort((a, b) => b[0] - a[0]).slice(0, max).map(p => p[1]) }
}
module.exports = { TIPOS, MINIMO, acierto, partes, orden, aprender, atrasados }
