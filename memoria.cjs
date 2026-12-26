// Memoria del motor en disco: guarda lo mismo ocupando mucho menos. GitHub rechaza archivos de 100 MB y esta crece en cada ronda.
// La direccion ya es la clave de cada enlace (no se repite), los campos vacios no se escriben y la lista de origen va como numero.
'use strict'
const VACIOS = { group: '', fuente: '', pais: '', paisNombre: '', region: '', idioma: '', audio: '', motivo: '', formato: '', year: 0, ok: 0, checked: 0, fails: 0 }
const TOPE = 80e6 // sobre esto se sueltan enlaces que nunca sirvieron

function compactar(state) {
  const items = {}, idx = new Map(), fuentes = []
  for (const u of Object.keys(state.items || {})) {
    const x = state.items[u], o = {}
    for (const k of Object.keys(x)) {
      const v = x[k]
      if (v === undefined || (k === 'url' && v === u) || (k in VACIOS && v === VACIOS[k])) continue
      if (k === 'tvg' && v) { const t = {}; for (const q of Object.keys(v)) if (v[q] !== '') t[q] = v[q]; if (Object.keys(t).length) o.tvg = t; continue }
      if (k === 'fuente') { if (!idx.has(v)) { idx.set(v, fuentes.length); fuentes.push(v) } o.fuente = idx.get(v); continue }
      o[k] = v
    }
    items[u] = o
  }
  return Object.assign({}, state, { formato: 2, fuentesIdx: fuentes, items })
}
/** Deja la memoria como la usa el motor. Entiende tambien el formato antiguo. */
function expandir(state) {
  if (!state || state.formato !== 2) return state
  const fs = state.fuentesIdx || []
  for (const u of Object.keys(state.items || {})) {
    const x = state.items[u], f = x.fuente
    state.items[u] = Object.assign({ title: '', url: u }, VACIOS, x, { tvg: Object.assign({ id: '', name: '', logo: '' }, x.tvg), fuente: typeof f === 'number' ? fs[f] || '' : f || '' })
  }
  delete state.formato; delete state.fuentesIdx
  return state
}
/** Texto para guardar. Si aun asi pasa del tope, suelta primero los enlaces que nunca funcionaron, los mas fallidos antes. */
function texto(state, tope) {
  tope = tope || TOPE
  let t = JSON.stringify(compactar(state)), sueltos = 0
  if (Buffer.byteLength(t) > tope) {
    const malos = Object.keys(state.items).filter(u => !state.items[u].ok && (state.items[u].fails || 0) >= 2).sort((a, b) => (state.items[b].fails || 0) - (state.items[a].fails || 0) || (state.items[a].checked || 0) - (state.items[b].checked || 0))
    while (Buffer.byteLength(t) > tope && malos.length) { for (const u of malos.splice(0, Math.max(500, Math.ceil(malos.length / 4)))) { delete state.items[u]; sueltos++ } t = JSON.stringify(compactar(state)) }
  }
  return { texto: t, sueltos, mb: Math.round(Buffer.byteLength(t) / 1e5) / 10 }
}
module.exports = { compactar, expandir, texto }
