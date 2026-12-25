// Estabilizador de canales en vivo: identidad del canal y respaldos. Funciones puras, sin red ni disco.
//  - claveCanal: "CL | TNT Sports", "TNT Sports (Opc. 2)" y "TNT Sports HD" son el mismo canal (se une la señal de todos).
//  - respaldos: elige las mejores copias alternativas (sanas primero, luego las con fallos recientes pero vivas hace poco), de servidores distintos.
//  - resumen: cuantos canales tienen respaldo, para el panel.
'use strict'
const HORA = 3600000
// Prefijo de pais solo para paises de habla hispana: "UK | Sky Sports" NO se une con "ES | Sky Sports".
const PREFIJO = /^\s*(?:cl|ar|mx|pe|co|uy|bo|ec|py|ve|es|latam|la|cr|pa|gt|hn|sv|ni|do|cu|pr)\s*(?:\||:|»|›|>|-|–|—|\/)\s+/i

function claveCanal(titulo, baseTitulo) {
  const limpio = String(titulo || '').replace(PREFIJO, '')
  return baseTitulo(limpio)
}

// grupo: [{url, ok, fails, ...}] copias del mismo canal (la principal ya excluida por el llamador).
// Salud: sana = 0 fallos y validada hace menos de 72 h. Flaca = viva en las ultimas 12 h con hasta 4 fallos seguidos (sirve de ultimo recurso).
function respaldos(principal, grupo, calidad, ahora, max = 10) {
  const host = u => { try { return new URL(u).hostname } catch { return '' } }
  const vistos = new Set([principal])
  const sanas = [], flacas = []
  for (const x of grupo) {
    if (!x || !x.url || vistos.has(x.url) || x.appFalla) continue // appFalla: las apps lo vieron fallar
    vistos.add(x.url)
    const edad = ahora - (x.ok || 0)
    if (!x.fails && edad <= 72 * HORA) sanas.push(x)
    else if (x.ok && (x.fails || 0) <= 4 && edad <= 12 * HORA) flacas.push(x)
  }
  const orden = l => l.sort((a, b) => calidad(b.url) - calidad(a.url))
  const usados = new Set([host(principal)])
  const distintos = [], repetidos = []
  for (const x of [...orden(sanas), ...orden(flacas)]) {
    const h = host(x.url)
    if (!h) continue
    ;(usados.has(h) ? repetidos : distintos).push(x.url)
    usados.add(h)
  }
  return distintos.concat(repetidos).slice(0, max)
}

// Motor de respaldos: que canales tienen pocas copias sanas. Devuelve Map clave -> urgencia (2 = una sola copia sana, 1 = ninguna).
// items: enlaces en vivo conocidos; claveFn(x) da la identidad del canal. Sana = 0 fallos y validada hace menos de 72 h.
function escasos(items, claveFn, ahora) {
  const sanas = new Map()
  for (const x of items) {
    const k = claveFn(x); if (!k) continue
    if (!sanas.has(k)) sanas.set(k, new Set())
    if (x.ok && !x.fails && ahora - x.ok <= 72 * HORA) sanas.get(k).add(x.url)
  }
  const out = new Map()
  for (const [k, s] of sanas) { if (s.size === 1) out.set(k, 2); else if (s.size === 0) out.set(k, 1) }
  return out
}

// Nombre buscable de un canal: sin pais, sin parentesis ni sufijos de calidad.
function nombreBusqueda(titulo) {
  const n = String(titulo || '').replace(PREFIJO, '').replace(/[([{].*?[)\]}]/g, ' ').replace(/\b(?:fhd|uhd|hd|sd|4k|hevc|opc\.?\s*\d+|opcion\s*\d+)\b/gi, ' ').replace(/["'`]/g, '').replace(/\s+/g, ' ').trim()
  return n.length >= 4 && n.length <= 40 ? n : ''
}

// Que canales buscar a mano: los de una sola copia sana (o ninguna), por prioridad y sin repetir antes de 48 h.
function consultasRespaldo(lista, escasez, claveFn, prioFn, hist, ahora, n) {
  const rep = new Map()
  for (const x of lista) {
    const k = claveFn(x), urg = escasez.get(k)
    if (!k || !urg) continue
    if (hist[k] && ahora - hist[k] < 48 * HORA) continue
    const p = prioFn(x), a = rep.get(k)
    if (!a || p > a.p) rep.set(k, { k, x, p, urg })
  }
  return [...rep.values()].sort((a, b) => b.p - a.p || b.urg - a.urg).map(c => ({ clave: c.k, nombre: nombreBusqueda(c.x.title), urg: c.urg })).filter(c => c.nombre).slice(0, n).map(c => ({ clave: c.clave, urg: c.urg, q: '"' + c.nombre + '" extension:m3u' }))
}

function resumen(canales) {
  // canales: [{alt:[...]}] solo canales en vivo
  const total = canales.length
  const sin = canales.filter(c => !(c.alt || []).length).length
  const uno = canales.filter(c => (c.alt || []).length === 1).length
  const medio = total ? +(canales.reduce((a, c) => a + (c.alt || []).length, 0) / total).toFixed(2) : 0
  return { total, sinRespaldo: sin, unRespaldo: uno, conRespaldo: total - sin, respaldoMedio: medio }
}

// Cuanto buscar segunda fuente: mas cuanto mas lejos esta la cobertura (canales con 2 o mas copias sanas) de la meta.
// Devuelve cuantas consultas hacer y cada cuantos minutos. El buscador de codigo de GitHub admite ~10 consultas por minuto: tope 9 con pausa entre ellas.
function intensidadRespaldos(cobertura, meta, base) {
  const falta = Math.max(0, meta - (Number.isFinite(cobertura) ? cobertura : 0))
  const n = Math.min(9, Math.max(1, Math.round(base * (1 + falta * 10))))
  const cadaMin = falta > 0.4 ? 5 : falta > 0.2 ? 10 : falta > 0 ? 18 : 30
  return { n, cadaMin, falta: Math.round(falta * 100) / 100 }
}

// Cuantos lugares de la validacion de canales se reservan para candidatos de canales con una sola copia sana: hasta el 40 % mientras la cobertura este lejos de la meta.
function cuotaRespaldo(cobertura, meta, cupo) {
  const falta = Math.max(0, meta - (Number.isFinite(cobertura) ? cobertura : 1))
  return Math.round(cupo * Math.min(0.4, falta * 0.8))
}

module.exports = { cuotaRespaldo, intensidadRespaldos, claveCanal, respaldos, resumen, escasos, nombreBusqueda, consultasRespaldo, PREFIJO }
