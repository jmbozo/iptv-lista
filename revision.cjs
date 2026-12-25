// Reversion automatica del catalogo: guarda la ultima revision que las apps comprobaron buena (estable) y,
// si tras una revision nueva el exito de reproduccion cae dos rondas seguidas, nucleo.json manda a las apps a la estable.
// La decision es pura (decidir); aplicar hace la lectura y escritura de archivos.
'use strict'
const HORA = 3600000
const UMBRAL = 90, MIN_EVENTOS = 30, CAIDA = 5, REFRESCO_H = 6

// est: { estable: {rev, exito, fecha}|null, malas, revirtiendo }. Devuelve { est, accion, motivo }.
function decidir(est, rev, exito, eventos, ahora) {
  const e = Object.assign({ estable: null, malas: 0, revirtiendo: false }, est)
  const datos = eventos >= MIN_EVENTOS && Number.isFinite(exito)
  if (!e.estable) { e.estable = { rev, exito: datos ? exito : null, fecha: ahora }; return { est: e, accion: 'promover', motivo: 'primera revision estable' } }
  const bueno = datos && exito >= UMBRAL && exito >= (e.estable.exito == null ? 0 : e.estable.exito - CAIDA)
  if (e.revirtiendo) {
    if (datos && exito >= UMBRAL) { e.revirtiendo = false; e.malas = 0; return { est: e, accion: 'liberar', motivo: 'las apps vuelven a reproducir bien con la estable; se prueba la revision nueva' } }
    return { est: e, accion: 'revertir', motivo: 'se mantiene la revision estable hasta que el exito se recupere' }
  }
  if (rev === e.estable.rev) { if (datos) e.estable.exito = exito; return { est: e, accion: 'mantener', motivo: 'es la revision estable' } }
  if (!datos) return { est: e, accion: 'mantener', motivo: 'sin datos de las apps para juzgar la revision nueva' }
  if (bueno) {
    e.malas = 0
    if (ahora - e.estable.fecha >= REFRESCO_H * HORA) { e.estable = { rev, exito, fecha: ahora }; return { est: e, accion: 'promover', motivo: 'revision nueva comprobada' } }
    return { est: e, accion: 'mantener', motivo: 'revision nueva buena, la estable se renueva cada ' + REFRESCO_H + ' h' }
  }
  e.malas++
  if (e.malas >= 2) { e.revirtiendo = true; return { est: e, accion: 'revertir', motivo: 'el exito cayo a ' + exito + ' % dos rondas seguidas' } }
  return { est: e, accion: 'vigilar', motivo: 'el exito cayo a ' + exito + ' %, se vigila una ronda mas' }
}

// n: objeto de nucleo.json (se modifica). k: { corto, respaldos }. dir: carpeta del repositorio.
function aplicar(n, k, dir, informe, ahora = Date.now()) {
  const fs = require('fs'), ruta = dir + '/revision-estado.json'
  let est = null; try { est = JSON.parse(fs.readFileSync(ruta, 'utf8')) } catch {}
  const ap = (informe && informe.apps) || {}
  const r = decidir(est, n.catalogo.rev, ap.exitoPct, ap.eventos || 0, ahora)
  const e = r.est
  if (r.accion === 'promover') {
    fs.writeFileSync(dir + '/catalogo-corto-estable.json', JSON.stringify(k.corto))
    fs.writeFileSync(dir + '/catalogo-respaldos-estable.json', JSON.stringify(k.respaldos))
    e.estable.items = k.corto.n; e.estable.conRespaldo = Object.keys(k.respaldos).length
  }
  const revertido = e.revirtiendo && e.estable && fs.existsSync(dir + '/catalogo-corto-estable.json')
  n.revision = { estado: revertido ? 'revertida' : r.accion === 'vigilar' ? 'vigilando' : 'normal', estable: e.estable.rev, actual: n.catalogo.rev, malas: e.malas, motivo: r.motivo }
  if (revertido) {
    n.catalogo = Object.assign({}, n.catalogo, { rev: e.estable.rev, items: e.estable.items || n.catalogo.items, conRespaldo: e.estable.conRespaldo || n.catalogo.conRespaldo, revisionNueva: n.catalogo.rev, archivos: Object.assign({}, n.catalogo.archivos, { corto: 'catalogo-corto-estable.json', respaldos: 'catalogo-respaldos-estable.json' }) })
  }
  fs.writeFileSync(ruta, JSON.stringify(e))
  return n.revision
}
module.exports = { decidir, aplicar, UMBRAL, MIN_EVENTOS }
