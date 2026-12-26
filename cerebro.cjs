// Cerebro del sistema: observa cada ronda, diagnostica, decide, aprende y explica lo que hizo. Funciones puras, sin red ni disco.
//  - memoria: historial de rondas, decisiones y rendimiento de cada busqueda (state.cerebro)
//  - aprendizaje: elige las busquedas que mas fuentes nuevas dieron, dejando un 25 % para explorar
//  - autoajuste: sube o baja su propia carga segun duracion, limites de servidores externos y caidas
//  - prediccion: tendencia de enlaces validos y dias para llegar a la meta
'use strict'
const HORA = 3600000
const META = 12000
const ESCALA = { carga: [0.8, 1.6], busqueda: [0.4, 1.6] }
const acota = (v, [a, b]) => Math.max(a, Math.min(b, v))
const mediana = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0 }

function nuevaMemoria() { return { v: 1, carga: 1, busqueda: 1, explora: 0.25, meta: META, hist: [], decisiones: [], consultas: { code: {}, peli: {}, web: {} } } }
function memoria(state) {
  const m = state.cerebro && state.cerebro.v === 1 ? state.cerebro : (state.cerebro = nuevaMemoria())
  m.consultas = m.consultas || { code: {}, peli: {}, web: {} }
  return m
}

// ---- Aprendizaje de busquedas -------------------------------------------------------------
// Puntaje = rendimiento medio (fuentes nuevas por uso) con optimismo para lo no probado y un bono por llevar tiempo sin usarse.
function puntaje(reg, ahora) {
  if (!reg || !reg.usos) return 2 // sin datos: se prueba pronto
  const rend = (reg.nuevos + 0.5) / (reg.usos + 1)
  const reposo = Math.min(1, (ahora - (reg.ult || 0)) / (24 * HORA))
  return rend * (0.5 + reposo)
}
// Elige n consultas: las mejores segun el puntaje, salvo una parte (explora) que se toma al azar para no estancarse.
function elegir(lista, reg, n, ahora, azar = Math.random, explora = 0.25) {
  const orden = [...lista].sort((a, b) => puntaje(reg[b], ahora) - puntaje(reg[a], ahora))
  const out = []
  const resto = [...orden]
  while (out.length < Math.min(n, lista.length)) {
    const i = azar() < explora ? Math.floor(azar() * resto.length) : 0
    out.push(resto.splice(i, 1)[0])
  }
  return out
}
function registrar(reg, q, nuevos, ahora) {
  const r = reg[q] || (reg[q] = { usos: 0, nuevos: 0, ult: 0 })
  r.usos++; r.nuevos += nuevos || 0; r.ult = ahora
  // Olvido suave: con muchos usos el pasado pesa menos, para seguir los cambios de GitHub.
  if (r.usos > 40) { r.usos = Math.round(r.usos * 0.6); r.nuevos = Math.round(r.nuevos * 0.6) }
}
function aprendizaje(m, ahora) {
  const filas = []
  for (const [tipo, reg] of Object.entries(m.consultas)) for (const [q, r] of Object.entries(reg)) if (r.usos >= 2) filas.push({ tipo, q: q.slice(0, 60), usos: r.usos, nuevos: r.nuevos, rend: +(r.nuevos / r.usos).toFixed(2) })
  filas.sort((a, b) => b.rend - a.rend)
  return { mejores: filas.slice(0, 5), peores: filas.filter(f => f.rend === 0).slice(-3), probadas: filas.length }
}

