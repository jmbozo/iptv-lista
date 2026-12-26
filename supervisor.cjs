// Supervisor de motores: que ninguno pueda tumbar a los demas y que cada uno vuelva solo.
//  vigilar  corre un motor con tiempo maximo, reintento y pausa progresiva si falla seguido; si no responde, se usa un valor de respaldo.
//  cortes   distingue "se cayo el enlace" de "se cayo el servidor o internet": en un corte los fallos no cuentan contra los enlaces.
//  escudo   si un tipo (canales, peliculas, series) se desploma de una ronda a otra, conserva lo anterior mientras se recupera.
'use strict'
const HORA = 3600000
const MAX_CORTE_H = 72, MAX_ESCUDO_H = 48
const dormir = ms => new Promise(r => setTimeout(r, ms))
const texto = e => String(e && e.message || e || 'error').slice(0, 120)

async function vigilar(state, id, fn, o) {
  o = Object.assign({ ms: 120000, respaldo: null, reintentos: 1, espera: 1500, ahora: Date.now() }, o)
  const reg = state.motores || (state.motores = {}), m = reg[id] || (reg[id] = { fallos: 0, ok: 0, hasta: 0 }), ini = Date.now()
  const dar = () => typeof o.respaldo === 'function' ? o.respaldo() : o.respaldo
  if (o.ahora < m.hasta) { m.estado = 'pausa'; return dar() }
  let err
  for (let k = 0; k <= o.reintentos; k++) {
    let reloj; const queda = o.ms - (Date.now() - ini)
    if (k && queda < o.ms * 0.3) break
    try {
      const r = await Promise.race([Promise.resolve().then(fn), new Promise((_, no) => { reloj = setTimeout(() => no(Object.assign(new Error('tiempo maximo ' + Math.round(o.ms / 1000) + ' s'), { colgado: true })), queda) })])
      m.estado = k || m.fallos ? 'recuperado' : 'ok'; if (m.fallos || k) m.recuperado = o.ahora
      m.ok = o.ahora; m.fallos = 0; m.hasta = 0; m.seg = Math.round((Date.now() - ini) / 1000); delete m.error
      return r
    } catch (e) { err = e; if (e && e.colgado) break; if (k < o.reintentos) await dormir(o.espera) } finally { clearTimeout(reloj) }
  }
  m.fallos++; m.error = texto(err); m.estado = 'falla'; m.seg = Math.round((Date.now() - ini) / 1000)
  // Desde el tercer fallo seguido descansa: 15 min, 30, 60... hasta 4 h. Despues se vuelve a probar solo.
  if (m.fallos >= 3) m.hasta = o.ahora + Math.min(4 * HORA, 15 * 60000 * 2 ** (m.fallos - 3))
  if (o.errores) o.errores.push(id + ': ' + m.error)
  return dar()
}

const RED = new Set(['tiempo_agotado', 'sin_respuesta', 'limite'])
const servidor = u => { try { return new URL(u).hostname.split('.').slice(-2).join('.') } catch { return '' } }
/** lista: [{ it, antes: copia de los contadores, motivo ('' si abrio) }]. Devuelve lo perdonado y deja los contadores como estaban. */
function cortes(state, lista, ahora) {
  const est = state.cortes || (state.cortes = {}), sanos = lista.filter(x => x.antes.ok && (x.antes.fails || 0) < 3), red = x => RED.has(x.motivo)
  const general = sanos.length >= 40 && sanos.filter(red).length >= sanos.length * 0.7
  const porS = new Map(); for (const x of sanos) { const s = servidor(x.it.url); if (!porS.has(s)) porS.set(s, []); porS.get(s).push(x) }
  const caidos = new Set()
  for (const [s, l] of porS) if (s && l.length >= 8 && l.filter(red).length >= l.length * 0.85) caidos.add(s); else delete est[s]
  if (general) est['*'] = est['*'] || ahora; else delete est['*']
  for (const s of caidos) est[s] = est[s] || ahora
  let perdonados = 0
  for (const x of lista) {
    const s = servidor(x.it.url), desde = general ? est['*'] : caidos.has(s) ? est[s] : 0
    if (!desde || !red(x) || ahora - desde > MAX_CORTE_H * HORA) continue
    for (const k of ['ok', 'fails', 'tot', 'bad', 'okN', 'motivo', 'checked']) if (x.antes[k] === undefined) delete x.it[k]; else x.it[k] = x.antes[k]
    perdonados++
  }
  for (const s in est) if (ahora - est[s] > 14 * 24 * HORA) delete est[s]
  return { general, servidores: [...caidos], perdonados }
}

/** datos: catalogo nuevo (se completa). previos: el publicado antes. sirve(x): se puede seguir mostrando. */
function escudo(state, datos, previos, tipo, sirve, ahora) {
  const est = state.escudo || (state.escudo = {}), contar = l => l.reduce((c, x) => { const t = tipo(x); c[t] = (c[t] || 0) + 1; return c }, {})
  const a = contar(previos), n = contar(datos), r = {}
  for (const t of Object.keys(a)) {
    const habia = est[t] ? est[t].habia : a[t]
    if (habia < 50 || (n[t] || 0) >= habia * 0.6) { delete est[t]; continue }
    const e = est[t] || (est[t] = { desde: ahora, habia }); if (ahora - e.desde > MAX_ESCUDO_H * HORA) { delete est[t]; continue }
    const ya = new Set(datos.map(x => x.u)); let k = 0
    for (const x of previos) if (tipo(x) === t && !ya.has(x.u) && sirve(x)) { datos.push(x); k++ }
    r[t] = { antes: habia, ahora: n[t] || 0, conservados: k }
  }
  return r
}

function resumen(state, ahora) {
  const l = Object.entries(state.motores || {}).map(([id, m]) => ({ id, estado: ahora < m.hasta ? 'pausa' : m.estado, fallos: m.fallos, seg: m.seg, error: m.error, recuperado: m.recuperado }))
  return { total: l.length, bien: l.filter(m => !m.fallos).length, recuperados: l.filter(m => m.estado === 'recuperado').map(m => m.id), conFalla: l.filter(m => m.fallos).map(m => ({ id: m.id, estado: m.estado, fallos: m.fallos, error: m.error })) }
}
module.exports = { vigilar, cortes, escudo, resumen }
