// Motor de identidad de series: une nombres que son la misma serie (mayusculas, idioma, "T1", prefijos numericos, "Serie" y "Serie - Temporada 1")
// para que los capitulos sueltos se junten en una sola tarjeta. Funciones puras.
'use strict'
const plano = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Clave de comparacion: sin tildes, sin etiquetas de idioma o calidad, sin "T1" final, sin numero de orden al inicio.
function clave(n) {
  let s = plano(n)
  s = s.replace(/\b(latino|castellano|espanol|spanish|dual|sub|subtitulado|doblado|hd|1080p|720p)\b/g, ' ')
  s = s.replace(/\s+t\d{1,2}\s*$/, ' ').replace(/^\s*\d{1,3}\s+(?=[a-z])/, ' ')
  return s.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

// Nombre para mostrar: sin etiquetas de idioma, "T1" final ni numero de orden inicial.
function bonito(n) {
  return String(n || '').replace(/\s+\b(Latino|Castellano|Español|Dual|Sub)\b\s*$/i, '').replace(/\s+T\d{1,2}\s*$/i, '').replace(/^\s*\d{1,3}\s+(?=[A-Za-zÁÉÍÓÚÑ])/, '').replace(/[\s_\-]+$/, '').trim()
}

// items: objetos con sn (nombre de la serie). Unifica sn en cada uno y devuelve cuantas series se juntaron.
function unificar(items) {
  const cuenta = new Map() // clave -> Map(nombre -> veces)
  for (const o of items) {
    if (!o.sn) continue
    const k = clave(o.sn); if (k.length < 2) continue
    const m = cuenta.get(k) || new Map(); m.set(bonito(o.sn), (m.get(bonito(o.sn)) || 0) + 1); cuenta.set(k, m)
  }
  // Un nombre corto que abre a otro ("pucca" y "pucca temporada 1") se junta con el corto.
  const claves = [...cuenta.keys()].sort((a, b) => a.length - b.length)
  const destino = new Map()
  for (const k of claves) {
    let d = k
    for (const c of claves) { if (c.length >= 4 && c !== k && k.startsWith(c + ' ')) { d = destino.get(c) || c; break } }
    destino.set(k, d)
  }
  const nombre = new Map() // clave destino -> nombre mas frecuente
  for (const [k, m] of cuenta) { const d = destino.get(k); const a = nombre.get(d); const mejor = [...m.entries()].sort((x, y) => y[1] - x[1])[0]; if (!a || mejor[1] > a[1]) nombre.set(d, mejor) }
  let unidas = 0
  const antes = new Set(items.filter(o => o.sn).map(o => o.sn))
  for (const o of items) {
    if (!o.sn) continue
    const k = clave(o.sn); if (!destino.has(k)) continue
    o.sn = nombre.get(destino.get(k))[0]
  }
  const despues = new Set(items.filter(o => o.sn).map(o => o.sn))
  unidas = antes.size - despues.size
  return unidas
}
module.exports = { clave, bonito, unificar }
