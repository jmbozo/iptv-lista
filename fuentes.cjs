// Rotacion de fuentes: la lista tiene un tope y, sin limpieza, se llena de listas que no aportan y no entra ninguna nueva (paso el 26-12-2026).
// Sale la que se leyo varias veces sin aportar un solo enlace; se recuerda unos dias para no volver a leerla y luego puede entrar otra vez.
'use strict'
const HORA = 3600000, DIA = 24 * HORA, LECTURAS = 3, PRUEBA = 20 * HORA, DESCANSO = 14, LIBRE = 0.1

/** Huella corta de un enlace (FNV de 53 bits): la memoria de descartadas pesa poco. */
function huella(u) { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < u.length; i++) { const c = u.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13) } return ((a >>> 0) * 0x200000 + (b >>> 11)).toString(36) }
const fija = f => (f.confianza || 0) >= 1 || f.bloqueada
/** Descartada hace poco: no se agrega de nuevo. */
const descartada = (state, u, ahora) => ((state.descartadas || {})[huella(u)] || 0) > ahora / DIA

/** Saca las que no aportan. Si aun falta espacio, siguen las de peor rendimiento, hasta dejar libre un 10 % para las nuevas (mas si el vigia lo pide con extra). */
function depurar(state, items, ahora, tope, extra) {
  const F = state.feeds || {}, D = state.descartadas || (state.descartadas = {}), hoy = ahora / DIA
  for (const k in D) if (D[k] <= hoy) delete D[k]
  const m = new Map(); for (const u in items) { const x = items[u]; let r = m.get(x.fuente); if (!r) m.set(x.fuente, r = [0, 0, 0]); r[0]++; if (x.ok && !x.fails) r[1]++; if (!x.checked) r[2]++ }
  const saca = f => { delete F[f.url]; D[huella(f.url)] = Math.ceil(hoy + DESCANSO) }
  let vacias = 0, flojas = 0; const resto = []
  for (const f of Object.values(F)) {
    if (fija(f)) continue; const r = m.get(f.url) || [0, 0, 0]
    // Un aviso de limite o un corte no es culpa de la lista: esas esperan mas lecturas.
    if (!r[0] && !f.agregados && !f.retirada && ahora - (f.first || 0) > PRUEBA && (f.rondas || 0) >= (/limite|tiempo_agotado|sin_respuesta/.test(f.motivo || '') ? LECTURAS * 4 : LECTURAS)) { saca(f); vacias++ } else if (!r[1] && !r[2] && f.last && ahora - (f.first || 0) > PRUEBA) resto.push([f.retirada ? 0 : r[0] ? 1 : 2, f.first || 0, f])
  }
  let sobra = Object.keys(F).length - Math.floor(tope * (1 - Math.min(0.5, LIBRE * (1 + (extra || 0)))))
  if (sobra > 0) for (const x of resto.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { if (sobra-- <= 0) break; saca(x[2]); flojas++ }
  return { vacias, flojas, descansan: Object.keys(D).length, libres: tope - Object.keys(F).length }
}
/** Turno de lectura: primero las nunca leidas; despues por espera, y la que da enlaces buenos avanza tres veces mas rapido. */
const turno = (f, ahora) => !f.last ? Infinity : (ahora - f.last) * (f.validos > 0 || (f.confianza || 0) >= 2 ? 3 : 1)
const ordenar = (l, ahora) => l.map(f => [turno(f, ahora), f]).sort((a, b) => a[0] === b[0] ? 0 : b[0] - a[0]).map(x => x[1])
module.exports = { huella, descartada, depurar, turno, ordenar }
