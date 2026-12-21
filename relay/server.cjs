'use strict'
// Relay IP fija (VPS Chile): proxy CORS + Range + reescritura HLS, mismo contrato que el Worker.
// Uso: GET /?url=<url-codificada>. Escucha en PORT (8787) y confia en Caddy para HTTPS.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { Readable } = require('node:stream')
const dns = require('node:dns').promises
const net = require('node:net')

const PORT = +process.env.PORT || 8787
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '')
const ALLOWED = ['https://jmbozo.github.io']
const origenPermitido = o => ALLOWED.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)
const SEG_MIN = 2000
const SEG_MAX_BUFFER = 8 * 1024 * 1024
const UA_VLC = 'VLC/3.0.20 LibVLC/3.0.20'
const UA_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS, POST',
    'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Origin',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    'Access-Control-Allow-Credentials': 'false',
    'Vary': 'Origin'
  }
}

// Evita que el relay se use para llegar a la red interna de la VM (metadatos de la nube, localhost, redes privadas).
function ipPrivada(ip) {
  if (net.isIPv6(ip)) return /^(::1?$|f[cd]|fe[89ab]|::ffff:(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i.test(ip)
  const p = ip.split('.').map(Number)
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
}
const PERMITIR_PRIVADAS = process.env.ALLOW_PRIVATE === '1' // solo para pruebas locales
async function destinoSeguro(target) {
  if (PERMITIR_PRIVADAS) return true
  try {
    const host = new URL(target).hostname.replace(/^\[|\]$/g, '')
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false
    if (net.isIP(host)) return !ipPrivada(host)
    const all = await dns.lookup(host, { all: true })
    return all.length > 0 && all.every(a => !ipPrivada(a.address))
  } catch { return false }
}

function rewrite(text, base, pub) {
  const toProxy = uri => {
    if (!uri || /^data:/i.test(uri)) return uri
    let abs
    try { abs = new URL(uri, base).href } catch { return uri }
    if (!/^https?:/i.test(abs)) return uri
    return pub + '/?url=' + encodeURIComponent(abs)
  }
  return text.split(/\r?\n/).map(line => {
    const t = line.trim()
    if (!t) return line
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + toProxy(u) + '"')
    return toProxy(t)
  }).join('\n')
}

async function fetchOnce(target, headers) {
  return fetch(target, { headers, redirect: 'follow', signal: AbortSignal.timeout(12000) })
}

async function upstream(target, headers) {
  const intento = async h => {
    try { return await fetchOnce(target, h) } catch {
      await new Promise(r => setTimeout(r, 400))
      return await fetchOnce(target, h)
    }
  }
  let r = await intento(headers)
  if ([401, 403, 429, 500, 502, 503, 504].includes(r.status)) {
    const t = new URL(target)
    const h2 = new Headers(headers)
    h2.delete('range')
    if (r.status === 429 || r.status >= 500) {
      await r.body?.cancel().catch(() => {})
      await new Promise(x => setTimeout(x, 600))
      r = await intento(headers)
    }
    if ([401, 403].includes(r.status)) {
      h2.set('user-agent', UA_CHROME)
      h2.set('referer', t.origin + '/')
      h2.set('origin', t.origin)
      await r.body?.cancel().catch(() => {})
      r = await intento(h2)
      if (r.status === 401 || r.status === 403) {
        h2.set('user-agent', UA_VLC)
        h2.delete('origin')
        await r.body?.cancel().catch(() => {})
        r = await intento(h2)
      }
    }
  }
  return r
}

const plCache = new Map()
function reqUrl0(req) { try { return new URL(req.url, 'http://local').pathname } catch { return '' } }

// Segmento completo: lo descarga entero y lo reintenta si llega vacio o cortado (los servidores IPTV gratuitos lo hacen a ratos).
async function segmentoConReintentos(target, headers) {
  let ultimo = null
  for (let i = 0; i < 3; i++) {
    let r
    try { r = await upstream(target, headers) } catch (e) { ultimo = { error: e.message }; await new Promise(x => setTimeout(x, 300 * (i + 1))); continue }
    if (r.status !== 200) return { r }
    const cl = +(r.headers.get('content-length') || 0)
    if (cl > SEG_MAX_BUFFER) return { r }
    try {
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length >= SEG_MIN && (!cl || buf.length === cl)) return { r, buf }
      ultimo = { error: 'segmento vacio o truncado (' + buf.length + 'B)' }
    } catch (e) { ultimo = { error: 'segmento cortado: ' + e.message } }
    await new Promise(x => setTimeout(x, 300 * (i + 1)))
  }
  return { fallo: ultimo }
}
const esSegmento = (t, ct) => /\.(ts|m4s|aac|mp4|cmfv|cmfa)(\?|$)/i.test(t) && !/mpegurl|html|json/i.test(ct || '')

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || ''
  const c = cors(origin)
  if (req.method === 'OPTIONS') { res.writeHead(204, c); return res.end() }
  if (reqUrl0(req) === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok') }
  if (origin && !origenPermitido(origin)) { res.writeHead(403, { ...c, 'Content-Type': 'text/plain' }); return res.end('Origen no permitido') }
  let reqUrl = null
  try { reqUrl = new URL(req.url, 'http://local') } catch {}
  if (req.method === 'POST' && reqUrl && reqUrl.pathname === '/reporte') {
    const chunks = []
    let n = 0
    req.on('data', ch => { n += ch.length; if (n <= 16384) chunks.push(ch); else req.destroy() })
    req.on('end', () => {
      try {
        const j = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (j && typeof j.u === 'string') {
          const f = path.join(__dirname, 'reportes.json')
          let arr = []
          try { arr = JSON.parse(fs.readFileSync(f, 'utf8')) } catch {}
          arr.push({ u: j.u.slice(0, 600), t: String(j.t || '').slice(0, 120), ok: !!j.ok, f: String(j.f || '').slice(0, 12), m: String(j.m || '').slice(0, 160), fecha: new Date().toISOString() })
          if (arr.length > 800) arr = arr.slice(-800)
          fs.writeFileSync(f + '.tmp', JSON.stringify(arr))
          fs.renameSync(f + '.tmp', f)
        }
      } catch {}
      res.writeHead(204, c); res.end()
    })
    return
  }
  let target = ''
  try {
    const u = reqUrl || new URL(req.url, 'http://local')
    target = u.searchParams.get('url') || ''
  } catch {}
  if (!/^https?:\/\//i.test(target)) { res.writeHead(400, { ...c, 'Content-Type': 'text/plain' }); return res.end('Falta ?url=') }

  const proto0 = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')
  const pub0 = PUBLIC_URL || (proto0 + '://' + (req.headers.host || 'localhost'))
  const ck = pub0 + '|' + target
  if (/\.m3u8?(\?|$)/i.test(target)) {
    const hit = plCache.get(ck)
    if (hit && Date.now() - hit.t < 8000) {
      res.writeHead(200, { ...c, 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8', 'Cache-Control': 'no-store', 'X-Proxy-Cache': 'hit' })
      return res.end(hit.body)
    }
  }

  if (!(await destinoSeguro(target))) { res.writeHead(403, { ...c, 'Content-Type': 'text/plain' }); return res.end('Destino no permitido') }

  const headers = { 'user-agent': req.headers['user-agent'] || UA_CHROME, 'accept': req.headers.accept || '*/*', 'accept-language': 'es-CL,es;q=0.9,en;q=0.8', 'accept-encoding': 'identity' }
  if (req.headers.range) headers.range = req.headers.range

  let r
  if (!req.headers.range && esSegmento(target, '')) {
    const sg = await segmentoConReintentos(target, headers)
    if (sg.buf) {
      res.writeHead(200, { ...c, 'Content-Type': sg.r.headers.get('content-type') || 'video/mp2t', 'Content-Length': sg.buf.length, 'Cache-Control': 'public, max-age=30' })
      return res.end(sg.buf)
    }
    if (sg.fallo) { res.writeHead(502, { ...c, 'Content-Type': 'text/plain' }); return res.end('Upstream: ' + sg.fallo.error) }
    r = sg.r
  } else {
    try { r = await upstream(target, headers) } catch (e) {
      res.writeHead(502, { ...c, 'Content-Type': 'text/plain' }); return res.end('Upstream: ' + e.message)
    }
  }
  try { if (r.url && r.url !== target && !(await destinoSeguro(r.url))) { await r.body?.cancel().catch(() => {}); res.writeHead(403, { ...c, 'Content-Type': 'text/plain' }); return res.end('Redireccion no permitida') } } catch {}
  const ct = (r.headers.get('content-type') || '').toLowerCase()
  const esPlaylist = /mpegurl/i.test(ct) || /\.m3u8?(\?|$)/i.test(target)
  if (esPlaylist && r.status === 200) {
    const txt = await r.text()
    const body = rewrite(txt, r.url || target, pub0)
    if (/#EXT-X-STREAM-INF|#EXT-X-ENDLIST/i.test(body) && !headers.range) {
      plCache.set(ck, { t: Date.now(), body })
      if (plCache.size > 100) plCache.delete(plCache.keys().next().value)
    }
    res.writeHead(200, { ...c, 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8', 'Cache-Control': 'no-store' })
    return res.end(body)
  }
  const h = { ...c, 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': 'public, max-age=30' }
  for (const k of ['content-length', 'content-range', 'accept-ranges']) {
    const v = r.headers.get(k)
    if (v) h[k] = v
  }
  res.writeHead(r.status, h)
  if (!r.body) return res.end()
  const stream = Readable.fromWeb(r.body)
  let cerrado = false
  const liberar = () => {
    if (cerrado) return
    cerrado = true
    try { stream.destroy() } catch {}
    try { r.body.cancel().catch(() => {}) } catch {}
  }
  res.on('close', liberar)
  stream.on('error', () => { liberar(); try { res.destroy() } catch {} })
  stream.pipe(res)
})
server.listen(PORT, () => console.log('Relay escuchando en ' + PORT))
