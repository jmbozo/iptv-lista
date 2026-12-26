// Receptor de reportes de las apps (red local, sin credenciales). Uso: node receptor.cjs [puerto] [archivo]
//  POST /reporte  cuerpo: [{u,e,t?}, ...]  (maximo 64 KB y 200 eventos)   ->  agrega lineas a reportes-app.jsonl
//         o una caida de la app: {e:'caida', a, v, x: texto} (hasta 60 por hora)
//  POST /otra     cuerpo: {u}  -> {urls, probadas, ms}: otras copias de esa pelicula, probadas en el momento (busqueda urgente)
//  GET  /salud    -> {ok:true}
// Solo guarda eventos validados (url http/https y evento conocido). No devuelve nada del archivo.
'use strict'
const http = require('http'), fs = require('fs'), path = require('path'), Retro = require('./retro.cjs'), Urgente = require('./urgente.cjs'), Medidor = require('./medidor.cjs'), Livianas = require('./livianas.cjs')
const PUERTO = Number(process.argv[2] || process.env.IPTV_RECEPTOR_PUERTO || 8780)
const ARCHIVO = process.argv[3] || process.env.IPTV_REPORTES || path.join(__dirname, '..', 'reportes-app.jsonl')
const lim = new Map() // ip -> [inicioVentana, cuenta]
const CATALOGO = process.env.IPTV_CATALOGO || path.join(__dirname, '..', 'repo', 'catalogo.json')
let conocidos = null, conocidosT = 0, glob = [0, 0], caidas = 0
// Solo se aceptan enlaces que existen en el catalogo (asi nadie puede inventar entradas desde internet). Si no hay catalogo local, se acepta cualquier enlace valido.
function esConocido(u) {
  const ahora = Date.now()
  if (ahora - conocidosT > 600000) {
    conocidosT = ahora
    try { const d = JSON.parse(fs.readFileSync(CATALOGO, 'utf8')); const s = new Set(); for (const x of d) { s.add(x.u); for (const a of x.a || []) s.add(a) } conocidos = s } catch { conocidos = conocidos || null }
  }
  return !conocidos || conocidos.has(u)
}

// ---- busqueda urgente ----
const CANDIDATAS = process.env.IPTV_CANDIDATAS || path.join(__dirname, '..', 'candidatas.json'), HALLADAS = process.env.IPTV_HALLADAS || path.join(__dirname, '..', 'halladas.jsonl')
let cand = {}, candT = 0, activas = 0; const respuestas = new Map() // enlace -> { t, p }
const jsonDe = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'IPTV-lista/1.0 (uso personal)' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }
const textoDe = async (u, ms) => { const r = await fetch(u, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'IPTV-lista/1.0 (uso personal)' } }); if (!r.ok) throw new Error('HTTP ' + r.status); let s = ''; for await (const d of r.body) { s += Buffer.from(d).toString('utf8'); if (s.length > 2000) break } return s }
function otra(u) {
  const ahora = Date.now(), ya = respuestas.get(u)
  if (ya && ahora - ya.t < 600000) return ya.p // la misma pregunta en 10 minutos no vuelve a probar nada
  if (activas >= 3) return Promise.resolve({ urls: [], ocupado: true })
  try { const m = fs.statSync(CANDIDATAS).mtimeMs; if (m !== candT) { cand = JSON.parse(fs.readFileSync(CANDIDATAS, 'utf8')); candT = m } } catch { /* todavia no hay indice */ }
  const l = Object.prototype.hasOwnProperty.call(cand, u) ? cand[u] : []
  activas++
  const p = Livianas.deUrl(u, { json: jsonDe, rango: Medidor.rango }).catch(() => ({ liviana: '', gemelos: [] })).then(m => Urgente.buscar([m.liviana].filter(Boolean).concat(m.gemelos, l), { segura: m.liviana, ms: 16000, de: u, rango: Medidor.rango, texto: textoDe })).then(r => {
    if (r.urls.length) try { let s = ''; try { s = fs.readFileSync(HALLADAS, 'utf8').split('\n').filter(Boolean).slice(-300).join('\n') + '\n' } catch {} fs.writeFileSync(HALLADAS, s + r.urls.map(b => JSON.stringify({ t: Date.now(), de: u, u: b.u, med: b.med })).join('\n') + '\n') } catch { /* solo se pierde el recuerdo */ }
    return { urls: r.urls.map(b => b.u), probadas: r.probadas, ms: r.ms }
  }).catch(() => ({ urls: [] })).then(r => { activas--; return r })
  respuestas.set(u, { t: ahora, p }); if (respuestas.size > 200) respuestas.delete(respuestas.keys().next().value)
  return p
}

function servidor() {
  return http.createServer((req, res) => {
    const fin = (c, o) => { res.writeHead(c, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(o)) }
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,GET', 'access-control-allow-headers': 'content-type' }); return res.end() }
    if (req.method === 'GET' && req.url === '/salud') return fin(200, { ok: true })
    if (req.method !== 'POST' || req.url !== '/reporte' && req.url !== '/otra') return fin(404, { ok: false })
    const ahora = Date.now()
    if (ahora - glob[0] > 3600000) { glob[0] = ahora; glob[1] = 0; caidas = 0 }
    if (++glob[1] > 1200) return fin(429, { ok: false }) // tope total por hora
    const lo = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '')
    const ip = (lo && (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'])) || req.socket.remoteAddress, c = lim.get(ip) || [ahora, 0]
    if (ahora - c[0] > 60000) { c[0] = ahora; c[1] = 0 }
    if (++c[1] > 30) { lim.set(ip, c); return fin(429, { ok: false }) }
    lim.set(ip, c)
    let n = 0; const partes = []
    req.on('data', d => { n += d.length; if (n > 65536) { fin(413, { ok: false }); req.destroy() } else partes.push(d) })
    req.on('end', () => {
      if (res.writableEnded) return
      let lista; try { lista = JSON.parse(Buffer.concat(partes).toString('utf8')) } catch { return fin(400, { ok: false }) }
      if (req.url === '/otra') { const u = String((lista && lista.u) || ''); if (!/^https?:\/\/\S{4,480}$/i.test(u) || !esConocido(u)) return fin(400, { ok: false }); otra(u).then(r => fin(200, r)); return }
      if (!Array.isArray(lista)) lista = [lista]
      const lineas = lista.slice(0, 200).map(e => Retro.sanear(e, ahora)).filter(e => e && (e.e === 'caida' ? ++caidas <= 60 : esConocido(e.u))).map(e => JSON.stringify(e))
      if (lineas.length) fs.appendFileSync(ARCHIVO, lineas.join('\n') + '\n')
      fin(200, { ok: true, guardados: lineas.length })
    })
  })
}
module.exports = { servidor }
if (require.main === module) servidor().listen(PUERTO, '0.0.0.0', () => console.log('Receptor en el puerto ' + PUERTO + ' -> ' + ARCHIVO))
