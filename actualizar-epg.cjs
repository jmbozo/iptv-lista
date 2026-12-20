'use strict'
// Descarga guias EPG XMLTV (.xml.gz) a la carpeta epg/ para publicarlas junto a la lista M3U.
const fs = require('node:fs')
const path = require('node:path')
const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')

const dir = path.join(__dirname, 'epg')
fs.mkdirSync(dir, { recursive: true })

const FUENTES = [
  { nombre: 'Chile', archivo: 'chile.xml.gz', url: 'https://www.open-epg.com/files/chile.xml.gz', zona: 'America/Santiago' },
  { nombre: 'Mundo', archivo: 'mundo.xml.gz', url: 'https://broadcastatlas.com/guide.xml.gz', zona: 'UTC' }
]
const UA = 'GeneradorM3U-EPG/1.0 (Windows; Node ' + process.version + ')'
const MAX_BYTES = 300 * 1024 * 1024

async function descargar(f) {
  const tmp = path.join(dir, f.archivo + '.tmp')
  try {
    const r = await fetch(f.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(120000),
      headers: { 'user-agent': UA, accept: '*/*' }
    })
    if (!r.ok || !r.body) throw new Error('HTTP ' + r.status)
    let n = 0
    const web = Readable.fromWeb(r.body)
    web.on('data', chunk => {
      n += chunk.length
      if (n > MAX_BYTES) web.destroy(new Error('Tamano excesivo'))
    })
    await pipeline(web, fs.createWriteStream(tmp))
    if (n < 5000) throw new Error('Archivo demasiado pequeno')
    const fd = fs.openSync(tmp, 'r')
    const head = Buffer.alloc(4)
    fs.readSync(fd, head, 0, 4, 0)
    fs.closeSync(fd)
    const gzip = head[0] === 0x1f && head[1] === 0x8b
    const xml = head.toString('utf8', 0, 4).startsWith('<?xm') || head.toString('utf8', 0, 4).startsWith('<tv>')
    if (!gzip && !xml) throw new Error('No parece XMLTV')
    fs.renameSync(tmp, path.join(dir, f.archivo))
    return { nombre: f.nombre, url: f.url, archivo: 'epg/' + f.archivo, zona: f.zona, bytes: n, formato: gzip ? 'xml.gz' : 'xml', ok: true, fecha: new Date().toISOString() }
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }) } catch {}
    const previo = fs.existsSync(path.join(dir, f.archivo))
      ? { archivo: 'epg/' + f.archivo, bytes: fs.statSync(path.join(dir, f.archivo)).size, conservado: true }
      : {}
    return { nombre: f.nombre, url: f.url, zona: f.zona, ok: false, error: e.message, fecha: new Date().toISOString(), ...previo }
  }
}

async function run() {
  const resultados = []
  for (const f of FUENTES) resultados.push(await descargar(f))
  const indice = {
    fecha: new Date().toISOString(),
    fuentes: resultados,
    uso: 'Cargar epg/chile.xml.gz o epg/mundo.xml.gz como guia XMLTV en el reproductor (x-tvg-url).'
  }
  fs.writeFileSync(path.join(dir, 'indice.json.tmp'), JSON.stringify(indice, null, 2))
  fs.renameSync(path.join(dir, 'indice.json.tmp'), path.join(dir, 'indice.json'))
  console.log(JSON.stringify(resultados.map(x => ({ nombre: x.nombre, ok: x.ok, bytes: x.bytes, error: x.error }))))
  if (!resultados.some(x => x.ok)) process.exitCode = 1
}

run().catch(e => { console.error(e.message); process.exitCode = 1 })