// ---- Prediccion ----------------------------------------------------------------------------
// Recta de minimos cuadrados sobre los ultimos puntos (validos vs horas).
function tendencia(hist) {
  const p = hist.slice(-40).filter(h => h.validos > 0)
  if (p.length < 6) return null
  const t0 = p[0].t, xs = p.map(h => (h.t - t0) / HORA), ys = p.map(h => h.validos)
  const n = xs.length, sx = xs.reduce((a, b) => a + b, 0), sy = ys.reduce((a, b) => a + b, 0)
  const sxx = xs.reduce((a, b) => a + b * b, 0), sxy = xs.reduce((a, x, i) => a + x * ys[i], 0)
  const den = n * sxx - sx * sx
  if (!den) return null
  const pend = (n * sxy - sx * sy) / den
  return { porHora: Math.round(pend * 10) / 10, horas: Math.round(xs[n - 1] * 10) / 10 }
}
function prediccion(m, validos) {
  const t = tendencia(m.hist)
  if (!t) return { estado: 'midiendo', texto: 'Aún reuniendo datos para predecir.' }
  const falta = m.meta - validos
  if (falta <= 0) return { estado: 'meta', porHora: t.porHora, texto: 'Meta de ' + m.meta + ' enlaces válidos alcanzada.' }
  if (t.porHora < 1) return { estado: 'estable', porHora: t.porHora, texto: 'Crecimiento casi detenido: se necesitan más fuentes para llegar a ' + m.meta + '.' }
  const dias = falta / t.porHora / 24
  return { estado: 'crece', porHora: t.porHora, dias: Math.round(dias * 10) / 10, texto: 'A ' + Math.round(t.porHora) + ' enlaces/hora llegará a ' + m.meta + ' en ' + (dias < 1 ? 'menos de un día' : Math.round(dias) + ' días') + '.' }
}

