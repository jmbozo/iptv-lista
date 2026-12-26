// Versiones livianas y servidores gemelos: Internet Archive guarda cada archivo en dos servidores y suele tener, junto al original de varios GB, una copia de unos 600 MB (480p).
//  deUrl     (en el receptor, al instante) para una pelicula o capitulo que se pega: la copia liviana y los servidores directos.
//  ronda     (en cada ronda) busca la copia liviana de las peliculas, lo nuevo primero, y la recuerda en state.livianas.
//  aplicar   la deja como otra fuente: la app parte con la original y cambia sola si se pega.
// Una consulta a la ficha publica (archive.org/metadata) por titulo; si el sitio pide calma, se deja para la ronda siguiente.
'use strict'
const Medidor = require('./medidor.cjs')
const DIA = 86400000, FICHA = 'https://archive.org/metadata/', BAJAR = 'https://archive.org/download/'
const partes = u => { const m = /^https?:\/\/(?:www\.)?archive\.org\/download\/([^/?#]+)\/([^?#]+)/i.exec(String(u)); if (!m) return null; try { return { id: decodeURIComponent(m[1]), f: decodeURIComponent(m[2]) } } catch { return null } }
const ruta = f => f.split('/').map(encodeURIComponent).join('/')
const direccion = (id, f) => BAJAR + encodeURIComponent(id) + '/' + ruta(f)

/** De la ficha: la mejor copia mas chica del mismo video (igual duracion) y las direcciones directas en cada servidor. */
function deFicha(m, p) {
  const l = (m && Array.isArray(m.files) && m.files) || [], F = l.find(x => x.name === p.f), r = { l: '', s: [] }; if (!F) return r
  const seg = +F.length || 0, peso = +F.size || 0
  const c = l.filter(x => x.original === p.f && /\.(?:mp4|m4v)$/i.test(x.name) && +x.size > 2e7 && +x.size < peso * 0.7 && seg > 0 && Math.abs(+x.length - seg) <= seg * 0.02).sort((a, b) => b.size - a.size)[0]
  if (c) r.l = c.name
  if (/^\/[\w./-]+$/.test(m.dir || '')) for (const h of [m.d1, m.d2]) if (/^[\w-]+\.us\.archive\.org$/.test(h || '')) r.s.push('https://' + h + m.dir + '/' + ruta(p.f))
  return r
}
/** La copia liviana lleva una sola pista de audio, la primera: si el original parte en otro idioma, no sirve. */
const audioSirve = p => { const a = (p && p.audio) || []; return a.length < 2 || Medidor.idioma({ audio: [a[0]], subs: [] }, '') !== 0 && !/^en/i.test(a[0].l || '') }
const ficha = (id, o) => o.json(FICHA + encodeURIComponent(id))

/** Nombre que Internet Archive le pone casi siempre a la copia liviana: se puede pedir sin esperar la ficha. */
const nombreTipico = f => /\.mp4$/i.test(f) ? f.replace(/\.mp4$/i, '.ia.mp4') : f.replace(/\.\w{2,4}$/, '.mp4')
/** Otras formas de ver el mismo archivo, sin mirar el catalogo. */
async function deUrl(u, o) {
  const p = partes(u); if (!p) return { liviana: '', gemelos: [] }
  const pistas = Medidor.pistas(u, o).catch(() => null), t = nombreTipico(p.f)
  const porNombre = o.rango(direccion(p.id, t), 0, 65536, 9000).then(async q => { if (!q || q.b.toString('latin1', 4, 8) !== 'ftyp' || !(q.total > 2e7)) throw new Error('no esta'); return { r: { l: t, s: [] }, pistas: await pistas } })
  const porFicha = ficha(p.id, o).then(async m => { const r = deFicha(m, p); if (!r.l && !r.s.length) throw new Error('nada'); return { r, pistas: await pistas } })
  const { r, pistas: pi } = await Promise.any([porNombre, porFicha])
  return { liviana: r.l && audioSirve(pi) ? direccion(p.id, r.l) : '', gemelos: r.s }
}
/** l: [{ u, y }] peliculas publicadas; mem: state.livianas { url: { t, l } } */
async function ronda(l, mem, o) {
  const todas = l.filter(x => partes(x.u)), cola = todas.filter(x => !mem[x.u] || o.ahora - mem[x.u].t > (mem[x.u].l ? 60 : 20) * DIA).sort((a, b) => (b.y || 0) - (a.y || 0)), fin = Date.now() + (o.ms || 45000), fichas = new Map()
  let i = 0, vistas = 0, fallas = 0, calma = false
  await Promise.all(Array.from({ length: o.hilos || 3 }, async () => {
    while (i < Math.min(cola.length, o.max || 80) && Date.now() < fin && !calma) {
      const x = cola[i++], p = partes(x.u)
      try {
        if (!fichas.has(p.id)) fichas.set(p.id, ficha(p.id, o))
        const r = deFicha(await fichas.get(p.id), p)
        if (r.l && !audioSirve(await Medidor.pistas(x.u, o))) r.l = ''
        mem[x.u] = r.l ? { t: o.ahora, l: r.l } : { t: o.ahora }; vistas++
      } catch (e) { fallas++; if (/\b(?:429|503)\b/.test(e && e.message)) calma = true }
    }
  }))
  for (const u of Object.keys(mem)) if (o.ahora - mem[u].t > 120 * DIA) delete mem[u]
  return { vistas, fallas, calma, pendientes: Math.max(0, cola.length - vistas), conLiviana: todas.filter(x => mem[x.u] && mem[x.u].l).length }
}
function aplicar(datos, mem) {
  let n = 0
  for (const x of datos) { const m = mem && mem[x.u], p = m && m.l && partes(x.u); if (!p) continue; const u = direccion(p.id, m.l); if (u === x.u || (x.a || []).includes(u)) continue; x.a = [u].concat(x.a || []); n++ }
  return n
}
module.exports = { partes, deFicha, audioSirve, deUrl, ronda, aplicar }
