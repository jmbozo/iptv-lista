// Registro de limites por fuente: cada fuente (GitHub busqueda de codigo, GitHub API, GitLab, Codeberg, Gitea, Internet Archive, IMDb...) tiene su propio reloj.
// Al recibir un limite (429, o 403 con Retry-After / X-RateLimit-Remaining 0) la fuente espera hasta su hora de reinicio (o 10, 20, 40... min si no la informa);
// las demas siguen. Cada exito sube su ritmo y cada limite lo baja, asi cada fuente se acerca sola a lo que aguanta. Funciones puras; el estado va en state.limites.
'use strict'
const MIN = 60000

// Que fuente es una URL (cada una con su propio cupo).
function fuenteDe(url) {
  let u; try { u = new URL(url) } catch { return null }
  const h = u.hostname.toLowerCase(), p = u.pathname
  if (h === 'api.github.com') return /^\/search\/code/.test(p) ? 'github-codigo' : /^\/search\//.test(p) ? 'github-busqueda' : 'github'
  if (h === 'gitlab.com') return 'gitlab'
  if (h === 'codeberg.org') return 'codeberg'
  if (h === 'gitea.com') return 'gitea'
  if (/(^|\.)archive\.org$/.test(h)) return 'archive'
  if (/media-imdb\.com$/.test(h)) return 'imdb'
  return null
}

// Un error es de limite si es 429, o 403 con pistas de cupo agotado (los 403 normales son repos o archivos prohibidos, no un limite).
function esLimite(e) {
  if (!e) return false
  if (e.status === 429) return true
  return e.status === 403 && (e.restantes === 0 || e.retryAfter > 0)
}

const reg = (r, f) => r[f] || (r[f] = { hasta: 0, seguidos: 0, ok: 0, limites: 0, ritmo: 1, ultimo: 0 })

function libre(r, f, ahora) { return !r || !f || !r[f] || ahora >= r[f].hasta }

// info: { retryAfter (s), resetEpoch (s) }. Devuelve la hora hasta la que espera.
function limite(r, f, ahora, info) {
  const x = reg(r, f)
  x.seguidos++; x.limites++; x.ultimo = ahora
  let espera = 0
  if (info && info.retryAfter > 0) espera = info.retryAfter * 1000
  else if (info && info.resetEpoch > 0 && info.resetEpoch * 1000 > ahora) espera = info.resetEpoch * 1000 - ahora
  if (!espera) espera = Math.min(6 * 60, 10 * Math.pow(2, x.seguidos - 1)) * MIN
  espera = Math.min(espera + 5000, 6 * 60 * MIN)
  x.hasta = ahora + espera
  x.ritmo = Math.max(0.25, Math.round(x.ritmo * 0.6 * 100) / 100)
  return x.hasta
}

function exito(r, f, ahora) {
  const x = reg(r, f)
  x.seguidos = 0; x.ok++; x.ultimo = ahora
  if (x.ritmo < 2) x.ritmo = Math.min(2, Math.round(x.ritmo * 1.05 * 100) / 100)
}

// Factor de ritmo de una fuente (0.25 a 2): multiplica cuantas consultas hace.
function ritmo(r, f) { return (r && r[f] && r[f].ritmo) || 1 }

// Cuanto ampliar la busqueda de fuentes y servidores: 1 si todo va bien, hasta 2.5 cuando la cobertura de respaldos esta muy lejos de la meta.
function necesidad(cobertura, meta) {
  const falta = Math.max(0, (meta == null ? 0.8 : meta) - (Number.isFinite(cobertura) ? cobertura : 1))
  return Math.round((1 + Math.min(1.5, falta * 2.5)) * 100) / 100
}

// Cuantas consultas hacer de una fuente: base x necesidad x ritmo propio, al menos 1 y con tope.
function consultas(base, nec, r, f, tope) { return Math.max(1, Math.min(tope || 12, Math.round(base * nec * ritmo(r, f)))) }

function resumen(r, ahora) {
  return Object.keys(r || {}).sort().map(f => ({ fuente: f, estado: ahora < r[f].hasta ? 'espera' : 'libre', hastaMin: ahora < r[f].hasta ? Math.ceil((r[f].hasta - ahora) / MIN) : 0, ritmo: r[f].ritmo, ok: r[f].ok, limites: r[f].limites, seguidos: r[f].seguidos }))
}

// Olvida el registro de fuentes sin uso hace mas de 14 dias.
function limpiar(r, ahora) { for (const f of Object.keys(r || {})) if (r[f].ultimo && ahora - r[f].ultimo > 14 * 24 * 60 * MIN) delete r[f] }

module.exports = { fuenteDe, esLimite, libre, limite, exito, ritmo, necesidad, consultas, resumen, limpiar }
