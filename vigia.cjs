// Vigia de rendimiento: un motor puede terminar "bien" y no traer nada (el 26-12-2026 la lista de fuentes estuvo llena 42 rondas sin que nadie avisara).
// Cuenta las rondas seguidas en que cada buscador trabaja y trae cero, busca la causa y la remedia solo:
//   tope lleno  -> pide lugar (sale lo que menos aporta) y vuelve a intentar enseguida;
//   sin tope    -> primero explora consultas poco usadas; si sigue en cero, descansa 1 h, 2 h, 4 h... hasta 12 h y vuelve a intentar.
// En cuanto trae algo, todo vuelve a lo normal. Solo se avisa a Juan si varios remedios seguidos no alcanzaron. Memoria en state.vigia.
'use strict'
const HORA = 3600000, UMBRAL = 12, LLENO = 3, PRUEBA = 4, AVISAR = 4, MAX = { Respaldos: 2 }

/** l: [{ id, busco, trajo, lleno, critico, tope }]. lleno: choco con su tope. critico: hace algo mas que buscar, no puede descansar. tope: es una lista, no un buscador. */
function anotar(state, l, ahora) {
  const V = state.vigia || (state.vigia = {}), r = { cero: [], remedios: [], volvieron: [] }
  for (const x of l) {
    const m = V[x.id] || (V[x.id] = { cero: 0, nivel: 0, hasta: 0 })
    if (x.trajo > 0) { if (m.nivel) r.volvieron.push(x.id); V[x.id] = { cero: 0, nivel: 0, hasta: 0, ult: ahora }; continue }
    if (!x.busco) continue
    const lim = x.lleno ? LLENO : UMBRAL // un tope lleno es señal segura: no hace falta esperar tanto
    m.cero++; m.lleno = !!x.lleno; if (m.cero < lim) continue
    m.nivel++; m.desde = m.desde || ahora; m.cero = lim - PRUEBA // el remedio tiene unas rondas para mostrar que sirvio
    if (x.lleno) { m.remedio = 'lugar'; m.lugar = true } else if (m.nivel === 1 || x.critico) m.remedio = 'explorar'
    else { m.remedio = 'descanso'; m.hasta = ahora + Math.min(MAX[x.id] || 12, 2 ** (m.nivel - 2)) * HORA; m.cero = UMBRAL - 1 } // al volver le basta una ronda en cero para descansar mas
    r.remedios.push({ id: x.id, remedio: m.remedio, nivel: m.nivel, hastaMin: m.hasta > ahora ? Math.round((m.hasta - ahora) / 60000) : 0 })
  }
  for (const id in V) if (V[id].nivel) r.cero.push({ id, nivel: V[id].nivel, remedio: V[id].remedio, lleno: !!V[id].lleno, descansaMin: V[id].hasta > ahora ? Math.round((V[id].hasta - ahora) / 60000) : 0 })
  // Que un buscador se quede sin novedades es normal; que un tope siga tapado o que nadie traiga nada, no.
  const tapados = r.cero.filter(x => x.lleno && x.nivel >= AVISAR).map(x => x.id), b = l.filter(x => !x.tope), todos = b.length > 2 && b.every(x => (V[x.id] || {}).nivel >= 2)
  r.aviso = tapados.length ? 'Tope lleno que no se pudo destrabar: ' + tapados.join(', ') : todos ? 'Ningun buscador trae novedades hace muchas rondas' : ''
  return r
}
const descansa = (state, id, ahora) => (((state.vigia || {})[id] || {}).hasta || 0) > ahora
const explorar = state => Object.values(state.vigia || {}).some(m => m.nivel && m.remedio === 'explorar')
/** Pedido de hacer lugar: se entrega una sola vez. */
function pideLugar(state, id) { const m = (state.vigia || {})[id]; if (!m || !m.lugar) return 0; delete m.lugar; return m.nivel }
/** Texto para avisar en el PC, una vez al dia como mucho. */
function avisar(informe, marca, ahora) {
  const fs = require('fs'); let a = '', ult = 0; try { a = (JSON.parse(fs.readFileSync(informe, 'utf8')).vigia || {}).aviso || '' } catch { /* sin informe */ }
  try { ult = +fs.readFileSync(marca, 'utf8') || 0 } catch { /* primera vez */ }
  if (!a || ahora - ult < 24 * HORA) return ''; fs.writeFileSync(marca, String(ahora)); return a
}
module.exports = { avisar, UMBRAL, anotar, descansa, explorar, pideLugar }
// Uso (ronda.ps1): node vigia.cjs <carpeta>   escribe el aviso, si hay
if (require.main === module) console.log(avisar('generador-informe.json', require('path').join(process.argv[2], 'vigia-avisado.txt'), Date.now()))
