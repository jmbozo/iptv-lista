'use strict'
// Verificador autonomo: prueba cada canal por el relay local; si falla, busca solucion solo
// (espejos alternos y Worker de Cloudflare). Registra en que formato funciona (hls/ts/mp4)
// y, si nada funciona, guarda el motivo del fallo. Publica proxy-ok.json en GitHub.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const DIR = __dirname
const PORT = process.env.PORT || 8787
const RELAY = `http://127.0.0.1:${PORT}/?url=`
const WORKER = process.env.WORKER_PROXY || 'https://iptv-proxy.jmbacevedo.workers.dev/?url='
const CAT = 'https://jmbozo.github.io/iptv-lista/catalogo.json'
const EST = path.join(DIR, 'proxy-estado.json')
const GH = 'C:\\Program Files\\GitHub CLI\\gh.exe'
const H = { Origin: 'https://jmbozo.github.io' }

const cargar = () => { try { return JSON.parse(fs.readFileSync(EST, 'utf8')) } catch { return {} } }
const guardar = o => { fs.writeFileSync(EST + '.tmp', JSON.stringify(o)); fs.renameSync(EST + '.tmp', EST) }
const unproxy = u => { const m = String(u || '').match(/[?&]url=([^&]+)/); return m ? decodeURIComponent(m[1]) : (String(u || '').startsWith('http') ? u : '') }

async function probe(base, url, range, timeout) {
  const headers = range ? { ...H, Range: range } : H
  return fetch(base + encodeURIComponent(url), { headers, signal: AbortSignal.timeout(timeout) })
}

async function check(x, base, timeout = 9000) {
  const proto = x.f || 'directo'
  try {
    if (x.f === 'hls' || /\.m3u8(\?|$)/i.test(x.u)) {
      let r = await probe(base, x.u, '', timeout)
      if (!r.ok) { const st = r.status; await r.body?.cancel().catch(() => {}); return { ok: false, proto: 'hls', motivo: 'http-' + st } }
      const t = await r.text()
      if (/EXT-X-KEY:[^\r\n]*(METHOD=SAMPLE-AES|streamingkeydelivery|edef8ba9|playready)/i.test(t)) return { ok: false, proto: 'hls', motivo: 'drm' }
      if (/#EXT-X-STREAM-INF/i.test(t)) {
        const v = t.split(/\r?\n/).find(l => l.trim() && !l.startsWith('#'))
        if (!v) return { ok: false, proto: 'hls', motivo: 'sin-variante' }
        r = await probe(base, unproxy(v), '', timeout)
        if (!r.ok) { const st = r.status; await r.body?.cancel().catch(() => {}); return { ok: false, proto: 'hls', motivo: 'variante-' + st } }
        const vt = await r.text()
        const segs = vt.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'))
        if (!segs.length) return { ok: false, proto: 'hls', motivo: 'sin-segmento' }
        const seg = unproxy(segs[segs.length > 1 ? segs.length - 2 : 0]) || segs[0]
        r = await probe(base, seg, 'bytes=0-1023', timeout)
        const ok = r.status === 200 || r.status === 206
        await r.body?.cancel().catch(() => {})
        return ok ? { ok: true, proto: 'hls', motivo: '' } : { ok: false, proto: 'hls', motivo: 'segmento-' + r.status }
      }
      const segs = t.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'))
      if (!segs.length) return { ok: false, proto: 'hls', motivo: 'sin-segmento' }
      const seg = unproxy(segs[segs.length - 1]) || segs[segs.length - 1]
      r = await probe(base, seg, 'bytes=0-1023', timeout)
      const ok = r.status === 200 || r.status === 206
      await r.body?.cancel().catch(() => {})
      return ok ? { ok: true, proto: 'hls', motivo: '' } : { ok: false, proto: 'hls', motivo: 'segmento-' + r.status }
    }
    const r = await probe(base, x.u, 'bytes=0-511', timeout)
    const ok = r.status === 200 || r.status === 206
    const ct = (r.headers.get('content-type') || '').split(';')[0]
    const st = r.status
    await r.body?.cancel().catch(() => {})
    if (ok) return { ok: true, proto: x.f === 'ts' ? 'ts' : (ct.includes('mp4') ? 'mp4' : (x.f || 'directo')), motivo: '' }
    return { ok: false, proto, motivo: 'http-' + st }
  } catch (e) {
    const motivo = e && (e.name === 'TimeoutError' || /timeout/i.test(e.message || '')) ? 'timeout' : 'red'
    return { ok: false, proto, motivo }
  }
}

