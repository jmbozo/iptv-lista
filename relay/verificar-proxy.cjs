'use strict'
// Verifica cada canal a traves del relay local y registra EN QUE FUNCIONA (hls, ts, mp4, etc.)
// o por que falla (http-403, 404, drm, sin-segmento, timeout...). Publica proxy-ok.json en GitHub.
// Lo lanza auto-servicio.ps1 en segundo plano. Gratis, usa el token local de gh CLI.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const DIR = __dirname
const PORT = process.env.PORT || 8787
const CAT = 'https://jmbozo.github.io/iptv-lista/catalogo.json'
const EST = path.join(DIR, 'proxy-estado.json')
const GH = 'C:\\Program Files\\GitHub CLI\\gh.exe'
const H = { Origin: 'https://jmbozo.github.io' }

const cargar = () => { try { return JSON.parse(fs.readFileSync(EST, 'utf8')) } catch { return {} } }
const guardar = o => { fs.writeFileSync(EST + '.tmp', JSON.stringify(o)); fs.renameSync(EST + '.tmp', EST) }
const relay = u => `http://127.0.0.1:${PORT}/?url=${encodeURIComponent(u)}`
const unproxy = u => { const m = String(u || '').match(/[?&]url=([^&]+)/); return m ? decodeURIComponent(m[1]) : (String(u || '').startsWith('http') ? u : '') }

async function probe(url, range) {
  const headers = range ? { ...H, Range: range } : H
  return fetch(relay(url), { headers, signal: AbortSignal.timeout(9000) })
}

async function check(x) {
  const proto = x.f || 'directo'
  try {
    if (x.f === 'hls') {
      let r = await probe(x.u)
      if (!r.ok) { const st = r.status; await r.body?.cancel().catch(() => {}); return { ok: false, proto: 'hls', motivo: 'http-' + st } }
      const t = await r.text()
      if (/EXT-X-KEY:[^\r\n]*(METHOD=SAMPLE-AES|streamingkeydelivery|edef8ba9|playready)/i.test(t)) return { ok: false, proto: 'hls', motivo: 'drm' }
      if (/#EXT-X-STREAM-INF/i.test(t)) {
        const v = t.split(/\r?\n/).find(l => l.trim() && !l.startsWith('#'))
        if (!v) return { ok: false, proto: 'hls', motivo: 'sin-variante' }
        r = await probe(unproxy(v))
        if (!r.ok) { const st = r.status; await r.body?.cancel().catch(() => {}); return { ok: false, proto: 'hls', motivo: 'variante-' + st } }
        const vt = await r.text()
        const segs = vt.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'))
        if (!segs.length) return { ok: false, proto: 'hls', motivo: 'sin-segmento' }
        const seg = unproxy(segs[segs.length > 1 ? segs.length - 2 : 0]) || segs[0]
        r = await probe(seg, 'bytes=0-1023')
        const ok = r.status === 200 || r.status === 206
        await r.body?.cancel().catch(() => {})
        return ok ? { ok: true, proto: 'hls', motivo: '' } : { ok: false, proto: 'hls', motivo: 'segmento-' + r.status }
      }
      const segs = t.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'))
      if (!segs.length) return { ok: false, proto: 'hls', motivo: 'sin-segmento' }
      const seg = unproxy(segs[segs.length - 1]) || segs[segs.length - 1]
      r = await probe(seg, 'bytes=0-1023')
      const ok = r.status === 200 || r.status === 206
      await r.body?.cancel().catch(() => {})
      return ok ? { ok: true, proto: 'hls', motivo: '' } : { ok: false, proto: 'hls', motivo: 'segmento-' + r.status }
    }
    const r = await probe(x.u, 'bytes=0-511')
    const ok = r.status === 200 || r.status === 206
    const ct = (r.headers.get('content-type') || '').split(';')[0]
    await r.body?.cancel().catch(() => {})
    if (ok) return { ok: true, proto: x.f === 'ts' ? 'ts' : (ct.includes('mp4') ? 'mp4' : (x.f || 'directo')), motivo: '' }
    return { ok: false, proto, motivo: 'http-' + r.status }
  } catch (e) {
    const motivo = e && (e.name === 'TimeoutError' || /timeout/i.test(e.message || '')) ? 'timeout' : 'red'
    return { ok: false, proto, motivo }
  }
}

function token() {
  try { return execFileSync(GH, ['auth', 'token'], { encoding: 'utf8', timeout: 8000 }).trim() } catch { return '' }
}

let ultimaPub = 0
async function publicar(estado, catalogo) {
  if (Date.now() - ultimaPub < 120000) return
  ultimaPub = Date.now()
  const tok = token()
  if (!tok) return
  const canales = []
  const ok = [], fail = []
  for (const x of catalogo) {
    const e = estado[x.u]
    if (!e) continue
    if (e.ok) ok.push(x.u)
    else if ((e.fallos || 0) >= 2) fail.push(x.u)
    if (e.ok || (e.fallos || 0) >= 1) canales.push({ u: x.u, ok: !!e.ok, p: e.proto || x.f || '', m: e.motivo || '', t: e.t })
  }
  const resumen = {}
  for (const c of canales) {
    const k = (c.ok ? 'ok:' : 'fail:') + (c.p || '?')
    resumen[k] = (resumen[k] || 0) + 1
  }
  const failMotivos = {}
  for (const c of canales) if (!c.ok && (estado[c.u]?.fallos || 0) >= 2) failMotivos[c.m || '?'] = (failMotivos[c.m || '?'] || 0) + 1
  const body = JSON.stringify({ fecha: new Date().toISOString(), ok: ok.length, fail: fail.length, resumen, failMotivos, okUrls: ok, failUrls: fail, canales })
  const api = 'https://api.github.com/repos/jmbozo/iptv-lista/contents/proxy-ok.json'
  const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  let sha
  try {
    const cur = await fetch(api, { headers, signal: AbortSignal.timeout(10000) })
    if (cur.ok) sha = (await cur.json()).sha
  } catch {}
  try {
    await fetch(api, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ message: 'Auto: verificacion de canales por formato (hls/ts/mp4)', content: Buffer.from(body).toString('base64'), ...(sha ? { sha } : {}), branch: 'main' })
    })
  } catch {}
}

async function ronda() {
  const catalogo = await (await fetch(CAT + '?t=' + Date.now(), { signal: AbortSignal.timeout(20000) })).json()
  if (!Array.isArray(catalogo)) return 0
  const estado = cargar()
  const pend = catalogo.filter(x => {
    const e = estado[x.u]
    return !e || e.proto === undefined || Date.now() - e.t > 12 * 3600000
  })
  pend.sort((a, b) => (estado[a.u]?.t || 0) - (estado[b.u]?.t || 0))
  const lote = pend.slice(0, 140)
  let i = 0
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    while (i < lote.length) {
      const x = lote[i++]
      const res = await check(x)
      const prev = estado[x.u] || {}
      estado[x.u] = { ok: res.ok, proto: res.proto, motivo: res.motivo, t: Date.now(), fallos: res.ok ? 0 : (prev.fallos || 0) + 1 }
    }
  }))
  guardar(estado)
  await publicar(estado, catalogo)
  return lote.length
}

;(async function loop() {
  for (;;) {
    try { const n = await ronda(); if (n === 0) { await publicar(cargar(), await (await fetch(CAT + '?t=' + Date.now())).json().catch(() => [])); await new Promise(r => setTimeout(r, 60000)) } }
    catch (e) { console.error(e.message) }
    await new Promise(r => setTimeout(r, 15000))
  }
})()
