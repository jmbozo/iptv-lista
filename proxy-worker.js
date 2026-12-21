// Proxy de streams con CORS + Range + reescritura de playlists HLS para el reproductor IPTV.
// Desplegar en Cloudflare Workers (gratis) y pegar la URL en config.js (window.IPTV_PROXY).
// Uso: https://TU-WORKER.workers.dev/?url=<url-codificada>
// Resuelve CORS, convierte enlaces http:// a https:// y reescribe URIs relativas de m3u8.

const ALLOWED_ORIGINS = [
  'https://jmbozo.github.io',
  'http://localhost'
]
const UA_VLC = 'VLC/3.0.20 LibVLC/3.0.20'

function corsHeaders(origin) {
  const h = new Headers()
  h.set('Access-Control-Allow-Origin', origin || '*')
  h.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  h.set('Access-Control-Allow-Headers', 'Range, Content-Type, Accept, Origin')
  h.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
  h.set('Access-Control-Allow-Credentials', 'false')
  h.set('Vary', 'Origin')
  return h
}

function reescribirPlaylist(texto, baseUrl, workerOrigen) {
  const aProxy = (uri) => {
    if (!uri || /^data:/i.test(uri)) return uri
    let abs
    try { abs = new URL(uri, baseUrl).href } catch (e) { return uri }
    if (!/^https?:/i.test(abs)) return uri
    return workerOrigen + '/?url=' + encodeURIComponent(abs)
  }
  return texto.split(/\r?\n/).map(line => {
    const t = line.trim()
    if (!t) return line
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + aProxy(u) + '"')
    return aProxy(t)
  }).join('\n')
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || ''
    const allowAny = ALLOWED_ORIGINS.includes('*')
    const allowed = allowAny || !origin || ALLOWED_ORIGINS.some(o => origin.startsWith(o))

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) })
    }
    if (!allowed) {
      return new Response('Origen no permitido', { status: 403, headers: corsHeaders(origin) })
    }

    const url = new URL(request.url)
    let target = url.searchParams.get('url')
    if (!target && url.pathname.length > 1) target = url.pathname.slice(1) + url.search
    if (!target) return new Response('Falta ?url=', { status: 400, headers: corsHeaders(origin) })
    if (!/^https?:\/\//i.test(target)) {
      try { target = decodeURIComponent(target) } catch (e) { /* noop */ }
    }
    if (!/^https?:\/\//i.test(target)) {
      return new Response('URL invalida', { status: 400, headers: corsHeaders(origin) })
    }

    const baseHeaders = new Headers(request.headers)
    baseHeaders.delete('origin')
    baseHeaders.delete('referer')
    baseHeaders.delete('cookie')
    baseHeaders.set('accept-encoding', 'identity')

    let upstream = await fetch(target, { headers: baseHeaders, redirect: 'follow' })
    if (upstream.status === 401 || upstream.status === 403) {
      const t = new URL(target)
      const h2 = new Headers(baseHeaders)
      h2.delete('range')
      h2.set('user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
      h2.set('referer', t.origin + '/')
      h2.set('origin', t.origin)
      upstream = await fetch(target, { headers: h2, redirect: 'follow' })
      if (upstream.status === 401 || upstream.status === 403) {
        const h3 = new Headers(h2)
        h3.set('user-agent', UA_VLC)
        h3.delete('origin')
        upstream = await fetch(target, { headers: h3, redirect: 'follow' })
      }
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase()
    const esPlaylist = /mpegurl/i.test(ct) || /\.m3u8?(\?|$)/i.test(target)
    if (esPlaylist && upstream.status === 200) {
      const texto = await upstream.text()
      const reescrito = reescribirPlaylist(texto, upstream.url || target, url.origin)
      const out = new Headers()
      out.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
      out.set('Access-Control-Allow-Origin', origin || '*')
      out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
      out.set('Vary', 'Origin')
      out.set('Cache-Control', 'no-store')
      return new Response(reescrito, { status: 200, headers: out })
    }

    const out = new Headers(upstream.headers)
    out.set('Access-Control-Allow-Origin', origin || '*')
    out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
    out.set('Vary', 'Origin')
    out.delete('set-cookie')
    out.delete('content-security-policy')
    if (upstream.status === 200 || upstream.status === 206) out.set('Cache-Control', 'public, max-age=30')

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: out
    })
  }
}
