// Receptor de reportes de las apps (red local, sin credenciales). Uso: node receptor.cjs [puerto] [archivo]
//  POST /reporte  cuerpo: [{u,e,t?}, ...]  (maximo 64 KB y 200 eventos)   ->  agrega lineas a reportes-app.jsonl
//  GET  /salud    -> {ok:true}
// Solo guarda eventos validados (url http/https y evento conocido). No devuelve nada del archivo.
'use strict'
const http = require('http'), fs = require('fs'), path = require('path'), Retro = require('./retro.cjs')
const PUERTO = Number(process.argv[2] || process.env.IPTV_RECEPTOR_PUERTO || 8780)
const ARCHIVO = process.argv[3] || process.env.IPTV_REPORTES || path.join(__dirname, '..', 'reportes-app.jsonl')
const lim = new Map() // ip -> [inicioVentana, cuenta]

function servidor() {
  return http.createServer((req, res) => {
    const fin = (c, o) => { res.writeHead(c, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(o)) }
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,GET', 'access-control-allow-headers': 'content-type' }); return res.end() }
    if (req.method === 'GET' && req.url === '/salud') return fin(200, { ok: true })
    if (req.method !== 'POST' || req.url !== '/reporte') return fin(404, { ok: false })
    const ip = req.socket.remoteAddress, ahora = Date.now(), c = lim.get(ip) || [ahora, 0]
    if (ahora - c[0] > 60000) { c[0] = ahora; c[1] = 0 }
    if (++c[1] > 30) { lim.set(ip, c); return fin(429, { ok: false }) }
    lim.set(ip, c)
    let n = 0; const partes = []
    req.on('data', d => { n += d.length; if (n > 65536) { fin(413, { ok: false }); req.destroy() } else partes.push(d) })
    req.on('end', () => {
      if (res.writableEnded) return
      let lista; try { lista = JSON.parse(Buffer.concat(partes).toString('utf8')) } catch { return fin(400, { ok: false }) }
      if (!Array.isArray(lista)) lista = [lista]
      const lineas = lista.slice(0, 200).map(e => Retro.sanear(e, ahora)).filter(Boolean).map(e => JSON.stringify(e))
      if (lineas.length) fs.appendFileSync(ARCHIVO, lineas.join('\n') + '\n')
      fin(200, { ok: true, guardados: lineas.length })
    })
  })
}
module.exports = { servidor }
if (require.main === module) servidor().listen(PUERTO, '0.0.0.0', () => console.log('Receptor en el puerto ' + PUERTO + ' -> ' + ARCHIVO))