// ---- Pensar: observar, diagnosticar, decidir ------------------------------------------------
// obs: { ahora, ronda, validos, nuevos, comprobados, duracionSeg, errores:[...], rechazos:{...}, peliculas, alertaCalidad, fuentesNuevas }
function pensar(m, obs) {
  const diag = [], dec = []
  // El piso de carga subió a 0,8: una memoria vieja con menos se corrige sola.
  if (m.carga < ESCALA.carga[0]) { dec.push({ que: 'carga', de: m.carga, a: ESCALA.carga[0], por: 'Carga por debajo del mínimo nuevo (0,8): se corrige.' }); m.carga = ESCALA.carga[0] }
  // Cada servicio externo ya espera por su cuenta (limites.cjs). Al ritmo general solo le importa GitHub, el principal: los sitios que rechazan
  // en todas las rondas dejaban la busqueda y la carga clavadas en el minimo. Probar enlaces no usa esos servicios: la carga mira solo la duracion.
  const avisos = (obs.errores || []).filter(e => /429|403|limite|límite/i.test(String(e))).length, limites = (obs.errores || []).filter(e => /github/i.test(String(e)) && !/^seed/i.test(String(e)) && /429|403|limite|límite/i.test(String(e))).length
  const rech = Object.values(obs.rechazos || {}).reduce((a, b) => a + b, 0)
  const exito = obs.comprobados ? Math.max(0, 1 - rech / obs.comprobados) : null
  const previos = m.hist.slice(-8).map(h => h.validos).filter(Boolean)
  const med = mediana(previos)

  // 1) Caida brusca de validos: congelar ajustes agresivos y avisar.
  if (med && obs.validos < med * 0.85) {
    diag.push({ nivel: 'alto', texto: 'Caída de enlaces válidos: ' + obs.validos + ' frente a ' + Math.round(med) + ' habituales.' })
    if (m.carga !== 1) { dec.push({ que: 'carga', de: m.carga, a: 1, por: 'Hubo una caída: se vuelve a la carga normal para no empeorarla.' }); m.carga = 1 }
  } else if (med) diag.push({ nivel: 'ok', texto: 'Enlaces válidos estables (' + obs.validos + ', mediana reciente ' + Math.round(med) + ').' })

  // 2) Duracion: ajusta cuantos enlaces valida por ronda.
  if (obs.duracionSeg > 600) {
    const a = +acota(m.carga * 0.9, ESCALA.carga).toFixed(2)
    if (a !== m.carga) { dec.push({ que: 'carga', de: m.carga, a, por: 'La ronda tardó ' + obs.duracionSeg + ' s (más de 10 min): se baja la validación un 10 %.' }); m.carga = a }
    diag.push({ nivel: 'medio', texto: 'Rondas lentas (' + obs.duracionSeg + ' s).' })
  } else if (obs.duracionSeg >= 330 && m.carga < 1 && !(med && obs.validos < med * 0.85)) {
    // Ronda moderada: la carga baja no ayudaba (la duracion no dependia de ella), se recupera de a poco hasta 1.
    const a = +acota(m.carga * 1.05, [ESCALA.carga[0], 1]).toFixed(2)
    if (a !== m.carga) { dec.push({ que: 'carga', de: m.carga, a, por: 'Ronda de ' + obs.duracionSeg + ' s: se recupera la validación un 5 %.' }); m.carga = a }
  } else if (obs.duracionSeg && obs.duracionSeg < 330 && !(med && obs.validos < med * 0.85)) {
    const a = +acota(m.carga * 1.1, ESCALA.carga).toFixed(2)
    if (a !== m.carga) { dec.push({ que: 'carga', de: m.carga, a, por: 'La ronda tardó solo ' + obs.duracionSeg + ' s: se sube la validación un 10 %.' }); m.carga = a }
  }

  // 3) Limites de servidores externos: baja o sube las consultas de busqueda.
  if (limites >= 2) {
    const a = +acota(m.busqueda * 0.75, ESCALA.busqueda).toFixed(2)
    if (a !== m.busqueda) { dec.push({ que: 'busqueda', de: m.busqueda, a, por: limites + ' avisos de límite de GitHub: se reducen las consultas un 25 %.' }); m.busqueda = a }
    diag.push({ nivel: 'medio', texto: 'Servidores externos pidiendo pausa (' + avisos + ' avisos).' })
  } else if (limites === 0 && m.busqueda < 1) {
    const a = +acota(m.busqueda * 1.15, ESCALA.busqueda).toFixed(2)
    dec.push({ que: 'busqueda', de: m.busqueda, a, por: 'GitHub sin límites en esta ronda: se recupera el ritmo de búsqueda.' }); m.busqueda = a
  }

  // 4) Estancamiento de la busqueda: si en las ultimas 12 rondas no hubo fuentes nuevas, explora mas.
  const ult = m.hist.slice(-11).concat([{ fuentesNuevas: obs.fuentesNuevas || 0 }])
  const sinNuevas = ult.length >= 12 && ult.every(h => !h.fuentesNuevas)
  if (sinNuevas && m.explora < 0.5) { dec.push({ que: 'explora', de: m.explora, a: 0.5, por: '12 rondas sin fuentes nuevas: se explora más con consultas poco usadas.' }); m.explora = 0.5; diag.push({ nivel: 'medio', texto: 'La búsqueda de fuentes se estancó.' }) }
  else if (!sinNuevas && m.explora > 0.25) { dec.push({ que: 'explora', de: m.explora, a: 0.25, por: 'Volvieron a aparecer fuentes nuevas: se vuelve a explorar menos.' }); m.explora = 0.25 }

  // 4b) Lo que reportan las apps al reproducir de verdad.
  if (obs.app && obs.app.fallando) diag.push({ nivel: 'medio', texto: 'Las apps vieron fallar de verdad ' + obs.app.fallando + ' enlaces: bajan de prioridad y se buscan respaldos.' })
  else if (obs.app && obs.app.eventos) diag.push({ nivel: 'ok', texto: 'Las apps reportaron ' + obs.app.eventos + ' eventos de reproducción sin fallos graves.' })

  // 5) Calidad de peliculas.
  if (obs.alertaCalidad) diag.push({ nivel: 'alto', texto: 'El control de calidad marcó películas sospechosas.' })
  if (exito !== null && exito < 0.55) diag.push({ nivel: 'medio', texto: 'Solo ' + Math.round(exito * 100) + ' % de lo comprobado funcionó (normal con muchas fuentes nuevas).' })

  // Memoria
  m.hist.push({ t: obs.ahora, ronda: obs.ronda, validos: obs.validos, nuevos: obs.nuevos || 0, peliculas: obs.peliculas || 0, dur: obs.duracionSeg || 0, fuentesNuevas: obs.fuentesNuevas || 0 })
  if (m.hist.length > 300) m.hist.splice(0, m.hist.length - 300)
  for (const d of dec) m.decisiones.push({ t: obs.ahora, ronda: obs.ronda, ...d })
  if (m.decisiones.length > 60) m.decisiones.splice(0, m.decisiones.length - 60)

  const pred = prediccion(m, obs.validos)
  return {
    ronda: obs.ronda, meta: m.meta, carga: m.carga, busqueda: m.busqueda, explora: m.explora,
    exito: exito === null ? null : Math.round(exito * 100),
    diagnostico: diag, decisionesAhora: dec, decisionesRecientes: m.decisiones.slice(-8).reverse(),
    prediccion: pred, aprendizaje: aprendizaje(m, obs.ahora)
  }
}

module.exports = { memoria, nuevaMemoria, elegir, registrar, puntaje, pensar, tendencia, prediccion, aprendizaje, META }
