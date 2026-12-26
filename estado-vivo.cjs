// La memoria del motor (77 MB) vive en el PC y se sube una vez por hora, no en cada ronda: menos subida y el repositorio crece menos.
// Uso (ronda.ps1): node estado-vivo.cjs traer <carpeta>    antes del generador: pone la memoria del PC si es mas nueva que la publicada.
//                  node estado-vivo.cjs guardar <carpeta>  despues: la guarda en el PC y dice "publica" o "espera".
'use strict'
const fs = require('fs'), path = require('path'), CADA = 55 * 60000, F = 'generador-estado.json'
const ronda = f => { try { return +JSON.parse(fs.readFileSync(f, 'utf8')).round || 0 } catch { return -1 } } // -1: no existe o quedo a medias
function copiar(de, a) { fs.copyFileSync(de, a + '.tmp'); fs.renameSync(a + '.tmp', a) }
function traer(base, repo) { const viva = path.join(base, 'estado-vivo.json'), aca = path.join(repo, F); if (ronda(viva) <= ronda(aca)) return 'publicada'; copiar(viva, aca); return 'viva' }
function guardar(base, repo, ahora) {
  const marca = path.join(base, 'estado-subido.txt'), aca = path.join(repo, F); if (ronda(aca) < 0) return 'publica'
  copiar(aca, path.join(base, 'estado-vivo.json')); let ult = 0; try { ult = +fs.readFileSync(marca, 'utf8') || 0 } catch { /* primera vez */ }
  if (Math.abs(ahora - ult) < CADA) return 'espera'; fs.writeFileSync(marca, String(ahora)); return 'publica'
}
module.exports = { traer, guardar, ronda }
if (require.main === module) { const [, , que, base] = process.argv; console.log(que === 'traer' ? traer(base, process.cwd()) : guardar(base, process.cwd(), Date.now())) }
