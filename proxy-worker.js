// Proxy de streams con CORS + Range para el reproductor IPTV.
// Desplegar en Cloudflare Workers (gratis) y pegar la URL resultante en config.js.
// Uso: https://TU-WORKER.workers.dev/?url=<url-codificada>
// Resuelve CORS y convierte enlaces http:// a https://.

const ALLOWED_ORIGINS = [
  'https://jmbozo.github.io',
  'http://localhost'
]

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
    if (!target && url.pathname.length > 1) {
      target = url.pathname.slice(1) + url.search
    }
    if (!target) {
      return new Response('Falta ?url=', { status: 400, headers: corsHeaders(origin) })
    }
    if (!/^https?:\/\//i.test(target)) {
      try { target = decodeURIComponent(target) } catch (e) { /* noop */ }
    }
    if (!/^https?:\/\//i.test(target)) {
      return new Response('URL invalida', { status: 400, headers: corsHeaders(origin) })
    }

    const headers = new Headers(request.headers)
    headers.delete('origin')
    headers.delete('referer')
    headers.delete('cookie')
    headers.set('accept-encoding', 'identity')

    const upstream = await fetch(target, { headers, redirect: 'follow' })

    const out = new Headers(upstream.headers)
    out.set('Access-Control-Allow-Origin', origin || '*')
    out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
    out.set('Vary', 'Origin')
    out.delete('set-cookie')
    out.delete('content-security-policy')
    if (upstream.status === 200 || upstream.status === 206) {
      out.set('Cache-Control', 'public, max-age=30')
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: out
    })
  }
}
