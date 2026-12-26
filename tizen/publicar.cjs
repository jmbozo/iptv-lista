'use strict'
// Publica una version de Orbita para Samsung: las TV ya instaladas la bajan solas y la estrenan en la proxima apertura.
// Uso: subir version en config.xml y en INSTALADA de arranque.js; node tizen/publicar.cjs; confirmar y subir app-version.json y tizen/paquete-<codigo>.json.
// Solo viaja lo que no necesita reinstalar: datos.js, reproductor.js, app.js y app.css. Un cambio en config.xml, index.html, arranque.js o las imagenes si exige reinstalar.
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const lee = a => fs.readFileSync(path.join(__dirname, a), 'utf8').replace(/\r\n/g, '\n')
function armar() {
  const nombre = lee('config.xml').match(/<widget[^>]* version="(\d+)\.(\d+)\.(\d+)"/), i = lee('arranque.js').match(/INSTALADA = \{ codigo: (\d+), nombre: '([\d.]+)' \}/)
  const v = nombre.slice(1).join('.'), codigo = +nombre[1] * 100 + +nombre[2] * 10 + +nombre[3]
  if (+i[1] !== codigo || i[2] !== v || +nombre[2] > 9 || +nombre[3] > 9) throw new Error('config.xml dice ' + v + ' (' + codigo + ') y arranque.js ' + i[2] + ' (' + i[1] + ')')
  const p = { codigo, nombre: v, js: ['datos.js', 'reproductor.js', 'app.js'].map(lee), css: lee('app.css') }
  return { p, sha256: crypto.createHash('sha256').update(p.js.join('\n') + '\n' + p.css, 'utf8').digest('hex') }
}
module.exports = { armar }
if (require.main === module) {
  const { p, sha256 } = armar(), f = path.join(__dirname, '..', 'app-version.json'), v = JSON.parse(fs.readFileSync(f, 'utf8'))
  if (v.samsung && v.samsung.codigo > p.codigo) throw new Error('Ya hay una version mayor publicada: ' + v.samsung.nombre)
  fs.writeFileSync(path.join(__dirname, 'paquete-' + p.codigo + '.json'), JSON.stringify(p) + '\n')
  v.samsung = { codigo: p.codigo, nombre: p.nombre, sha256 }; fs.writeFileSync(f, JSON.stringify(v, null, 1) + '\n'); console.log('Samsung ' + p.nombre + ' lista para subir')
}
