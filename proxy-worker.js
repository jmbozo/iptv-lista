// Proxy de streams con CORS + Range para el reproductor IPTV (Cloudflare Workers).
// Version endurecida: origen exacto, sin reenviar headers del cliente, errores controlados.
const ALLOWED_ORIGINS = ['https://jmbozo.github.io', 'http://localhost', 'http://127.0.0.1']

function origenPermitido(origin) {
  if (!origin) return false
  return ALLOWED_ORIGINS.some(o => origin === o || origin.startsWith(o + ':'))
}

function corsHeaders(origin) {
  const h = new Headers()
  if (origenPermitido(origin)) h.set('Access-Control-Allow-Origin', origin)
  h.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  h.set('Access-Control-Allow-Headers', 'Range, Content-Type, Accept')
  h.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
  h.set('Vary', 'Origin')
  return h
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || ''
    const conOrigen = origenPermitido(origin)
    // Sin Origin solo se acepta si el navegador pide un medio (<video>/<audio>), que no envia Origin.
    const dest = request.headers.get('Sec-Fetch-Dest') || ''
    const esMedio = !origin && (dest === 'video' || dest === 'audio')

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: conOrigen ? 204 : 403, headers: corsHeaders(origin) })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Metodo no permitido', { status: 405, headers: corsHeaders(origin) })
    }
    if (!conOrigen && !esMedio) {
      return new Response('Origen no permitido', { status: 403, headers: corsHeaders(origin) })
    }

    const url = new URL(request.url)
    let target = url.searchParams.get('url')
    if (!target && url.pathname.length > 1) target = url.pathname.slice(1) + url.search
    if (!target) return new Response('Falta ?url=', { status: 400, headers: corsHeaders(origin) })
    if (!/^https?:\/\//i.test(target)) { try { target = decodeURIComponent(target) } catch (e) {} }
    if (!/^https?:\/\//i.test(target)) return new Response('URL invalida', { status: 400, headers: corsHeaders(origin) })

    // Solo se reenvian Range y Accept: nada de cookies, Authorization ni datos del cliente.
    const headers = new Headers()
    for (const k of ['range', 'accept']) {
      const v = request.headers.get(k)
      if (v) headers.set(k, v)
    }
    headers.set('accept-encoding', 'identity')

    let upstream
    try {
      upstream = await fetch(target, { method: request.method, headers, redirect: 'follow', signal: AbortSignal.timeout(20000) })
    } catch (e) {
      return new Response('No se pudo contactar el origen', { status: 502, headers: corsHeaders(origin) })
    }

    const out = new Headers(upstream.headers)
    const cors = corsHeaders(origin)
    cors.forEach((v, k) => out.set(k, v))
    out.delete('set-cookie'); out.delete('content-security-policy')
    if (upstream.status === 200 || upstream.status === 206) out.set('Cache-Control', 'public, max-age=30')

    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out })
  }
}
