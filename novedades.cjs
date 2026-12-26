// Novedades de series: que se estreno, que serie sumo capitulos y cual acaba de entrar. Sale en catalogo-corto.json (campo nov) y las apps solo lo muestran.
// Memoria en state.novedades: los capitulos ya conocidos de cada serie. Cambiar el enlace de un capitulo no lo vuelve nuevo.
'use strict'
const HORA = 3600000, DIA = 24 * HORA
const ENTRADA = DIA      // una serie entra por partes: lo que llega en su primer dia es la serie, no capitulos nuevos
const CAPS = 7 * DIA, NUEVA = 5 * DIA, ESTRENO = 30 * DIA, OLVIDO = 60 * DIA
const clave = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const cartel = l => /media-amazon\.com|(?:tmdb|themoviedb)\.org\/t\/p\//.test(l || '')
const cod = o => (o.st || 1) * 10000 + (o.se || 0)

// Capitulos en tramos: "10001-10026,20001"
function empacar(l) {
  const r = []; let a = null, b = null
  for (const n of [...l].sort((x, y) => x - y)) { if (b !== null && n === b + 1) { b = n; continue } if (a !== null) r.push(a === b ? a : a + '-' + b); a = b = n }
  if (a !== null) r.push(a === b ? a : a + '-' + b)
  return r.join(',')
}
function abrir(s) { const r = new Set(); for (const p of String(s || '').split(',')) { if (!p) continue; const [a, b] = p.split('-').map(Number); for (let n = a; n <= (b || a); n++) r.add(n) } return r }

/** items: catalogo corto (sn, st, se, sy, l, ca, cq). desde(o): cuando se vio por primera vez, solo para la primera pasada. Devuelve [{ s, e: 'e'|'c'|'n', n }] en orden. */
function calcular(mem, items, ahora, desde, max = 60) {
  const primera = !mem.s; mem.s = mem.s || {}
  const g = new Map()
  for (const o of items) if (o.tp === 's' && o.sn) { const k = clave(o.sn); if (!k) continue; let x = g.get(k); if (!x) g.set(k, x = { s: o.sn, c: new Map(), sy: 0, ca: 0, cq: 0, ok: false }); const n = cod(o), t = primera && desde ? desde(o) || ahora : ahora; if (!x.c.has(n) || x.c.get(n) > t) x.c.set(n, t); x.sy = Math.max(x.sy, o.sy || 0); x.ca = Math.max(x.ca, o.ca || 0); if (o.cq) x.cq = 1; if (cartel(o.l)) x.ok = true }
  for (const [k, x] of g) {
    let m = mem.s[k]
    if (!m) {
      const d = Math.min(...x.c.values()), tarde = [...x.c.values()].filter(t => t - d > ENTRADA)
      m = mem.s[k] = { d, c: empacar(x.c.keys()), h: tarde.length ? [[Math.max(...tarde), tarde.length]] : [] }
    } else {
      const ya = abrir(m.c), nuevos = [...x.c.keys()].filter(n => !ya.has(n))
      if (nuevos.length) { for (const n of nuevos) ya.add(n); m.c = empacar(ya); if (ahora - m.d > ENTRADA) m.h.push([ahora, nuevos.length]) }
    }
    m.v = ahora; m.h = m.h.filter(([t]) => ahora - t < CAPS)
  }
  for (const k in mem.s) if (ahora - mem.s[k].v > OLVIDO) delete mem.s[k]
  const anio = new Date(ahora).getFullYear(), r = [], orden = { e: 0, c: 1, n: 2 }
  for (const [k, x] of g) {
    const m = mem.s[k], n = m.h.reduce((a, [, c]) => a + c, 0), ult = Math.max(m.d, ...m.h.map(([t]) => t))
    if (!x.ok) continue // sin cartel seguro no se presume
    const e = x.sy >= anio - 1 && x.sy <= anio + 1 && ahora - ult < ESTRENO ? 'e' : n ? 'c' : ahora - m.d < NUEVA ? 'n' : ''
    if (e) r.push({ s: x.s, e, n, ult: Math.floor(ult / DIA), peso: x.cq * 1000 + x.ca })
  }
  r.sort((a, b) => orden[a.e] - orden[b.e] || b.ult - a.ult || b.peso - a.peso)
  return r.slice(0, max).map(({ s, e, n }) => n ? { s, e, n } : { s, e })
}
module.exports = { calcular, empacar, abrir, clave }
