'use strict'
// Arma IPTV-Tizen.wgt (un zip) sin dependencias. Va SIN FIRMA: la TV solo acepta el paquete firmado con el certificado de Samsung de Juan
// (en Tizen Studio: `tizen package -t wgt -s <perfil>`). Uso: node tizen/empaquetar.cjs [salida]
const fs = require('fs'), path = require('path'), zlib = require('zlib')
const ARCHIVOS = ['config.xml', 'index.html', 'app.css', 'arranque.js', 'datos.js', 'reproductor.js', 'app.js', 'icono.png', 'fondo.webp', 'cartel0.webp', 'cartel1.webp', 'cartel2.webp', 'cartel3.webp']

/** Zip minimo (deflate). Fecha fija para que el mismo codigo de siempre el mismo archivo. */
function zip(entradas) {
  const partes = [], centro = []; let pos = 0
  for (const { nombre, datos } of entradas) {
    const n = Buffer.from(nombre, 'utf8'), c = zlib.deflateRawSync(datos, { level: 9 }), h = Buffer.alloc(30), d = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(0x5a21, 12); h.writeUInt32LE(zlib.crc32(datos), 14); h.writeUInt32LE(c.length, 18); h.writeUInt32LE(datos.length, 22); h.writeUInt16LE(n.length, 26)
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); h.copy(d, 6, 4, 30); d.writeUInt32LE(pos, 42)
    partes.push(h, n, c); centro.push(d, n); pos += 30 + n.length + c.length
  }
  const cd = Buffer.concat(centro), f = Buffer.alloc(22)
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(entradas.length, 8); f.writeUInt16LE(entradas.length, 10); f.writeUInt32LE(cd.length, 12); f.writeUInt32LE(pos, 16)
  return Buffer.concat([...partes, cd, f])
}
const armar = () => zip(ARCHIVOS.map(nombre => ({ nombre, datos: fs.readFileSync(path.join(__dirname, nombre)) })))
if (require.main === module) { const s = process.argv[2] || path.join(__dirname, '..', '..', 'IPTV-Tizen.wgt'), b = armar(); fs.writeFileSync(s, b); console.log(s, Math.round(b.length / 1024) + ' KB (sin firma)') }
module.exports = { ARCHIVOS, armar, zip }
