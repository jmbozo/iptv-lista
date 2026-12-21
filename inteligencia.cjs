// Inteligencia del sistema para investigar fuentes y autocorregirse. Funciones puras, sin red ni disco.
// Idea: el sistema aprende del espacio de servidores (hosts) donde vive cada enlace.
//  - salud por servidor: que tan bien responde cada host (mide, no supone);
//  - cuarentena: no gasta la ronda en servidores muertos (solo los sondea);
//  - vecindario: desde los servidores que funcionan busca otras listas que usan el mismo servidor;
//  - autocorreccion: prueba variantes del enlace cuando uno que servia deja de servir.
'use strict'
const HORA = 3600000

const hostDe = u => { try { return new URL(u).host.toLowerCase() } catch { return '' } }

// Servidores gigantes que no dicen nada del canal (todo el mundo los usa).
const HOSTS_GENERICOS = /^(raw\.githubusercontent\.com|github\.com|gitlab\.com|codeberg\.org|archive\.org|ia\d+\.us\.archive\.org|.*\.googleusercontent\.com|.*\.cloudfront\.net|.*\.akamaized\.net|.*\.amazonaws\.com|youtube\.com|www\.youtube\.com)$/i

// Rutas tipo Xtream: /live/USUARIO/CLAVE/ID.ts. Son cuentas de un servicio de pago, filtradas por alguien: no se buscan vecinos.
const RE_CUENTA = /\/(?:live|movie|series|streaming)\/[^/?#]+\/[^/?#]+\/[^/?#]+\.(?:ts|m3u8|mp4|mkv)(?:[?#]|$)/i

// { host: { n, vivos, caidos, tasa, cuenta } } con los enlaces ya revisados al menos una vez.
function saludServidores(items, now) {
  const s = {}
  for (const x of Object.values(items)) {
    if (!x || !x.checked) continue
    const h = hostDe(x.url); if (!h) continue
    const r = s[h] || (s[h] = { n: 0, vivos: 0, caidos: 0, tasa: 0, cuenta: false })
    r.n++
    if (RE_CUENTA.test(x.url)) r.cuenta = true
    if (x.ok && !(x.fails || 0) && now - x.ok <= 48 * HORA) r.vivos++
    else if ((x.fails || 0) >= 2) r.caidos++
  }
  for (const r of Object.values(s)) r.tasa = r.vivos + r.caidos ? r.vivos / (r.vivos + r.caidos) : 0
  return s
}

// Servidores donde no funciona nada de varios enlaces probados.
function servidoresMuertos(salud, minimo = 12) {
  const m = new Set()
  for (const [h, r] of Object.entries(salud)) if (r.vivos + r.caidos >= minimo && r.vivos === 0) m.add(h)
  return m
}

// Deja pasar a la validacion solo unos pocos enlaces por servidor muerto (sondeo) y libera el cupo para el resto.
function crearCuarentena(muertos, maxPorHost = 3) {
  const cuenta = {}
  return {
    permite(x) {
      const h = hostDe(x.url)
      if (!muertos.has(h)) return true
      cuenta[h] = (cuenta[h] || 0) + 1
      return cuenta[h] <= maxPorHost
    },
    omitidos() { return Object.values(cuenta).reduce((a, n) => a + Math.max(0, n - maxPorHost), 0) }
  }
}

// Ajuste de calidad de un enlace segun la salud de su servidor: -2 (casi todo cae) a +1 (casi todo funciona).
function ajusteServidor(salud, host) {
  const r = salud && salud[host]
  if (!r || r.vivos + r.caidos < 8) return 0
  if (r.tasa < 0.2) return -2
  if (r.tasa < 0.5) return -1
  if (r.tasa >= 0.8) return 1
  return 0
}

// Servidores que mejor funcionan (para buscar otras listas que los usen).
function mejoresServidores(salud, n = 3, minVivos = 4) {
  return Object.entries(salud)
    .filter(([h, r]) => r.vivos >= minVivos && r.tasa >= 0.6 && !r.cuenta && !HOSTS_GENERICOS.test(h))
    .sort((a, b) => b[1].vivos - a[1].vivos)
    .slice(0, n).map(e => e[0])
}

// Consultas de GitHub (busqueda de codigo) para los servidores buenos no consultados en las ultimas 24 h.
function consultasVecindario(salud, estado, now, max = 2) {
  const out = []
  for (const h of mejoresServidores(salud, 12)) {
    if (out.length >= max) break
    if (estado[h] && now - estado[h] < 24 * HORA) continue
    out.push({ host: h, q: '"' + h + '" extension:m3u8' })
  }
  return out
}

// Variantes plausibles de un enlace que dejo de funcionar (a lo mas 3).
function variantesEnlace(url) {
  const set = new Set()
  let u = String(url || '').trim().replace(/&amp;/g, '&').replace(/^["']+|["']+$/g, '')
  if (u.includes('|')) set.add(u.split('|')[0]) // sufijos de Kodi: url|User-Agent=...
  let p
  try { p = new URL(u.split('|')[0]) } catch { return [] }
  const base = p.href
  if (p.protocol === 'http:' && !/^\d+\.\d+\.\d+\.\d+$/.test(p.hostname)) { // un dominio con certificado suele aceptar https
    const h = new URL(base); h.protocol = 'https:'; if (h.port === '80') h.port = ''; set.add(h.href)
  }
  if (/\/index\.m3u8(\?|$)/i.test(base)) set.add(base.replace(/\/index\.m3u8/i, '/playlist.m3u8'))
  else if (/\/playlist\.m3u8(\?|$)/i.test(base)) set.add(base.replace(/\/playlist\.m3u8/i, '/index.m3u8'))
  if (/\.m3u8\?.*$/i.test(base) && !/token|sig|key|auth|expires/i.test(base)) set.add(base.replace(/\?.*$/, ''))
  set.delete(String(url))
  return [...set].filter(v => /^https?:\/\//i.test(v)).slice(0, 3)
}

// Enlaces que merecen un intento de reparacion: funcionaron alguna vez (o son http con dominio) y ahora fallan.
function candidatosReparar(items, estado, now, max = 30) {
  const out = []
  for (const x of Object.values(items)) {
    if (out.length >= max) break
    const f = x.fails || 0
    if (f < 2 || f >= 8 || x.reparado) continue
    if (estado[x.url] && now - estado[x.url] < 24 * HORA) continue
    if (!(x.ok > 0 || /^http:\/\//i.test(x.url))) continue
    if (!variantesEnlace(x.url).length) continue
    out.push(x)
  }
  return out
}

module.exports = { hostDe, saludServidores, servidoresMuertos, crearCuarentena, ajusteServidor, mejoresServidores, consultasVecindario, variantesEnlace, candidatosReparar }