const hostCola = new Map()
function conHost(url, fn) {
  let h = 'x'
  try { h = new URL(url).host } catch {}
  const prev = hostCola.get(h) || Promise.resolve()
  const p = prev.then(fn, fn)
  hostCola.set(h, p.catch(() => {}))
  return p
}

// Busca solucion: principal -> espejos -> Worker (principal y espejos). Devuelve res, via, u2.
async function resolver(x) {
  const principal = await conHost(x.u, () => check(x, RELAY, 9000))
  if (principal.ok) return { ...principal, via: 'relay', u2: '' }
  const alt = (x.a || []).slice(0, 8)
  for (const u of alt) {
    const r = await conHost(u, () => check({ ...x, u, f: /\.m3u8(\?|$)/i.test(u) ? 'hls' : x.f }, RELAY, 6000))
    if (r.ok) return { ok: true, proto: r.proto, motivo: '', via: 'espejo', u2: u, motivoPrincipal: principal.motivo }
  }
  const w = await conHost(x.u, () => check(x, WORKER, 8000))
  if (w.ok) return { ok: true, proto: w.proto, motivo: '', via: 'worker', u2: '', motivoPrincipal: principal.motivo }
  for (const u of alt) {
    const r = await check({ ...x, u, f: /\.m3u8(\?|$)/i.test(u) ? 'hls' : x.f }, WORKER, 6000)
    if (r.ok) return { ok: true, proto: r.proto, motivo: '', via: 'worker-espejo', u2: u, motivoPrincipal: principal.motivo }
  }
  return { ok: false, proto: principal.proto, motivo: principal.motivo, via: '', u2: '', intentos: 2 + alt.length * 2 }
}

function token() {
  try { return execFileSync(GH, ['auth', 'token'], { encoding: 'utf8', timeout: 8000 }).trim() } catch { return '' }
}

let ultimaPub = 0
let reportesProcesados = 0
let ramaDatosOk = false
async function asegurarRamaDatos(tok) {
  if (ramaDatosOk) return true
  const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  try {
    const r = await fetch('https://api.github.com/repos/jmbozo/iptv-lista/git/ref/heads/datos', { headers, signal: AbortSignal.timeout(10000) })
    if (r.ok) { ramaDatosOk = true; return true }
    const m = await fetch('https://api.github.com/repos/jmbozo/iptv-lista/git/ref/heads/main', { headers, signal: AbortSignal.timeout(10000) })
    if (!m.ok) return false
    const sha = (await m.json()).object.sha
    const c = await fetch('https://api.github.com/repos/jmbozo/iptv-lista/git/refs', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ ref: 'refs/heads/datos', sha })
    })
    ramaDatosOk = c.ok || c.status === 422
    return ramaDatosOk
  } catch { return false }
}
async function publicar(estado, catalogo) {
  if (Date.now() - ultimaPub < 120000) return
  ultimaPub = Date.now()
  const tok = token()
  if (!tok) return
  const canales = [], ok = [], fail = []
  for (const x of catalogo) {
    const e = estado[x.u]
    if (!e) continue
    if (e.ok) ok.push(x.u)
    else if ((e.fallos || 0) >= 2) fail.push(x.u)
    if (e.ok || (e.fallos || 0) >= 1) canales.push({ u: x.u, ok: !!e.ok, p: e.proto || x.f || '', m: e.motivo || '', t: e.t, u2: e.u2 || '', via: e.via || '' })
  }
  const resumen = {}, failMotivos = {}
  for (const c of canales) {
    const k = (c.ok ? 'ok:' : 'fail:') + (c.p || '?')
    resumen[k] = (resumen[k] || 0) + 1
    if (!c.ok && (estado[c.u]?.fallos || 0) >= 2) failMotivos[c.m || '?'] = (failMotivos[c.m || '?'] || 0) + 1
  }
  let resueltos = 0
  for (const c of canales) if (c.ok && c.u2) resueltos++
  const body = JSON.stringify({ fecha: new Date().toISOString(), ok: ok.length, fail: fail.length, resueltos, resumen, failMotivos, okUrls: ok, failUrls: fail, canales })
  await asegurarRamaDatos(tok)
  const rama = ramaDatosOk ? 'datos' : 'main'
  const base = 'https://api.github.com/repos/jmbozo/iptv-lista/contents/proxy-ok.json'
  const api = rama === 'main' ? base : base + '?ref=' + rama
  const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  let sha
  try {
    const cur = await fetch(api, { headers, signal: AbortSignal.timeout(10000) })
    if (cur.ok) sha = (await cur.json()).sha
  } catch {}
  try {
    await fetch(base, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ message: 'Auto: verificacion y soluciones por canal', content: Buffer.from(body).toString('base64'), ...(sha ? { sha } : {}), branch: rama })
    })
  } catch {}
}

async function traerCatalogo() {
  try {
    const tok = token()
    const headers = { Accept: 'application/vnd.github.raw', 'User-Agent': 'GeneradorM3U-verificador' }
    if (tok) headers.Authorization = 'Bearer ' + tok
    const r = await fetch('https://api.github.com/repos/jmbozo/iptv-lista/contents/catalogo.json', { headers, signal: AbortSignal.timeout(25000) })
    if (r.ok) { const j = await r.json(); if (Array.isArray(j)) return j }
  } catch {}
  try { return await (await fetch(CAT + '?t=' + Date.now(), { signal: AbortSignal.timeout(20000) })).json() } catch { return [] }
}

async function ronda() {
  const catalogo = await traerCatalogo()
  if (!Array.isArray(catalogo)) return 0
  const estado = cargar()
  try {
    const repF = path.join(DIR, 'reportes.json')
    if (fs.existsSync(repF)) {
      const arr = JSON.parse(fs.readFileSync(repF, 'utf8'))
      if (arr.length < reportesProcesados) reportesProcesados = 0
      for (const r of arr.slice(reportesProcesados)) {
        if (r && !r.ok && r.u) {
          const e = estado[r.u]
          if (e) { e.t = 0; if (!e.ok) e.motivo = e.motivo || 'reporte-usuario' }
          else estado[r.u] = { ok: false, proto: undefined, t: 0, fallos: 1, motivo: 'reporte-usuario' }
        }
      }
      reportesProcesados = arr.length
    }
  } catch {}
  const pend = catalogo.filter(x => {
    const e = estado[x.u]
    if (!e || e.proto === undefined || e.via === undefined) return true
    if (!e.ok) return Date.now() - e.t > 5 * 60 * 1000
    return Date.now() - e.t > 12 * 3600000
  })
  pend.sort((a, b) => {
    const ea = estado[a.u], eb = estado[b.u]
    const fa = !ea || ea.proto === undefined || ea.via === undefined
    const fb = !eb || eb.proto === undefined || eb.via === undefined
    if (fa !== fb) return fa ? -1 : 1
    return (ea?.t || 0) - (eb?.t || 0)
  })
  const lote = pend.slice(0, 200)
  let i = 0
  await Promise.all([0, 1, 2, 3, 4].map(async () => {
    while (i < lote.length) {
      const x = lote[i++]
      const res = await resolver(x)
      const prev = estado[x.u] || {}
      estado[x.u] = { ok: res.ok, proto: res.proto, motivo: res.motivo, via: res.via, u2: res.u2 || '', t: Date.now(), fallos: res.ok ? 0 : (prev.fallos || 0) + 1 }
    }
  }))
  guardar(estado)
  await publicar(estado, catalogo)
  return lote.length
}

let ultimoRep = ''
async function publicarReportes() {
  try {
    const f = path.join(DIR, 'reportes.json')
    if (!fs.existsSync(f)) return
    const txt = fs.readFileSync(f, 'utf8')
    if (txt === ultimoRep || txt.length < 3) return
    const tok = token(); if (!tok) return
    const arr = JSON.parse(txt)
    const body = JSON.stringify({ fecha: new Date().toISOString(), total: arr.length, reportes: arr.slice(-400) })
    await asegurarRamaDatos(tok)
    const rama = ramaDatosOk ? 'datos' : 'main'
    const base = 'https://api.github.com/repos/jmbozo/iptv-lista/contents/reportes.json'
    const api = rama === 'main' ? base : base + '?ref=' + rama
    const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    let sha
    try { const cur = await fetch(api, { headers, signal: AbortSignal.timeout(10000) }); if (cur.ok) sha = (await cur.json()).sha } catch {}
    const r = await fetch(base, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ message: 'Auto: reportes de prueba del usuario', content: Buffer.from(body).toString('base64'), ...(sha ? { sha } : {}), branch: rama })
    })
    if (r.ok) ultimoRep = txt
  } catch {}
}

;(async function loop() {
  for (;;) {
    try { const n = await ronda(); if (n === 0) await new Promise(r => setTimeout(r, 60000)) }
    catch (e) { console.error(e.message) }
    try { await publicarReportes() } catch {}
    await new Promise(r => setTimeout(r, 15000))
  }
})()
