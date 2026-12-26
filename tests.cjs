'use strict'
// Pruebas de regresion del generador (sin red). Se ejecutan en cada ronda de Actions.
const assert = require('node:assert')
const g = require('./generador-m3u.cjs')

let n = 0
const ok = (cond, msg) => { assert(cond, msg); n++ }

const m3u = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="Canal13.cl" tvg-logo="https://x/l.png" group-title="General",Canal 13 HD',
  'https://example.com/c13.m3u8',
  '#EXTINF:-1 tvg-name="Pelicula A",Pelicula A (2024)',
  'https://example.com/a.mp4',
  '#EXTINF:-1 group-title="Series",Serie X - S01E02',
  'https://example.com/s.m3u8'
].join('\n')
const items = g.parseM3U(m3u, 'https://raw.example.com/list.m3u')
ok(items.length === 3, 'parse 3 items')
ok(items[0].attrs['tvg-id'] === 'Canal13.cl', 'tvg-id')
ok(items[0].title === 'Canal 13 HD', 'titulo')
ok(items[1].title === 'Pelicula A (2024)', 'titulo 2')

const ep = g.episode('Serie X - S01E02')
ok(ep && ep.name === 'Serie X' && ep.s === 1 && ep.e === 2, 'episode')

ok(g.tipoCandidato({ group: 'Series', url: 'https://x/a.m3u8', title: '' }) === 'series', 'tipo series')
ok(g.tipoCandidato({ group: 'Movies', url: 'https://x/a.m3u8', title: '' }) === 'peliculas', 'tipo movies')
ok(g.tipoCandidato({ group: 'News', url: 'https://x/a.m3u8', title: '' }) === 'tv', 'tipo tv')
ok(g.tipoCandidato({ group: 'General', url: 'https://x/a.mp4', title: '' }) === 'peliculas', 'mp4 peliculas')

ok(g.regionDe('cl') === 'Chile', 'region cl')
ok(g.regionDe('ar') === 'Latinoamérica', 'region ar')
ok(g.regionDe('es') === 'España', 'region es')
ok(g.regionDe('') === 'Internacional', 'region vacia')

const geo = g.inferirGeo('TVN.cl', 'https://iptv-org.github.io/iptv/countries/cl.m3u', '')
ok(geo.code === 'cl' && geo.pais === 'Chile' && geo.region === 'Chile', 'inferir cl')
const geo2 = g.inferirGeo('', 'https://www.m3u.cl/lista/AR.m3u', '')
ok(geo2.code === 'ar' && geo2.pais === 'Argentina', 'inferir m3u.cl')
const geo3 = g.inferirGeo('', 'https://www.tdtchannels.com/lists/tv.m3u8', '')
ok(geo3.code === 'es', 'inferir tdtchannels')

const a = { title: 'B', group: 'X', region: 'Latinoamérica', paisNombre: 'Argentina', first: 1 }
const b = { title: 'A', group: 'X', region: 'Chile', paisNombre: 'Chile', first: 2 }
ok(g.ordenarLive([a, b])[0] === b, 'orden chile primero')

const planes = g.planesSeries({ x: { title: 'Serie Q - S01E01' }, y: { title: 'Serie Q - S01E03' } })
ok(planes.some(p => p.code === 'S01E02'), 'hueco S01E02')


// Prioridad latino/actual
const Y = new Date().getFullYear()
const lat = { title: 'Peli Latina (' + Y + ')', group: 'Películas', pais: 'mx', url: 'https://x/a.mp4' }
const esp = { title: 'Peli doblada español (2005)', group: 'Películas', pais: '', url: 'https://x/b.mp4', idioma: 'es' }
const ing = { title: 'Old Movie (1950)', group: 'Películas', pais: '', url: 'http://x/c.mp4' }
ok(g.anioDe({ title: 'X (2021)' }) === 2021 && g.anioDe({ year: '1999', title: 'X' }) === 1999, 'anioDe')
ok(g.esLatino(lat) && !g.esLatino(ing), 'esLatino')
ok(g.puntaje(lat) > g.puntaje(esp) && g.puntaje(esp) > g.puntaje(ing), 'puntaje latino > español > otro')
const orden = g.ordenarLive([ing, esp, lat].map(x => ({ region: 'Internacional', paisNombre: '', first: 1, ...x })))
ok(orden[0].title === lat.title && orden[2].title === ing.title, 'orden VOD por puntaje')

// Servidor fijado por canal
{
  const H = 3600000, now = Date.now(), base = t => t.toLowerCase()
  const it = (title, url, o) => ({ title, url, ok: now - H, fails: 0, okN: 2, ...o })
  const items = {}
  for (const x of [it('A', 'u1'), it('A', 'u2', { okN: 5 }), it('B', 'u3', { okN: 1 }), it('C', 'u4')]) items[x.url] = x
  const pin = {}
  let r = g.actualizarFijados(pin, items, now, base)
  ok(pin.a === 'u2' && !pin.b && pin.c === 'u4' && r.nuevos === 2, 'fija el mas estable y exige 2 validaciones')
  items.u1.okN = 9
  g.actualizarFijados(pin, items, now, base)
  ok(pin.a === 'u2', 'conserva el fijado aunque aparezca otro con mas aciertos')
  items.u2.fails = 3
  r = g.actualizarFijados(pin, items, now, base)
  ok(pin.a === 'u1' && r.caidos === 1, 'si el fijado cae, pasa a otro vivo')
}

// Titulos con coma dentro de comillas (user-agent) y reparacion de titulos viejos
{
  const l = '#EXTM3U\n#EXTINF:-1 http-user-agent="Mozilla/5.0 (X11; Linux) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0 Safari/537.36" group-title="Kids",Nickelodeon\nhttps://a.com/n.m3u8\n#EXTINF:-1 group-title="Cine, Accion",Peli (2020)\nhttps://a.com/p.m3u8\n'
  const it = g.parseM3U(l, 'https://a.com/')
  ok(it[0].title === 'Nickelodeon' && it[0].group === 'Kids', 'titulo tras user-agent con coma')
  ok(it[1].title === 'Peli (2020)' && it[1].group === 'Cine, Accion', 'coma dentro del grupo entre comillas')
  ok(g.repararTitulo('like Gecko) Chrome/149.0 Safari/537.36" group-title="Kids",Nickelodeon (480p)') === 'Nickelodeon (480p)', 'repara titulo corrupto')
  ok(g.repararTitulo('Canal 13 (720p)') === 'Canal 13 (720p)', 'no toca titulos normales')
}

// Lista de exclusion
ok(g.bloqueado('🎥Asil TV Kino🎥', 'Pelicula', ''), 'bloquea grupo Asil TV')
ok(g.bloqueado('Movies', 'Farz (Qazoq film)', ''), 'bloquea titulo (Qazoq film)')
ok(g.bloqueado('Movies', 'Peli', 'https://raw.githubusercontent.com/uuu916501-star/Asil_TV/main/AsilTV.m3u8'), 'bloquea fuente Asil_TV')
ok(!g.bloqueado('Outdoor', 'AgroBrasil TV [ES]', 'https://iptv-org.github.io/iptv/x.m3u') && !g.bloqueado('Movies', 'Cine.Ar [ES]', ''), 'la regla Asil no bloquea Brasil TV ni canales normales')

ok(g.bloqueado('General', 'القناة', '', 'es'), 'bloquea escritura arabe')
ok(['Al Iraqia Sport', 'Al Araby TV 2', '10812 - i24NEWS Arabic', 'Oman Sports TV', 'MBC Bollywood'].every(t => g.bloqueado('Noticias', t, '', '')), 'bloquea canales arabes escritos en letras latinas')
ok(['Al Rojo Vivo', 'Raices Arabes TV | CL', 'Arabí TV', 'Jarabacoa TV'].every(t => !g.bloqueado('Noticias', t, '', '')), 'no confunde nombres hispanos con arabes')
ok(g.bloqueado('General', 'Canal', '', 'ru') && g.bloqueado('General', 'Canal', '', 'IN'), 'bloquea paises de idioma raro')
ok(!g.bloqueado('General', 'Canal 13', '', 'cl') && !g.bloqueado('General', 'Canal [ES]', '', 'us') && !g.bloqueado('General', 'Canal', '', ''  , '', 'Chile'), 'conserva hispano y marcado como español')

ok(!g.bloqueado('Película', 'Avatar 3 (2025)', 'https://raw.githubusercontent.com/finnexusgroup-cyber/IPTV/main/docs/peliculas.m3u', '', 'https://dl.dropboxusercontent.com/s/x/a.mp4?dl=0', 'Internacional'), 'las peliculas en español de peliculas.m3u pasan el filtro')

ok(!g.bloqueado('News', 'Canal 13', '', 'cl', '', 'Chile') && !g.bloqueado('Sports', 'DW Español', '', '', '', '') && !g.bloqueado('Movies', 'CSI en Español', '', 'us', '', 'Norteamérica') && !g.bloqueado('TV', 'Telemundo Deportes', '', '', '', ''), 'solo español: conserva hispano, Español y marcas')
ok(g.bloqueado('News', 'CNN International', '', 'us', '', 'Norteamérica') && g.bloqueado('General', 'Globo', '', 'br', '', 'Latinoamérica') && g.bloqueado('General', 'Gulli', '', 'fr', '', 'Europa'), 'solo español: bloquea ingles, portugues y frances')

// Mejora automatica del servidor fijado
{
  const H = 3600000, now = Date.now(), base = t => t.toLowerCase()
  const it = (title, url, o) => ({ title, url, ok: now - H, fails: 0, okN: 5, ...o })
  const items = {}
  for (const x of [it('A', 'http://1.2.3.4/a.m3u8', { cors: false }), it('A', 'https://buen.example.com/a.m3u8')]) items[x.url] = x
  const pin = { a: 'http://1.2.3.4/a.m3u8' }
  const r = g.actualizarFijados(pin, items, now, base)
  ok(pin.a === 'https://buen.example.com/a.m3u8' && r.mejoras === 1, 'reemplaza el fijado por uno claramente mejor')
  const r2 = g.actualizarFijados(pin, items, now, base)
  ok(r2.mejoras === 0, 'no cambia si no hay mejora')
}

ok(g.repararTitulo('180 (2026) (2026)') === '180 (2026)' && g.repararTitulo('Peli (2019)') === 'Peli (2019)' && g.repararTitulo('A (2020) (2021)') === 'A (2020) (2021)', 'limpia el año repetido sin tocar otros')
// Estabilizador
{
  const H = 3600000, MIN = 60000, now = Date.now(), base = x => x.toLowerCase()
  const it = (title, url, o) => ({ title, url, ok: now - H, fails: 0, okN: 1, checked: now - H, ...o })
  const items = {}
  const add = x => { items[x.url] = x; return x }
  // A: tuvo fuente buena y ahora caida -> sus dos copias entran a rescate (la sin probar primero)
  const a1 = add(it('A', 'a1', { ok: now - 30 * H, fails: 2, checked: now - 2 * H }))
  const a2 = add(it('A', 'a2', { ok: 0, checked: 0, fails: 0 }))
  // B: titulo vivo con okN bajo -> confirmar; C: fijado hace mas de 30 min -> vigilancia; D: titulo nunca bueno -> no es rescate
  const b1 = add(it('B', 'b1', { okN: 1 }))
  const c1 = add(it('C', 'c1', { okN: 5, checked: now - 40 * MIN }))
  const d1 = add(it('D', 'd1', { ok: 0, fails: 3, checked: now - 2 * H }))
  const plan = g.planEstabilizacion(items, { c: 'c1' }, now, base)
  ok(plan.rescate[0] === a2 && plan.rescate.includes(a1) && !plan.rescate.includes(d1), 'rescate: copias de un titulo que perdio su fuente, sin tocar los nunca buenos')
  ok(plan.vigilancia.includes(c1), 'vigilancia: servidor fijado se repasa a menudo')
  ok(plan.confirmar.includes(b1) && plan.resumen.titulosEnRiesgo === 1, 'confirmar: servidor aun no estable; cuenta titulos en riesgo')
  // estabilidad historica baja la calidad
  const bueno = { ok: 1, fails: 0, tot: 10, bad: 0 }, malo = { ok: 1, fails: 0, tot: 10, bad: 6 }
  ok(g.calidadEnlace(bueno, 'https://x.com/a') > g.calidadEnlace(malo, 'https://x.com/a'), 'un enlace que falla a menudo vale menos')
}

// Titulos objetivo para buscar nuevas copias
{
  const H = 3600000, now = Date.now(), base = x => x.toLowerCase().replace(/\s*\(.*?\)/g, '').trim()
  const it = (title, url, o) => ({ title, url, ok: now - H, fails: 0, okN: 1, ...o })
  const items = {}
  for (const x of [
    it('Avatar 3 (2025)', 'p1', { y: 2025 }), it('Canal Solo', 'c1'),
    it('Canal Doble', 'd1'), it('Canal Doble', 'd2'),
    it('Peli Caida', 'x1', { ok: now - 30 * H, fails: 3 })
  ]) items[x.url] = x
  const tipo = x => (/peli|avatar/i.test(x.title) ? 'peliculas' : 'tv')
  const o = g.titulosObjetivo(items, {}, now, base, tipo, {}, 10)
  ok(o[0].titulo === 'Peli Caida' && o[0].riesgo, 'objetivo: primero el titulo sin fuente viva')
  ok(o.some(x => x.titulo === 'Avatar 3') && o.some(x => x.titulo === 'Canal Solo') && !o.some(x => x.titulo === 'Canal Doble'), 'objetivo: una sola fuente si; dos o mas no')
  ok(o.findIndex(x => x.titulo === 'Avatar 3') < o.findIndex(x => x.titulo === 'Canal Solo'), 'objetivo: peliculas antes que canales')
  ok(g.titulosObjetivo(items, {}, now, base, tipo, { 'peli caida': now - H }, 10).every(x => x.titulo !== 'Peli Caida'), 'objetivo: no repite un titulo buscado hace menos de 24 h')
}

// Reintentos que no se rinden
{
  const now = Date.now(), D = 24 * 3600000
  const state = { feeds: { a: { retirada: true }, b: { retirada: true, retiradaEn: now - 8 * D }, c: { retirada: true, retiradaEn: now - D }, d: { retirada: true, bloqueada: true, retiradaEn: now - 9 * D } } }
  const n = g.revivirFuentes(state, now)
  ok(n === 1 && !state.feeds.b.retirada && state.feeds.a.retiradaEn === now && state.feeds.c.retirada && state.feeds.d.retirada, 'fuente retirada vuelve a los 7 dias; la bloqueada por ti no')
  const items = { u1: { title: 'X', ok: now, fails: 0 }, u2: { title: 'X', ok: now, fails: 0 }, u3: { title: 'Y', ok: now, fails: 0 }, u4: { title: 'Z', ok: now, fails: 3 } }
  const r = g.resumenRespaldo(items, x => x.toLowerCase(), now)
  ok(r.titulosVivos === 2 && r.conRespaldo === 1 && r.unaFuente === 1, 'resumen: titulos con respaldo vs una sola fuente')
}

ok(/\(x\.fails \|\| 0\) > 0 \? 1000/.test(require('node:fs').readFileSync('generador-m3u.cjs', 'utf8')), 'el enlace sano va antes que el que tiene fallos')
// Senuelos
{
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), f = path.join(os.tmpdir(), 'rep-test.json')
  fs.writeFileSync(f, JSON.stringify({ reportes: [{ u: 'http://1.2.3.4:80/play/x/index.m3u8', ok: false, m: 'senuelo' }, { u: 'http://5.6.7.8/a.m3u8', ok: false, m: 'sin-solucion' }, { u: 'http://9.9.9.9/b.m3u8', ok: true, m: 'senuelo' }] }))
  const r = g.senuelosReportados(f)
  ok(r.length === 1 && r[0].includes('1.2.3.4'), 'solo los reportes de senuelo (con ok=false) cuentan')
  ok(g.bloqueado('TV', 'TNT', 'x', 'sv', 'http://181.78.73.153:8000/play/a0at/index.m3u8', ''), 'el enlace senuelo conocido de TNT queda bloqueado')
  ok(!g.bloqueado('TV', 'TNT', 'x', 'sv', 'http://190.60.60.114:8000/play/a02n/index.m3u8', ''), 'otro servidor de TNT no se bloquea')
}
// Validacion sostenida (servidor local simulado)
{
  const http = require('node:http')
  let n1 = 0
  const srv = http.createServer((req, res) => {
    const seg = Buffer.alloc(6000, 1)
    if (req.url.startsWith('/s')) { res.end(seg); return }
    const vivo = req.url === '/vivo.m3u8', congelado = req.url === '/congelado.m3u8'
    const base = vivo ? 100 + n1++ : 100
    const li = [0, 1, 2].map(i => '#EXTINF:2.0,\n/s' + (base + i) + '.ts').join('\n')
    res.setHeader('content-type', 'application/vnd.apple.mpegurl')
    res.end('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:' + base + '\n' + li + '\n')
  })
  srv.listen(0, '127.0.0.1', () => {
  const port = srv.address().port
  Promise.all([
    g.validateHls('http://127.0.0.1:' + port + '/vivo.m3u8', 0, { sostenido: true, esperaMs: 50 }).then(() => true, () => false),
    g.validateHls('http://127.0.0.1:' + port + '/congelado.m3u8', 0, { sostenido: true, esperaMs: 50 }).then(() => true, e => /sostenido/.test(e.message)),
    g.validateHls('http://127.0.0.1:' + port + '/congelado.m3u8', 0, {}).then(() => true, () => false)
  ]).then(r => { srv.close(); ok(r[0], 'sostenido: un vivo que avanza pasa'); ok(r[1], 'sostenido: uno congelado se rechaza'); ok(r[2], 'sin sostenido el congelado pasa (validacion normal)'); console.log('Pruebas sostenido OK') })
  })
}
// Codecs y senuelos
{
  const pk = (pid, pusi, payload) => { const b = Buffer.alloc(188, 0xff); b[0] = 0x47; b[1] = (pusi ? 0x40 : 0) | (pid >> 8); b[2] = pid & 0xff; b[3] = 0x10; b[4] = 0; Buffer.from(payload).copy(b, 5); return b }
  const pat = pk(0, true, [0x00, 0xb0, 0x0d, 0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0x00, 0, 0, 0, 0])
  const pmt = tipos => { const st = []; tipos.forEach((t, i) => st.push(t, 0xe1, 0x01 + i, 0xf0, 0x00)); const sl = 9 + st.length + 4; return pk(0x100, true, [0x02, 0xb0, sl, 0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0xff, 0xf0, 0x00, ...st, 0, 0, 0, 0]) }
  ok(g.codecsTS(Buffer.concat([pat, pmt([0x1b, 0x0f])])).h264 === true, 'codec: H.264 + AAC se reconoce')
  ok(g.codecsTS(Buffer.concat([pat, pmt([0x02, 0x03])])).video === 'mpeg2v', 'codec: MPEG-2 se detecta (el navegador no lo muestra)')
  ok(g.codecsTS(Buffer.concat([pat, pmt([0x0f])])).video === null, 'codec: solo audio se detecta')
  ok(g.codecsTS(Buffer.concat([pat, pmt([0x24, 0x0f])])).hevc === true, 'codec: HEVC se detecta')
  ok(g.codecsTS(Buffer.from('hola')) === null, 'codec: lo que no es TS devuelve null')
  ok(g.codecsTS(Buffer.concat([pat, pmt([0x1b, 0x0f])])).aac === true && g.codecsTS(Buffer.concat([pat, pmt([0x1b, 0x03])])).aac === false, 'codec: distingue audio AAC de MPEG-1')
  ok(g.codecsTS(Buffer.concat([Buffer.alloc(77, 0x11), pat, pmt([0x02, 0x03])])).video === 'mpeg2v', 'codec: lee un flujo que empieza a mitad de paquete')
  const now = Date.now(), items = {}
  const nombres = ['Todo Noticias', 'A24 senal', 'El Trece', 'TV Publica', 'RCN senal', 'Canal Futbol']
  nombres.forEach((n, i) => { items['u' + i] = { title: n, ok: now, fails: 0, okN: 2, huella: 'ts2.x.com/videos/magma_playstore/_#.ts' } })
  items.legit1 = { title: 'Canal Real', ok: now, fails: 0, huella: 'cdn.y.com/real/#.ts' }
  items.dup1 = { title: 'ESPN', ok: now, fails: 0, huella: 'cdn.z.com/espn/#.ts' }
  items.dup2 = { title: 'ESPN HD', ok: now, fails: 0, huella: 'cdn.z.com/espn/#.ts' }
  const st = {}
  const m = g.detectarSenuelos(items, st, x => x.toLowerCase().replace(/[^a-z]/g, ''), now)
  ok(m === 6 && items.u0.ok === 0 && items.u0.motivo === 'senuelo' && items.legit1.ok === now && items.dup1.ok === now, 'senuelo: 6 canales distintos con el mismo video se marcan; un canal repetido 2 veces no')
  ok(g.huellaSegmento('http://ts2.x.com/videos/magma_playstore/_975354.ts?fr') === 'ts2.x.com/videos/magma_playstore/_#.ts', 'huella: sin numeros ni query')
}
{
  const f = g.REGIONALES.find(x => x.url.endsWith('/EC.m3u'))
  const canal = { title:'Canela TV', group:'TV', attrs:{}, url:'https://a.example/live' }
  ok(g.candidatoDeLista(canal,f)?.pais === 'ec', 'Inferir país antes del filtro de idioma')
  ok(g.inferirGeo('', 'https://raw.githubusercontent.com/iptv-org/iptv/master/streams/cl.m3u','TV').code === 'cl', 'Lista chilena por país')
  const a = 'https://a.example/2', b = 'https://b.example/1', c = 'https://b.example/2', d = 'https://d.example/1'
  const alt = g.diversificar(canal.url,[canal.url,a,b,b,c,d],u => u===c ? 5 : 1)
  ok(alt.join() === [c,d,a,b].join(), 'Priorizar hosts distintos, sin repetir el principal ni duplicar enlaces')
  ok(g.diversificar(a,Array.from({length:15},(_,i)=>b+i),()=>1).length===10,'Máximo diez respaldos')
}
// Poda del estado
{
  const now = Date.now(), D = 24 * 3600000, items = {
    muerto: { fails: 9, ok: now - 30 * D, checked: now - 20 * D },
    reciente: { fails: 9, ok: now - 2 * D, checked: now - 1 * D },
    vivo: { fails: 0, ok: now, checked: now },
    nunca: { fails: 4, ok: 0, checked: now }
  }
  const q1 = g.podarItems(items, now, 1000)
  ok(q1 === 1 && !items.muerto && items.reciente && items.vivo && items.nunca, 'poda: solo los muertos de 14+ dias; con holgura no toca los demas')
  const q2 = g.podarItems(items, now, 3)
  ok(q2 === 1 && !items.nunca && items.vivo && items.reciente, 'poda: cerca del tope tambien quita los que nunca funcionaron')
}
// Estabilizador: peliculas por anio de mas nuevo a mas viejo
{
  const now = Date.now(), H = 3600000, base = x => String(x).toLowerCase()
  const mk = (t, y) => ({ title: t, year: y, ok: now - 2 * H, fails: 0, okN: 1, checked: now - 3 * H })
  const items = { a: mk('Vieja', 2019), b: mk('Nueva', 2026), c: mk('Media', 2023) }
  const plan = g.planEstabilizacion(items, {}, now, base, { anioFn: x => x.year })
  ok(plan.confirmar.map(x => x.title).join() === 'Nueva,Media,Vieja', 'estabilizador: peliculas del anio nuevo al viejo')
}
// IDR: deteccion de flujos que el navegador no decodifica
{
  const G2 = require('./generador-m3u.cjs')
  const nal = (t, n) => Buffer.concat(Array.from({ length: n }, () => Buffer.from([0, 0, 1, t, 0xaa, 0xbb, 0xcc])))
  const conIdr = Buffer.concat([nal(0x65, 3), nal(0x41, 100)])
  const sinIdr = Buffer.concat([nal(0x06, 80), nal(0x41, 100)])
  ok(!G2.idrTS(conIdr).sinIdr && G2.idrTS(conIdr).idr === 3, 'idr: un segmento con cuadros IDR es valido')
  ok(G2.idrTS(sinIdr).sinIdr, 'idr: un segmento con 100 cuadros y sin IDR se marca')
  ok(!G2.idrTS(nal(0x41, 20)).sinIdr, 'idr: un fragmento corto no se marca (poca evidencia)')
  // TS real: un falso IDR dentro del audio no cuenta; solo el PID de video
  const pk = (pid, pusi, payload) => { const b = Buffer.alloc(188, 0xff); b[0] = 0x47; b[1] = (pusi ? 0x40 : 0) | (pid >> 8); b[2] = pid & 0xff; b[3] = 0x10; payload.copy(b, 4); return b }
  const pat = pk(0, 1, Buffer.from([0, 0, 0xb0, 0x0d, 0, 1, 0xc1, 0, 0, 0, 1, 0xe0, 0x20, 0, 0, 0, 0]))
  const pmt = pk(0x20, 1, Buffer.from([0, 2, 0xb0, 0x17, 0, 1, 0xc1, 0, 0, 0xe1, 0, 0xf0, 0, 0x1b, 0xe1, 0, 0xf0, 0, 0x0f, 0xe1, 0x01, 0xf0, 0, 0, 0, 0, 0]))
  const falsoAudio = pk(0x101, 0, Buffer.from([0, 0, 1, 0x65, 1, 2, 3]))
  const videoP = []
  for (let k = 0; k < 70; k++) videoP.push(pk(0x100, k === 0, Buffer.concat([Buffer.from([0, 0, 1, 0x41, 9, 9, 9]), Buffer.alloc(100, 7)])))
  const ts = Buffer.concat([pat, pmt, falsoAudio, ...videoP])
  ok(G2.idrTS(ts).idr === 0 && G2.idrTS(ts).sinIdr, 'idr: un falso IDR en el audio no cuenta (solo el PID de video)')
  const tsConIdr = Buffer.concat([pat, pmt, pk(0x100, 1, Buffer.from([0, 0, 1, 0x65, 1, 2, 3])), ...videoP])
  ok(G2.idrTS(tsConIdr).idr === 1 && !G2.idrTS(tsConIdr).sinIdr, 'idr: un IDR en el PID de video si cuenta')
}
// Canales: identidad y respaldos
{
  const K = require('./canales.cjs'), t0 = Date.now(), H = 3600000
  const base = t => String(t || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\b(hd|sd|opc\.?\s*\d+|chile)\b/g, ' ').replace(/[^a-z0-9]/g, '')
  ok(K.claveCanal('CL | TNT Sports', base) === K.claveCanal('TNT Sports (Opc. 2)', base), 'canales: el prefijo de pais no separa el mismo canal')
  ok(K.claveCanal('UK | Sky Sports', base) !== K.claveCanal('ES | Sky Sports', base), 'canales: un prefijo no hispano no se une con el espanol')
  ok(new Set(['TV Peru', 'TV Chile', 'TV+'].map(t => K.claveCanal(t, require('./generador-m3u.cjs').baseTitulo))).size === 3 && K.claveCanal('TV Perú (720p)', require('./generador-m3u.cjs').baseTitulo) === K.claveCanal('TV Peru', require('./generador-m3u.cjs').baseTitulo), 'canales: TV Peru, TV Chile y TV+ son canales distintos')
  ok(['ARG | Telefe', 'Telefe ᴿᴬᵂ', 'AR: Telefe HD', 'Telefe | AR', 'Telefe 🇦🇷 (Op. 4)'].every(t => K.claveCanal(t, require('./generador-m3u.cjs').baseTitulo) === 'telefe'), 'canales: los adornos de las listas no separan el mismo canal')
  { const x = (title, id, pais) => ({ title, tvg: { id: id || '' }, pais: pais || '', ok: 1 }), f = y => K.claveCanal(y.title, require('./generador-m3u.cjs').baseTitulo)
    const l = [x('TVN', 'TVN.cl@SD', 'cl'), x('TVN HD', 'TVN.cl@SD', 'cl'), x('TVN (Dominican Republic)', 'TVN.do@HD', 'do'), x('ESPN 2 🇦🇷'), x('ESPN 2 | CL'), x('UCV TV', 'ucvtv.cl'), x('UCV Televisión', 'ucvtv.cl'), x('Canal Sur Andalucia', 'canalsur.es'), x('Canal Sur 2', 'canalsur.es')]
    const ctx = K.contexto(l, f, () => true), k = y => K.aplicarContexto(f(y), y, ctx)
    ok(k(l[0]) === k(l[1]) && k(l[0]) !== k(l[2]), 'canales: TVN de Chile no usa de respaldo a TVN de Dominicana')
    ok(k(x('TVN')) === k(l[0]), 'canales: sin pais, un homonimo va con el mas comun')
    ok(k(l[3]) === k(l[4]), 'canales: una marca internacional si se respalda entre paises')
    ok(k(l[5]) === k(l[6]) && k(l[7]) !== k(l[8]), 'canales: el identificador une nombres parecidos, no numeros distintos')
    const loc = K.locales([x('Radio Chiloé', 'RadioChiloe.cl@SD', 'cl')], f)
    ok(K.reconocerPais(x('Radio Chiloe'), '', loc, f) === 'cl' && K.reconocerPais(x('Radio Chiloe'), 'Italy', loc, f) === '' && K.reconocerPais(x('Radio Chiloe', '', 'it'), '', loc, f) === '', 'canales: una copia sin pais de un canal local se reconoce, salvo que diga otro pais')
    ok(K.reconocerPais(x('Hechos'), 'ECUADOR', loc, f) === 'ec' && K.reconocerPais(x('News 18'), 'Hindi', loc, f) === '' && K.reconocerPais(x('AR:Alhiwar News'), 'NEWS HD', loc, f) === '' && K.reconocerPais(x('AR: Cronica'), 'Argentina', loc, f) === 'ar', 'canales: "AR:" puede ser arabe; el grupo con nombre de pais hispano sirve de prueba')
  }
  { const a = { e: 1, checked: 5 }, b = { e: 0 }, c = { e: 1 }, d = { e: 2 }, r = K.elegirValidacion([a, b, c, d], x => x.e, 2, 3)
    ok(r.length === 3 && r[0] === c && r[1] === d && r[2] === a, 'respaldos: la reserva prueba primero lo nunca probado y nadie sale dos veces') }
  ok(K.claveCanal('TNT Sports Premium', base) !== K.claveCanal('TNT Sports', base), 'canales: Premium es otro canal')
  const g = [
    { url: 'http://a.com/1', ok: t0, fails: 0 }, { url: 'http://b.com/1', ok: t0 - 2 * H, fails: 3 }, { url: 'http://c.com/1', ok: t0 - 30 * H, fails: 4 },
    { url: 'http://d.com/1', ok: t0, fails: 0 }, { url: 'http://d.com/2', ok: t0, fails: 0 }, { url: 'http://principal.com/1', ok: t0, fails: 0 }
  ]
  const r = K.respaldos('http://principal.com/1', g, () => 0, t0)
  ok(r.length === 4 && !r.includes('http://principal.com/1') && !r.includes('http://c.com/1'), 'canales: respaldos sin la principal ni los muertos hace mas de 12 h')
  ok(r.indexOf('http://a.com/1') < r.indexOf('http://b.com/1') && r[2] === 'http://b.com/1' && r[3] === 'http://d.com/2', 'canales: sanos primero, servidores distintos antes que repetidos')
  const s = K.resumen([{ alt: [] }, { alt: ['x'] }, { alt: ['x', 'y', 'z'] }])
  ok(s.total === 3 && s.sinRespaldo === 1 && s.unRespaldo === 1 && s.respaldoMedio === 1.33, 'canales: resumen de cobertura')
}
// Cerebro: aprendizaje de busquedas, autoajuste, caidas y prediccion
{
  const C = require('./cerebro.cjs'), t0 = Date.now()
  const reg = {}
  C.registrar(reg, 'buena', 6, t0); C.registrar(reg, 'buena', 5, t0); C.registrar(reg, 'mala', 0, t0); C.registrar(reg, 'mala', 0, t0)
  ok(C.elegir(['mala', 'buena', 'nueva'], reg, 2, t0, () => 0.99, 0.25).join() === 'nueva,buena', 'cerebro: prueba lo nuevo y repite lo que rinde')
  ok(C.elegir(['mala', 'buena', 'nueva'], reg, 3, t0, () => 0.99, 0.25).length === 3, 'cerebro: no repite consultas')
  const m = C.nuevaMemoria()
  const o1 = C.pensar(m, { ahora: t0, ronda: 1, validos: 7000, comprobados: 2000, duracionSeg: 700, errores: [], rechazos: {}, fuentesNuevas: 1 })
  ok(m.carga === 0.9 && o1.decisionesAhora.length === 1, 'cerebro: ronda lenta baja la carga un 10 %')
  const o2 = C.pensar(m, { ahora: t0 + 6e5, ronda: 2, validos: 7000, comprobados: 2000, duracionSeg: 300, errores: [], rechazos: {}, fuentesNuevas: 1 })
  ok(m.carga === 0.99, 'cerebro: ronda rapida sin limites sube la carga')
  C.pensar(m, { ahora: t0 + 12e5, ronda: 3, validos: 7000, comprobados: 2000, duracionSeg: 400, errores: ['GitHub code: limite', 'GitHub servidores: limite', 'Codeberg: HTTP 429'], rechazos: {}, fuentesNuevas: 0 })
  ok(m.busqueda === 0.75, 'cerebro: limites de GitHub reducen las consultas')
  { const q = C.memoria({}); q.busqueda = 0.4; q.carga = 0.8; C.pensar(q, { ahora: t0, ronda: 9, validos: 7000, comprobados: 1600, duracionSeg: 380, errores: ['Seed https://x: HTTP 403', 'gitlab limite', 'Gitea: HTTP 429'], rechazos: {}, fuentesNuevas: 0 }); ok(q.busqueda > 0.4 && q.carga > 0.8, 'cerebro: los sitios que siempre rechazan no frenan la carga ni la busqueda') }
  for (let i = 4; i < 9; i++) C.pensar(m, { ahora: t0 + i * 6e5, ronda: i, validos: 7000, comprobados: 2000, duracionSeg: 400, errores: [], rechazos: {}, fuentesNuevas: 1 })
  const caida = C.pensar(m, { ahora: t0 + 9e6, ronda: 20, validos: 5000, comprobados: 2000, duracionSeg: 400, errores: [], rechazos: {}, fuentesNuevas: 1 })
  ok(caida.diagnostico.some(d => d.nivel === 'alto' && /Caída/.test(d.texto)) && m.carga === 1, 'cerebro: detecta la caida y vuelve a carga normal')
  const mv = C.nuevaMemoria(); mv.carga = 0.5
  C.pensar(mv, { ahora: t0, ronda: 1, validos: 7000, comprobados: 2000, duracionSeg: 400, errores: [], rechazos: {}, fuentesNuevas: 1 })
  ok(mv.carga >= 0.8, 'cerebro: una carga vieja bajo el minimo se corrige')
  const mr = C.nuevaMemoria(); mr.carga = 0.8
  C.pensar(mr, { ahora: t0, ronda: 1, validos: 7000, comprobados: 2000, duracionSeg: 450, errores: [], rechazos: {}, fuentesNuevas: 1 })
  ok(mr.carga === 0.84, 'cerebro: ronda moderada sin limites recupera la carga')
  const Co = require('./corto.cjs').armar([{ t: 'A', u: 'u1', cat: 'Chile', a: ['r1', 'r2'], g: 'x', n: 5 }, { t: 'B', u: 'u2', cat: 'Noticias', l: 'l.png', d: 1 }, { t: 'C', u: 'u3', cat: 'Chile' }])
  ok(Co.corto.n === 3 && Co.corto.cats.join() === 'Chile,Noticias' && Co.corto.items[2].k === 0 && !('a' in Co.corto.items[0]) && !('g' in Co.corto.items[0]) && Co.corto.items[1].d === 1, 'corto: catalogo liviano sin respaldos ni campos pesados')
  ok(Object.keys(Co.respaldos).join() === '0' && Co.respaldos[0].length === 2, 'corto: los respaldos van aparte y solo de quien los tiene')
  const Nu = require('./nucleo.cjs').armar({ informe: { ronda: 7, validos: 100, duracionSeg: 700, canales: { total: 10, sinRespaldo: 8, conRespaldo: 2, sinIdr: 3 }, fases: { validar: 400 }, cerebro: { diagnostico: [{ nivel: 'medio', texto: 'lento' }, { nivel: 'ok', texto: 'bien' }] } }, corto: Co.corto, respaldos: Co.respaldos, ahora: 0 })
  ok(Nu.catalogo.rev.length === 12 && Nu.sync.revisarCadaMin === 14 && Nu.reproduccion.reintentoSeg.length === 6, 'nucleo: revision, cadencia de sincronizacion y reglas de reproduccion')
  ok(Nu.reproduccion.mecanismos.length === 3 && Nu.reproduccion.mecanismos[0].id === 'media3' && Nu.reproduccion.cambiarSiFalla === true, 'nucleo: mecanismos de reproduccion con orden y cambio si falla')
  const Rm = require('./retro.cjs')
  ok(Rm.sanear({ u: 'http://a.io/x', e: 'ok', m: 'media3' }, 1e12).m === 'media3' && Rm.sanear({ u: 'http://a.io/x', e: 'ok', m: 'otro' }, 1e12).m === undefined, 'retro: acepta mecanismo conocido y descarta el desconocido')
  const Mm = require('./retro.cjs').mejorMecanismo
  ok(Mm(null, 0) === null && Mm({ webview: { ok: 3, mal: 0 }, media3: { ok: 1, mal: 0 } }, 0) === 'media3', 'mecanismo: sin datos null; entre los que funcionan gana el de mayor calidad')
  ok(Mm({ media3: { ok: 1, mal: 3 }, webview: { ok: 2, mal: 0 } }, 0) === 'webview' && Mm({ webview: { ok: 5, mal: 0 } }, 1) === null, 'mecanismo: el que falla baja; webview no vale para canales sin IDR')
  ok(Mm({ media3: { ok: 0, mal: 3 }, vlc: { ok: 0, mal: 1 } }, 1) === 'vlc', 'mecanismo: si ninguno tiene exito se evita el que falla de verdad')
  const Rq = require('./retro.cjs')
  ok(Rq.sanear({ u: 'http://a.io/x', e: 'ok', ms: 1800 }, 1e12).ms === 1800 && Rq.sanear({ u: 'http://a.io/x', e: 'falla', ms: 1800 }, 1e12).ms === undefined && Rq.sanear({ u: 'http://a.io/x', e: 'ok', ms: 9e9 }, 1e12).ms === undefined, 'retro: tiempo al primer cuadro solo en ok y dentro de rango')
  { const it = { 'http://a.io/x': {} }, tx = [1000, 3000, 2000].map((ms, i) => JSON.stringify({ t: 1e12 - i, u: 'http://a.io/x', e: 'ok', m: 'media3', ms })).join('\n'); const rr = Rq.aplicar(it, Rq.parsear(tx, 1e12)); ok(rr.primerCuadroP50 === 2000 && rr.primerCuadroP95 === 3000 && rr.exitoPct === 100, 'retro: percentiles del primer cuadro y exito') }
  { const Cx = require('./corto.cjs').armar([{ t: 'Mi Peli (2020)', u: 'http://a/p.mp4', f: 'mp4', y: 2020, g: 'Movies', cat: 'Años 2020' }, { t: 'Serie - T1 E2', u: 'http://a/s.mp4', f: 'mp4', g: 'Series', cat: 'Más series' }, { t: 'Canal 24h', u: 'http://a/v.m3u8', f: 'hls', g: 'TV', cat: 'Chile' }]).corto.items; ok(Cx[0].tp === 'p' && Cx[1].tp === 's' && Cx[2].tp === undefined, 'corto: tipo p/s/vivo decidido en el servidor') }
  { const Cs = require('./categorias.cjs'); const si = t => Cs.serieInfo({ t }); ok(si('Bumpy - T1 E2').n === 'Bumpy' && si('Bumpy - T1 E2').e === 2 && si('Coraje el Perro Cobarde 2x13 La torre').t === 2 && si('Chespirito: Sin querer queriendo cap 7 (2025)').n === 'Chespirito: Sin querer queriendo' && si('Serie S03E10').t === 3 && si('Una Peli') === null, 'serieInfo: separa nombre, temporada y capitulo en los formatos del catalogo'); ok(Cs.tipo({ t: 'New Delhi TV 24x7 India EN', f: 'hls', g: 'News' }) === 'vivo', 'tipo: 24x7 es un canal continuo, no una serie') }
  { const It = [1, 2, 3, 4].map(n => ({ t: 'Aventura con Tintin ' + 'x'.repeat(n), u: 'http://a/t' + n + '.mp4', f: 'mp4', g: 'Las aventuras de Tintin', cat: 'Infantil' })).concat([{ t: 'Una Peli', u: 'http://a/p.mp4', f: 'mp4', g: 'ACCION', cat: 'Más películas' }]); const Cg = require('./corto.cjs').armar(It).corto.items; ok(Cg.slice(0, 4).every(x => x.tp === 's' && x.sn === 'Las aventuras de Tintin') && Cg[3].se === 4 && Cg[4].tp === undefined, 'series sin numero en el titulo se agrupan por nombre de grupo (4 o mas); una peli suelta no') }
  { const An = require('./anios.cjs'); ok(An.elegirAnio({ d: [{ l: 'El Padrino', y: 1972, qid: 'movie' }] }, 'El Padrino') === 1972 && An.elegirAnio({ d: [{ l: 'Dune', y: 1984, qid: 'movie' }, { l: 'Dune', y: 2021, qid: 'movie' }] }, 'Dune') === 0 && An.elegirAnio({ d: [{ l: 'Otra Cosa Distinta', y: 2000, qid: 'movie' }] }, 'El Padrino') === 0, 'anios: acepta titulo casi identico, rechaza ambiguo y distinto')
    const cache = {}, datos = [{ t: 'El Padrino', f: 'mp4', g: 'Drama' }, { t: 'Otra (1999)', y: 1999, f: 'mp4', g: 'Drama' }]
    An.completar(datos, cache, { tipoFn: () => 'pelicula', fetchJson: async () => ({ d: [{ l: 'El Padrino', y: 1972, qid: 'movie' }] }), pausa: 0 }).then(info => ok(datos[0].y === 1972 && info.hallados === 1 && info.aplicados === 1 && datos[1].y === 1999, 'anios: completa el año faltante y respeta el que ya existe'))
    { const c2 = { 'el padrino': { y: 1999, t: Date.now() } }, d2 = [{ t: 'El Padrino (1972)', y: 1972, f: 'mp4' }, { t: 'El Padrino', f: 'mp4' }]; An.completar(d2, c2, { tipoFn: () => 'pelicula', fetchJson: async () => ({ d: [] }), pausa: 0 }).then(i => ok(i.corregidos === 1 && !d2[1].y && c2['el padrino'].amb, 'anios: descarta el cache si el titulo aparece con otro año y queda ambiguo')) }
    const Id = require('./identidad.cjs'); const its = [{ sn: 'CHAINSAW MAN' }, { sn: 'Chainsaw Man' }, { sn: 'Chainsaw Man' }, { sn: 'Pucca' }, { sn: 'Pucca - Temporada 1' }, { sn: '17 Serial Experiments Lain Latino' }, { sn: 'Chernobyl T1' }]; Id.unificar(its)
    ok(its[0].sn === 'Chainsaw Man' && its[3].sn === its[4].sn && its[5].sn === 'Serial Experiments Lain' && its[6].sn === 'Chernobyl', 'identidad: une mayusculas, prefijos de tema y nombres con prefijo comun') }
  ok(Nu.motores.length === 12 && Nu.motores.some(m => m.id === 'buscador') && Nu.motores.some(m => m.id === 'portadas') && Nu.motores.find(m => m.id === 'respaldos').estado === 'aviso' && Nu.diagnostico.alertas.join() === 'lento', 'nucleo: estado de los motores y alertas del cerebro')
  { const Rv = require('./revision.cjs'), H = 3600000; let r = Rv.decidir(null, 'A', null, 0, 0)
    ok(r.accion === 'promover' && r.est.estable.rev === 'A', 'revision: la primera revision queda como estable')
    r = Rv.decidir(r.est, 'B', null, 0, H); ok(r.accion === 'mantener', 'revision: sin datos de apps no se juzga')
    r = Rv.decidir(r.est, 'B', 70, 100, 2 * H); ok(r.accion === 'vigilar' && r.est.malas === 1, 'revision: una caida se vigila')
    r = Rv.decidir(r.est, 'C', 65, 100, 3 * H); ok(r.accion === 'revertir' && r.est.revirtiendo, 'revision: dos caidas seguidas revierten')
    r = Rv.decidir(r.est, 'D', 95, 100, 4 * H); ok(r.accion === 'liberar' && !r.est.revirtiendo, 'revision: al recuperarse se libera')
    r = Rv.decidir(r.est, 'E', 96, 100, 8 * H); ok(r.accion === 'promover' && r.est.estable.rev === 'E', 'revision: una revision buena pasa a estable pasadas 6 h')
    const Rt2 = require('./retro.cjs'), ahora = Date.now(), tx = [{ t: ahora, u: 'http://ejemplo.cl/canal1', e: 'abre', ms: 1500 }, { t: ahora, u: 'http://ejemplo.cl/canal1', e: 'abre', ms: 2500 }, { t: ahora, u: 'http://ejemplo.cl/canal1', e: 'ok', m: 'media3', ms: 900 }].map(x => JSON.stringify(Rt2.sanear(x, ahora))).join('\n')
    const ap = Rt2.aplicar({ 'http://ejemplo.cl/canal1': { u: 'http://ejemplo.cl/canal1' } }, Rt2.parsear(tx, ahora))
    ok(ap.aperturaP50 === 2500 && ap.aperturas === 2 && ap.eventos === 1 && Rt2.sanear({ t: ahora, u: 'http://ejemplo.cl/canal1', e: 'abre' }, ahora) === null, 'retro: eventos abre dan la apertura sin contarse como reproduccion') }
  { const Cn = require('./canales.cjs'); const lejos = Cn.intensidadRespaldos(0.16, 0.8, 4), cerca = Cn.intensidadRespaldos(0.78, 0.8, 4), listo = Cn.intensidadRespaldos(0.9, 0.8, 4)
    ok(lejos.n === 9 && lejos.cadaMin === 5 && cerca.n < lejos.n && cerca.cadaMin === 18 && listo.n === 4 && listo.cadaMin === 30, 'respaldos: busca mas y mas seguido mientras la cobertura este lejos de la meta, con tope de 9') }
  { const Cn2 = require('./canales.cjs'); ok(Cn2.cuotaRespaldo(0.16, 0.8, 1000) === 400 && Cn2.cuotaRespaldo(0.7, 0.8, 1000) === 80 && Cn2.cuotaRespaldo(0.9, 0.8, 1000) === 0, 'respaldos: la validacion reserva hasta 40 % para canales con una sola copia segun la cobertura') }
  { const L = require('./limites.cjs'), H = 3600000, ahora = 1e12, r = {}
    ok(L.fuenteDe('https://api.github.com/search/code?q=x') === 'github-codigo' && L.fuenteDe('https://gitlab.com/api/v4/projects') === 'gitlab' && L.fuenteDe('https://raw.githubusercontent.com/a/b') === null, 'limites: cada fuente tiene su propio cupo')
    ok(L.esLimite({ status: 429 }) && L.esLimite({ status: 403, restantes: 0 }) && !L.esLimite({ status: 403 }) && !L.esLimite({ status: 404 }), 'limites: un 403 normal no cuenta como limite')
    ok(L.libre(r, 'gitlab', ahora), 'limites: sin registro la fuente esta libre')
    const h1 = L.limite(r, 'gitlab', ahora, { retryAfter: 60 }); ok(h1 === ahora + 65000 && !L.libre(r, 'gitlab', ahora + 1000) && L.libre(r, 'gitlab', h1) && L.libre(r, 'github', ahora), 'limites: espera la hora que informa la fuente y las demas siguen libres')
    const h2 = L.limite(r, 'gitea', ahora, null), h3 = L.limite(r, 'gitea', ahora, null); ok(h2 === ahora + 10 * 60000 + 5000 && h3 === ahora + 20 * 60000 + 5000, 'limites: sin hora informada espera 10, 20, 40 min')
    ok(r.gitlab.ritmo < 1 && (L.exito(r, 'gitlab', ahora), r.gitlab.seguidos === 0), 'limites: un limite baja el ritmo y un exito reinicia la cuenta')
    ok(L.necesidad(0.16, 0.8) === 2.5 && L.necesidad(0.9, 0.8) === 1 && L.consultas(4, 2.5, {}, 'x', 12) === 10 && L.consultas(4, 1, { x: { ritmo: 0.25 } }, 'x') === 1, 'limites: la necesidad amplia la busqueda y el ritmo propio la frena')
    ok(L.resumen(r, ahora).find(f => f.fuente === 'gitea').estado === 'espera', 'limites: el resumen muestra quien espera') }
  { const Ti = require('./titulos.cjs')
    ok(Ti.limpiar('EnerGeek (1080p) [Geo-blocked]', 'v', 0) === 'EnerGeek' && Ti.limpiar('Atacama Noticias (720p) [Not 24/7]', 'v', 0) === 'Atacama Noticias' && Ti.limpiar('Animal Planet 🌎 (Op. 1)', 'v', 0) === 'Animal Planet' && Ti.limpiar('CNN Chile Opc 4', 'v', 0) === 'CNN Chile' && Ti.limpiar('CNN Español (Opc-4)', 'v', 0) === 'CNN Español' && Ti.limpiar('PalMundo FM (fonte 2)', 'v', 0) === 'PalMundo FM' && Ti.limpiar('LAT | ESPN 4', 'v', 0) === 'LAT | ESPN 4' && Ti.limpiar('Canal Latino 54', 'v', 0) === 'Canal Latino 54', 'titulos: en vivo sin calidad, opcion, geo-blocked ni fuente, y sin tocar numeros ni nombres reales')
    ok(Ti.limpiar('Una historia de derry (2026) sub español', 'p', 2026) === 'Una historia de derry' && Ti.limpiar('Dragon Ball Z:El poder invencible (1993) latino infantil', 'p', 1993) === 'Dragon Ball Z:El poder invencible' && Ti.limpiar('La boda sangrienta 2 HD (2026) latino', 'p', 2026) === 'La boda sangrienta 2' && Ti.limpiar('Oh Mi Diosa Capitulo 1 Full HD Espa ol Latino', 's', 0) === 'Oh Mi Diosa Capitulo 1' && Ti.limpiar('Noche de Terror', 'p', 0) === 'Noche de Terror' && Ti.limpiar('Sub-zero', 'p', 0) === 'Sub-zero', 'titulos: peliculas sin colas de idioma, calidad ni genero (el genero solo si hay año antes)')
    ok(Ti.limpiar('El Padrino (1972) [Dual] 1080p.mkv', 'p', 1972) === 'El Padrino' && Ti.limpiar('S01E26_-_Quizás_soñar.mkv', 's', 0) === 'S01E26 - Quizás soñar' && Ti.limpiar('CL | TNT Sports Premium [HD]', 'v', 0) === 'CL | TNT Sports Premium' && Ti.limpiar('Dune (2021)', 'p', 0) === 'Dune (2021)' && Ti.limpiar('[HD]', 'p', 0) === '[HD]' && Ti.limpiar('KIDS | Disney Jr.', 'v', 0) === 'KIDS | Disney Jr.', 'titulos: limpia extension, etiquetas, calidad y año repetido sin vaciar el titulo')
    const An2 = require('./anios.cjs'); ok(An2.elegirAnio({ d: [{ l: 'Bumpy', y: 2019, qid: 'tvSeries' }] }, 'Bumpy', ['tvSeries', 'tvMiniSeries']) === 2019 && An2.elegirAnio({ d: [{ l: 'Bumpy', y: 2019, qid: 'tvSeries' }] }, 'Bumpy') === 0, 'anios: una serie solo se acepta como serie y una pelicula solo como pelicula')
    const ds = [{ t: 'Bumpy - T1 E1', f: 'mp4', g: 'Infantil' }, { t: 'Bumpy - T1 E2', f: 'mp4', g: 'Infantil' }]; const cs = {}
    An2.completar(ds, cs, { tipoFn: () => 'serie', serieFn: x => 'Bumpy', fetchJson: async () => ({ d: [{ l: 'Bumpy', y: 2019, qid: 'tvSeries' }] }), pausa: 0 }).then(i => ok(ds[0].sy === 2019 && ds[1].sy === 2019 && i.series === 2 && !ds[0].y, 'anios: el año de estreno de la serie se aplica a todos sus capitulos (sy)'))
    const Cz = require('./corto.cjs').armar([{ t: 'Dune (2021) [Dual].mkv', u: 'http://a/d.mp4', f: 'mp4', g: 'Accion', y: 2021, cat: 'Estrenos' }]).corto; ok(Cz.items[0].t === 'Dune' && Cz.tl === 1, 'corto: muestra el titulo limpio y cuenta cuantos limpio') }
  ok(Nu.metricas && Nu.metricas.metas.exitoPct === 98 && Nu.metricas.exitoPct === null, 'nucleo: 4 metricas con metas; sin datos de apps quedan en null')
  ok(Nu.familias.length === 6 && Nu.motores.every(m => m.familia) && Nu.familias.find(f => f.id === 'enriquecimiento').motores.slice().sort().join() === 'anios,portadas' && Nu.familias.find(f => f.id === 'fuentes').estado === 'aviso', 'nucleo: motores agrupados en 6 familias con estado')
  const Rt = require('./retro.cjs'), TR = 1e12
  ok(Rt.sanear({ u: 'http://x.io/a.m3u8', e: 'falla', t: TR }, TR) && !Rt.sanear({ u: 'javascript:x', e: 'falla' }, TR) && !Rt.sanear({ u: 'http://x.io/a', e: 'raro' }, TR), 'retro: solo acepta eventos validos')
  const txt = [{ t: TR - 1000, u: 'http://a/1', e: 'falla' }, { t: TR - 900, u: 'http://a/1', e: 'estanca' }, { t: TR - 800, u: 'http://a/2', e: 'ok' }, { t: TR - 9e8, u: 'http://a/3', e: 'falla' }].map(e => JSON.stringify(e)).join('\n')
  const its = { 'http://a/1': { url: 'http://a/1' }, 'http://a/2': { url: 'http://a/2' }, 'http://a/9': { url: 'http://a/9', appFalla: 1, appMal: 3 } }
  const rs = Rt.aplicar(its, Rt.parsear(txt, TR))
  ok(its['http://a/1'].appFalla === 1 && !its['http://a/2'].appFalla && !its['http://a/9'].appFalla && rs.fallando === 1 && rs.eventos === 3, 'retro: dos fallos sin exitos marcan el enlace; lo viejo y lo que ya no se reporta se limpia')
  ok(Rt.recortar(txt, TR, 1).split('\n').filter(Boolean).length === 3, 'retro: recorta lo viejo')
  const Cn = require('./canales.cjs'), H = 3600000, T = 1e12
  ok(Cn.respaldos('http://p.io/x', [{ url: 'http://a.io/x', ok: T - H, fails: 0 }, { url: 'http://b.io/x', ok: T - H, fails: 0, appFalla: 1 }], () => 0, T).join() === 'http://a.io/x', 'retro: un respaldo que las apps vieron fallar no se ofrece')
  ok(Cn.nombreBusqueda('CL | TNT Sports Premium HD (Opc. 2)') === 'TNT Sports Premium' && Cn.nombreBusqueda('AB') === '', 'respaldos: nombre buscable sin pais ni calidad')
  const lis = [{ title: 'CL | TNT Sports', k: 'tnt', p: 9 }, { title: 'Canal Uno', k: 'uno', p: 1 }, { title: 'Dos', k: 'dos', p: 5 }, { title: 'Canal Tres HD', k: 'tres', p: 3 }]
  const cq = Cn.consultasRespaldo(lis, new Map([['tnt', 2], ['uno', 1], ['tres', 2], ['dos', 2]]), x => x.k, x => x.p, { tres: T - H }, T, 5)
  ok(cq.map(c => c.clave).join() === 'tnt,uno' && cq[0].q === '"TNT Sports" extension:m3u', 'respaldos: busca primero por prioridad, salta nombres cortos y los buscados hace poco')
  const k = x => x.k
  const esc = Cn.escasos([{ k: 'a', url: 'u1', ok: T - H }, { k: 'b', url: 'u2', ok: T - H }, { k: 'b', url: 'u3', ok: T - H }, { k: 'c', url: 'u4', ok: T - 100 * H }, { k: 'd', url: 'u5', ok: T - H, fails: 2 }], k, T)
  ok(esc.get('a') === 2 && !esc.has('b') && esc.get('c') === 1 && esc.get('d') === 1, 'respaldos: urgencia 2 con una copia sana, 1 sin copias sanas, nada con dos')
  const m2 = C.nuevaMemoria()
  for (let i = 0; i < 12; i++) C.pensar(m2, { ahora: t0 + i * 36e5, ronda: i, validos: 6000 + i * 100, comprobados: 2000, duracionSeg: 400, errores: [], rechazos: {}, fuentesNuevas: 0 })
  ok(m2.explora === 0.5, 'cerebro: sin fuentes nuevas explora mas')
  const pr = C.prediccion(m2, 7100)
  ok(pr.estado === 'crece' && pr.porHora > 90 && pr.porHora < 110 && pr.dias > 0, 'cerebro: predice el ritmo de crecimiento')
  ok(C.prediccion(C.nuevaMemoria(), 100).estado === 'midiendo', 'cerebro: sin datos no predice')
}
// Portadas: titulo limpio, archive.org, eleccion confiable y cache
{
  const Pt = require('./portadas.cjs')
  ok(Pt.claveTitulo('Jumanji siguiente nivel 2019 latino (480p HD)') === 'jumanji siguiente nivel', 'portadas: titulo limpio')
  ok(Pt.claveTitulo('Rapido y furioso 2 2003(Dual Audio+Sub)HD') === 'rapido y furioso 2', 'portadas: conserva el numero de secuela')
  ok(Pt.portadaArchive('https://ia801504.us.archive.org/12/items/abc/a.mp4') === 'https://archive.org/services/img/abc' && Pt.portadaArchive('https://x.com/a.mp4') === '', 'portadas: miniatura de archive.org')
  const imdb = { d: [{ l: 'Home Alone 3', y: 1997, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/AAA._V1_.jpg' } }, { l: 'Home Alone', y: 1990, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/BBB._V1_.jpg' } }] }
  ok(Pt.elegir(imdb, 'Mi Pobre Angelito 3', 1997).includes('AAA._V1_UX380_.jpg'), 'portadas: año exacto y primer resultado')
  ok(Pt.elegir(imdb, 'Otra Cosa Distinta', 2015) === '', 'portadas: sin coincidencia confiable no hay cartel')
  ok(Pt.elegir({ d: [{ l: 'Serie X', y: 2020, qid: 'tvSeries', i: { imageUrl: 'https://m.media-amazon.com/images/M/CCC._V1_.jpg' } }] }, 'Serie X', 2020) === '', 'portadas: ignora lo que no es pelicula')
  const cache0 = {}
  const live0 = [{ title: 'Peli Rota (2024)', url: 'https://archive.org/download/qq/a.mp4', tvg: { logo: 'https://muerto.io/x.png' } }, { title: 'Peli Buena (2024)', url: 'https://a.io/b.mp4', tvg: { logo: 'https://vivo.io/x.png' } }]
  Pt.completar(live0, cache0, { tipoFn: () => 'peliculas', anioFn: () => 2024, pausa: 0, fetchJson: async () => ({ d: [] }), fetchImg: async u => /vivo/.test(u) }).then(r => {
    ok(r.rotas === 1 && r.aplicar(live0[0]) === 'https://archive.org/services/img/qq', 'portadas: una portada rota se reemplaza por la de archive.org')
    ok(r.aplicar(live0[1]) === 'https://vivo.io/x.png', 'portadas: una portada que carga se conserva')
  })
  const cache = {}, llamadas = []
  const live = [{ title: 'Mi Pobre Angelito 3 (1997)', url: 'https://archive.org/download/zz/a.mp4', tvg: {} }, { title: 'Algo (2020)', url: 'https://a.io/b.mp4', tvg: { logo: 'https://l/x.png' } }]
  Pt.completar(live, cache, { tipoFn: () => 'peliculas', anioFn: x => (/1997/.test(x.title) ? 1997 : 2020), pausa: 0, fetchJson: async u => { llamadas.push(u); return imdb } }).then(r => {
    ok(llamadas.length === 1 && r.hallados === 1, 'portadas: solo busca las que no tienen logo')
    ok(r.aplicar(live[0]).includes('AAA') && r.aplicar(live[1]) === 'https://l/x.png', 'portadas: prioridad lista > IMDb')
    ok(Pt.completar(live, cache, { tipoFn: () => 'peliculas', anioFn: () => 1997, pausa: 0, fetchJson: async () => { throw new Error('no debe llamar') } }) instanceof Promise, 'portadas: usa la cache')
  })
}
// Carteles de titulos en español confirmados con Wikipedia (25-12-2026)
{
  const Pt = require('./portadas.cjs'), im = (l, y, id) => ({ l, y, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/' + id + '._V1_.jpg' } })
  const saga = { d: [im('Back to the Future', 1985, 'UNO'), im('Back to the Future Part III', 1990, 'TRES')] }
  const lote = { query: { redirects: [{ from: 'Volver al futuro III', to: 'Back to the Future III' }], pages: { 1: { title: 'Back to the Future III', langlinks: [{ '*': 'Back to the Future Part III' }], terms: { description: ['película de 1990 dirigida por Robert Zemeckis'] } } } } }
  ok(Pt.elegirDeLote(saga, lote, 'VOLVER AL FUTURO III', 0).includes('TRES'), 'portadas: titulo en español con el nombre original de Wikipedia')
  ok(Pt.elegirDeLote(saga, lote, 'Otra Cosa', 0) === '' && Pt.elegirDeLote(saga, lote, 'VOLVER AL FUTURO III', 2015) === '', 'portadas: sin testigo o con otro año no hay cartel')
  ok(Pt.elegir({ d: [im('Jackass 2.5', 2007, 'X')] }, 'JACKASS 2', 0) === '', 'portadas: no confunde entregas de una saga')
  ok(Pt.consulta('Ver Halo 4 Forward Unto Dawn') === 'halo 4 forward unto dawn' && Pt.consulta('LA SIRENITA 1') === 'la sirenita', 'portadas: consulta sin palabras de relleno')
  ok(require('./titulos.cjs').limpiar('Happy Gilmore 2-Latino', 'p') === 'Happy Gilmore 2', 'titulos: idioma pegado con guion')
}
// Guia "ahora / despues" de los canales (25-12-2026)
{
  const Gu = require('./guia.cjs'), z = Date.UTC(2026, 11, 25, 20, 10), pg = (c, a, b, t) => '<programme start="20261225' + a + '00 +0000" stop="20261225' + b + '00 +0000" channel="' + c + '"><title>' + t + '</title></programme>'
  const xml = '<tv><channel id="CHV.cl"><display-name>CHV.cl</display-name></channel><channel id="Canal5.cl"><display-name>Canal 5</display-name></channel><channel id="Mega.cl"><display-name>Mega</display-name></channel>' + pg('CHV.cl', '2000', '2030', 'Noticias &amp; m&#225;s') + pg('CHV.cl', '2030', '2130', 'Pasapalabra') + pg('CHV.cl', '1800', '2000', 'Ya paso') + pg('Canal5.cl', '2000', '2100', 'X') + pg('Mega.cl', '2000', '2100', 'Canal no disponible') + '</tv>'
  const g = Gu.cruzar([{ t: 'CHV ✪ | CL', p: 'Chile', u: 'a' }, { t: 'CHV', p: 'Perú', u: 'b' }, { t: 'Canal 5', p: 'Chile', u: 'c' }, { t: 'Mega', p: 'Chile', u: 'd' }, { t: 'CHV', p: 'Chile', u: 'e', tp: 'p' }], [{ xml, pais: 'Chile' }], z).guia
  ok(Object.keys(g.c).join() === 'a' && g.p[g.c.a].length === 2 && g.p[g.c.a][0][2] === 'Noticias & más', 'guia: solo el canal del mismo pais, sin programas pasados')
  ok(Gu.clave('Canal 5') === '' && Gu.minuto('20261225200000 -0300') === Date.UTC(2026, 11, 25, 23) / 60000, 'guia: nombre ambiguo no se adivina y la zona horaria se respeta')
}
ok(require('./corto.cjs').armar([{ t: 'A', u: 'http://a/1.mp4', l: 'http://es.web.img3.acsta.net/a.jpg' }, { t: 'B', u: 'http://a/2.mp4', l: 'http://otro.net/a.jpg' }]).corto.items.map(o => o.l).join() === 'https://es.web.img3.acsta.net/a.jpg,http://otro.net/a.jpg', 'corto: imagenes en https cuando el servidor lo exige')
// Calificaciones (25-12-2026)
{
  const Pn = require('./portadas.cjs'), f = (v, t) => ({ results: [{ title: t || 'Coco', original_title: t || 'Coco', original_language: 'en', release_date: '2017-10-27', vote_count: v, vote_average: 8.21 }] })
  ok(Pn.notaTmdb(f(20000), 'Coco', 2017).c === 82 && Pn.notaTmdb(f(20000), 'Coco', 2017).q === 1 && Pn.notaTmdb(f(30), 'Coco', 2017).q === 0 && !Pn.notaTmdb(f(5), 'Coco', 2017).c && !Pn.notaTmdb(f(900, 'Otra cosa'), 'Coco', 1990).c, 'calificacion: solo con votos y si es la misma obra')
  const g = (v, t) => { const r = f(v, t); r.results[0].poster_path = '/a.jpg'; return r }
  ok(Pn.cartelSeguro(g(20), 'Coco', 2017) === '/a.jpg' && Pn.cartelSeguro(g(2000), 'Coco', 0) === '/a.jpg' && !Pn.cartelSeguro(g(20), 'Coco', 0) && !Pn.cartelSeguro(g(900, 'Coco y su banda'), 'Coco', 2017) && !Pn.cartelSeguro(g(900), 'Coco', 1990) && !Pn.cartelSeguro({ results: [...g(900).results, ...g(600).results] }, 'Coco', 2017), 'cartel de TMDB reemplaza al de la lista solo si es la misma obra')
  const Tcan = require('./corto.cjs').armar(['CL | ESPN Premium', 'LAT | ESPN 4', 'MX | ESPN 4', 'Canal Local | Aysén'].map((t, i) => ({ t, u: 'http://a/' + i + '.m3u8' }))).corto.items.map(x => x.t).join(';')
  ok(Tcan === 'ESPN Premium;LAT | ESPN 4;MX | ESPN 4;Canal Local | Aysén', 'canales: en la app sin el codigo de la lista, salvo que dos queden con el mismo nombre: ' + Tcan)
  ok(require('./corto.cjs').armar([{ t: 'Coco (2017)', u: 'http://a/1.mp4', y: 2017, fb: '/f.jpg' }]).corto.items[0].b === '/f.jpg', 'imagen horizontal: llega al catalogo de la app')
  const o = require('./corto.cjs').armar([{ t: 'Coco (2017)', u: 'http://a/1.mp4', y: 2017, ca: 82, cq: 1 }]).corto.items[0]
  ok(o.ca === 82 && o.cq === 1, 'calificacion: llega al catalogo de la app')
}
// Idioma y escritura de titulos (25-12-2026)
{
  const Ti = require('./titulos.cjs'), Pt3 = require('./portadas.cjs')
  ok(['Okko e Os Espíritos', 'O Espírito do Natal', 'Segredos de uma Novela', 'As Grandes Histórias de Jim Bridger', 'Predestinação'].every(Ti.esPortugues) && !['El espíritu de la Navidad', 'A DOS METROS DE TI', 'Chucky El MuÃ±eco Diabolico', 'Yo soy Betty, la fea', 'Oppenheimer', 'Orgullo y prejuicio'].some(Ti.esPortugues), 'idioma: portugues fuera, español dentro')
  ok(Ti.escribir('LA SIRENITA 3') === 'La sirenita 3' && Ti.escribir('El Señor De Los Anillos: el Retorno Del Rey') === 'El señor de los anillos: El retorno del rey' && Ti.escribir('HARRY POTTER Y LA PIEDRA FILOSOFAL') === 'Harry Potter y la piedra filosofal' && Ti.escribir('Rocky II') === 'Rocky II', 'titulos: escritura uniforme con nombres propios')
  ok(Ti.escribir('Chucky El MuÃ±eco') === 'Chucky el muñeco' && Ti.limpiar('Huérfana (2009) (Terror Suspense Misterio)', 'p', 2009) === 'Huérfana', 'titulos: letras rotas y generos entre parentesis')
  const lim = (t, y) => Ti.limpiar(t, 'p', y || 0)
  ok(lim('Volver al Futuro 3 | REGIOFLIX') === 'Volver al Futuro 3' && lim("Black Panther | Phoenix'DreamsTV") === 'Black Panther' && lim('Tragedy Girls | SRREGIO.NET') === 'Tragedy Girls' && lim('Battle Angel Alita (OVA) by ElMillorAnime') === 'Battle Angel Alita (OVA)', 'titulos: sin la firma de quien lo subio')
  ok(lim('Poseidon 2006 (Dual audio + Sub Esp)', 2006) === 'Poseidon' && lim('El viaje de Chihiro (2001) LAT', 2001) === 'El viaje de Chihiro' && lim('Halloween: La noche final (2022) Terror Suspense', 2022) === 'Halloween: La noche final' && lim('Demonio negro (2023)(Cam)', 2023) === 'Demonio negro', 'titulos: sin audio, calidad ni genero al final')
  ok(['Amor y drogas', 'Noche de terror', 'Historia de un crimen', 'Familia', '1917', 'Stand by Me', 'Blade Runner 2049', 'La música', 'Mi familia'].every(t => lim(t, 1917) === t), 'titulos: no recorta nombres verdaderos')
  ok(lim('Son como ni\ufffdos 2') === 'Son como niños 2' && Pt3.tituloTmdb({ results: [{ title: 'Your Name', original_title: 'X', original_language: 'en', release_date: '2016-01-01', vote_count: 900 }] }, 'Your Name | ronnyjaguar', 0) === 'Your Name', 'titulos: repone tildes perdidas y busca sin la firma')
  const rt = { results: [{ title: 'Charlie y la fábrica de chocolate', original_title: 'Charlie and the Chocolate Factory', original_language: 'en', release_date: '2005-07-13', vote_count: 9000 }] }
  ok(Pt3.tituloTmdb(rt, 'Charlie and the Chocolate Factory', 0) === 'Charlie y la fábrica de chocolate' && Pt3.tituloTmdb({ results: [{ title: 'Dune', original_title: 'Dune', original_language: 'en', release_date: '2021-01-01', vote_count: 900 }] }, 'Dune (Parte 2)', 0) === '', 'titulos: nombre en español de TMDB sin perder la parte')
}
// Carteles por TMDB (25-12-2026)
{
  const Pm = require('./portadas.cjs'), z = (title, y, v, p = '/' + y + '.jpg') => ({ title, release_date: y + '-01-01', vote_count: v, poster_path: p }), r = (...l) => ({ results: l })
  ok(Pm.elegirTmdb(r(z('El rey león', 1994, 20611), z('El rey león', 2019, 11087)), 'El Rey León', 2019).endsWith('/2019.jpg') && Pm.elegirTmdb(r(z('Volver al Futuro', 1985, 23038), z('Volver al Futuro 2', 1989, 14692)), 'Volver al Futuro', 0).endsWith('/1985.jpg'), 'tmdb: año exacto y titulo identico')
  ok(Pm.elegirTmdb(r(z('John Wick 3: Parabellum', 2019, 12441)), 'John wick 3', 0).endsWith('/2019.jpg') && Pm.elegirTmdb(r(z('8 Mile: Calle de ilusiones', 2002, 8164)), '8 millas', 0).endsWith('/2002.jpg'), 'tmdb: subtitulo y titulo alternativo unico')
  ok([Pm.elegirTmdb(r(z('Asia', 2010, 0), z('Love Asia', 2006, 2)), 'Asia', 0), Pm.elegirTmdb(r(z('La máquina del tiempo', 2002, 2769), z('La máquina del tiempo', 1960, 984)), 'La maquina del tiempo', 0), Pm.elegirTmdb(r(z('Gamer: Juego letal', 2009, 2791), z('Disparo letal', 2015, 94)), 'Juego letal', 0), Pm.elegirTmdb(r(z('Herida', 1992, 500)), 'Herida', 2021), Pm.elegirTmdb(r(z('Zombies Nazis 2', 2014, 762), z('Mutantz', 2013, 3)), 'Zombies nazis', 0)].every(u => u === ''), 'tmdb: ante la duda, ningun cartel')
}
// Carteles por Wikidata y errores que no se anotan como "no existe" (25-12-2026)
{
  const Pd = require('./portadas.cjs'), fila = (l, id, y) => ({ l: { value: l }, id: { value: id }, y: { value: String(y) } }), wd = (...b) => ({ results: { bindings: b } })
  ok(Pd.elegirDatos(wd(fila('Herida', 'tt0104237', 1992)), 'Herida', 2021) === '' && Pd.elegirDatos(wd(fila('Sin Límites', 'tt1', 1998), fila('Sin Límites', 'tt2', 2011)), 'Sin Límites', 2011) === 'tt2' && Pd.elegirDatos(wd(fila('La Granja', 'tt1', 2007), fila('La Granja', 'tt2', 1989)), 'La Granja', 0) === '', 'wikidata: mismo año, y ante la duda ninguno')
  const im = id => ({ d: [{ id, qid: 'movie', l: 'X', i: { imageUrl: 'https://m.media-amazon.com/images/M/' + id + '._V1_.jpg' } }] }), c1 = {}, pel = [{ title: 'El Séptimo Sello (1957)', url: 'https://archive.org/download/a/a.mp4', tvg: { logo: 'https://archive.org/services/img/a' } }]
  const base = { tipoFn: () => 'peliculas', anioFn: () => 1957, pausa: 0, max: 0 }
  Pd.completar(pel, c1, { ...base, fetchDatos: async () => wd(fila('El Séptimo Sello', 'tt0050976', 1957)), fetchJson: async u => im(/tt\d+/.exec(u)[0]) }).then(r => ok(r.porDatos === 1 && r.aplicar(pel[0]).includes('tt0050976'), 'wikidata: el cartel real reemplaza a la captura de la lista'))
  const c2 = {}, ser = [{ t: 'Coraje T1 E1', l: '' }]
  Pd.completarSeries(ser, c2, { tipoFn: () => 'serie', serieFn: () => 'Coraje el Perro Cobarde', pausa: 0, fetchJson: async () => ({ d: [] }), fetchDatos: async () => { throw new Error('429') } }).then(r => ok(Object.keys(c2).length === 0 && r.reintentar === 1, 'series: si una fuente falla no se anota como sin cartel'))
}
// Carteles de series y dibujos (25-12-2026)
{
  const Pt = require('./portadas.cjs'), sr = (l, id) => ({ l, y: 1999, qid: 'tvSeries', i: { imageUrl: 'https://m.media-amazon.com/images/M/' + id + '._V1_.jpg' } })
  ok(Pt.nombreSerie({ t: 'Pucca - Temporada 1 - Capítulo 24C (Gato No Encerrado)' }) === 'Pucca' && Pt.nombreSerie({ t: 'S01E26 - Quizás soñar', l: 'https://archive.org/services/img/batman-la-serie-animada-latino' }) === 'batman la serie animada', 'series: nombre desde el titulo o el archivo')
  const lote = { query: { pages: { 1: { title: 'Coraje, el perro cobarde', langlinks: [{ '*': 'Courage the Cowardly Dog' }], terms: { description: ['serie de televisión animada'] } } }, redirects: [{ from: 'Coraje el perro cobarde', to: 'Coraje, el perro cobarde' }] } }
  ok(Pt.elegirSerie({ d: [sr('Courage the Cowardly Dog', 'COR')] }, lote, 'Coraje el Perro Cobarde').includes('COR') && Pt.elegirSerie({ d: [sr('Otra Serie', 'X')] }, lote, 'Coraje el Perro Cobarde') === '', 'series: nombre original confirmado, y sin confirmar no hay cartel')
  const ds = [{ t: 'Pucca T1 E1', l: 'https://archive.org/services/img/a' }, { t: 'Pucca T1 E2', l: '' }, { t: 'Pucca T1 E3', l: 'https://x/bueno.jpg' }]
  Pt.completarSeries(ds, {}, { tipoFn: () => 'serie', serieFn: () => 'Pucca', pausa: 0, fetchJson: async () => ({ d: [sr('Pucca', 'PUC')] }) }).then(r => ok(r.consultadas === 1 && ds[0].l.includes('PUC') && ds[1].l.includes('PUC') && ds[2].l === 'https://x/bueno.jpg', 'series: una busqueda por serie y respeta el cartel que ya habia'))
}
// Regresion: relleno "sin señal", canales numerados dentro de Peliculas y años imposibles (21-12-2026)
{
  ok(g.bloqueado('Paraguay', '2224 - Miranda Radio TV — SIN SEÑAL', 'x', 'py', 'https://a.io/Mi-IPTV/sin_senal/a.mp4', ''), 'bloqueo: relleno sin señal por titulo y URL')
  ok(g.bloqueado('Canal', 'Canal 5', 'x', 'cl', 'https://a.io/live/no_signal.mp4', ''), 'bloqueo: URL no_signal')
  ok(g.bloqueado('Canal', 'Canal 7 OFFLINE', 'x', 'cl', 'https://a.io/c.m3u8', ''), 'bloqueo: titulo offline')
  ok(!g.bloqueado('Peliculas', 'Apex (2026) [Dual]', 'x', 'mx', 'https://archive.org/a.mp4', ''), 'bloqueo: una pelicula normal pasa')
  ok(!g.bloqueado('Peliculas', 'Entrevista con el Vampiro (1994)', 'x', 'mx', 'https://archive.org/b.mp4', ''), 'bloqueo: "Entrevista con el Vampiro" pasa')
  ok(g.anioDe({ title: 'Blade Runner 2049 (2017)' }) === 2017, 'año: prefiere el de los parentesis')
  ok(g.anioDe({ title: '2081 - Urbana TV' }) === 0, 'año: un numero de canal futuro no es año')
  ok(g.anioDe({ title: 'Dune 2021' }) === 2021, 'año: año suelto valido')
  ok(g.tipoCandidato({ title: '2035 - Fiera TV', group: 'Peliculas', url: 'https://a.io/x.mp4' }) === 'tv', 'tipo: "2035 - Canal" no es pelicula aunque este en el grupo Peliculas')
  ok(g.tipoCandidato({ title: 'Apex (2026)', group: 'Peliculas', url: 'https://a.io/x.mp4' }) === 'peliculas', 'tipo: una pelicula sigue siendo pelicula')
  ok(g.tipoCandidato({ title: 'Bubblegum Crisis Tokyo 2040 Capítulo 01 Latino.mp4', group: 'Peliculas', url: 'https://a.io/x.mp4' }) === 'series', 'tipo: "Capítulo 01" es serie')
  ok(g.tipoCandidato({ title: 'Resident Evil: 6 Capítulo final (2016)', group: 'Peliculas', url: 'https://a.io/x.mp4' }) === 'peliculas', 'tipo: "Capítulo final" sigue siendo pelicula')
  ok(g.tipoCandidato({ title: '007 - Skyfall (2012)', group: 'Peliculas', url: 'https://a.io/x.mp4' }) === 'peliculas', 'tipo: "007 - Skyfall (2012)" es pelicula')
  ok(g.tipoCandidato({ title: 'Videozone: The Making of "Puppet Master III" (1991)', group: 'Peliculas', url: 'https://a.io/x.mp4' }) === 'tv', 'tipo: un making of no es pelicula')
  const cc = g.controlCalidad([{ title: 'Apex (2026)', group: 'Peliculas', url: 'https://a.io/a.mp4' }, { title: 'Trailer de algo', group: 'Peliculas', url: 'https://a.io/b.mp4' }])
  ok(cc.peliculas === 2 && cc.sospechosos === 1 && cc.alerta === true, 'control de calidad: detecta sospechosos')
}
// Inteligencia: salud por servidor, cuarentena, vecindario y autocorreccion
{
  const I = require('./inteligencia.cjs')
  const now2 = Date.now()
  const it = (url, extra) => ({ url, checked: now2 - 1000, ok: 0, fails: 0, ...extra })
  const items2 = {}
  for (let i = 0; i < 14; i++) items2['http://muerto.tv/' + i] = it('http://muerto.tv/' + i, { fails: 4 })
  for (let i = 0; i < 9; i++) items2['https://sano.tv/' + i] = it('https://sano.tv/' + i, { ok: now2 - 1000 })
  items2['https://sano.tv/x'] = it('https://sano.tv/x', { fails: 3 })
  const salud = I.saludServidores(items2, now2)
  ok(salud['muerto.tv'].vivos === 0 && salud['muerto.tv'].caidos === 14, 'salud: servidor muerto contado')
  ok(salud['sano.tv'].vivos === 9 && salud['sano.tv'].tasa > 0.8, 'salud: servidor sano contado')
  const muertos = I.servidoresMuertos(salud)
  ok(muertos.has('muerto.tv') && !muertos.has('sano.tv'), 'muertos: solo el que no responde nada')
  const cuar = I.crearCuarentena(muertos, 3)
  const pasan = Object.values(items2).filter(x => cuar.permite(x))
  ok(pasan.filter(x => /muerto/.test(x.url)).length === 3 && pasan.filter(x => /sano/.test(x.url)).length === 10, 'cuarentena: 3 sondeos del muerto, todos los sanos')
  ok(cuar.omitidos() === 11, 'cuarentena: cuenta lo omitido')
  ok(I.ajusteServidor(salud, 'muerto.tv') === -2 && I.ajusteServidor(salud, 'sano.tv') === 1 && I.ajusteServidor(salud, 'nuevo.tv') === 0, 'ajuste por servidor')
  const q = I.consultasVecindario({ 'a.tv': { vivos: 9, caidos: 1, tasa: 0.9 }, 'raw.githubusercontent.com': { vivos: 99, caidos: 0, tasa: 1 } }, {}, now2, 2)
  ok(q.length === 1 && q[0].host === 'a.tv' && /a\.tv/.test(q[0].q), 'vecindario: ignora hosts genericos')
  ok(I.consultasVecindario({ 'a.tv': { vivos: 9, caidos: 1, tasa: 0.9 } }, { 'a.tv': now2 - 1000 }, now2, 2).length === 0, 'vecindario: no repite en 24 h')
  const v = I.variantesEnlace('http://canal.example.com/live/index.m3u8')
  ok(v.includes('https://canal.example.com/live/index.m3u8') && v.includes('http://canal.example.com/live/playlist.m3u8'), 'variantes: https y playlist')
  ok(!I.variantesEnlace('http://1.2.3.4:8000/a/index.m3u8').some(x => x.startsWith('https://')), 'variantes: IP cruda no pasa a https')
  const sc = I.saludServidores({ a: it('https://cuentas.tv/live/usr1/clave2/123.ts', { ok: now2 - 1000 }) }, now2)
  ok(sc['cuentas.tv'].cuenta === true && I.mejoresServidores({ 'cuentas.tv': { vivos: 20, caidos: 0, tasa: 1, cuenta: true } }).length === 0, 'vecindario: excluye servidores con usuario y clave en la ruta')
  ok(I.variantesEnlace('https://x.tv/a.m3u8?token=abc').length === 0, 'variantes: no toca enlaces con token')
  const rep = I.candidatosReparar({ a: it('http://c.tv/index.m3u8', { fails: 3, ok: 5 }), b: it('https://c.tv/otro.ts', { fails: 3, ok: 5 }), c: it('http://d.tv/index.m3u8', { fails: 1, ok: 5 }), d: it('http://e.tv/index.m3u8', { fails: 3, ok: 5, reparado: 'x' }) }, {}, now2, 10)
  ok(rep.length === 1 && rep[0].url === 'http://c.tv/index.m3u8', 'reparar: solo caidos reales con variante y sin reparar')
}
{ // podcasts: textos, idioma, ritmo y una pasada completa sin internet
  const P = require('./podcasts.cjs'), fp = require('fs'), op = require('os'), pp = require('path'), Hh = 3600000, hoy = Date.UTC(2026, 11, 25, 12)
  const item = (n, h, x) => '<item><title><![CDATA[Capítulo ' + n + ' &amp; más]]></title><guid>g' + n + '</guid><pubDate>' + new Date(hoy - h * Hh).toUTCString() + '</pubDate><itunes:duration>1:02:03</itunes:duration><description>' + (x || 'El invitado de hoy habla sobre la historia del país y de los años que vienen') + '</description><enclosure url="http://a.cl/' + n + '.mp3?a=1&amp;b=2" type="audio/mpeg"/></item>'
  const rss = (l, i) => '<rss><channel><title>Prueba</title><language>' + (i || 'en') + '</language><description>&lt;p&gt;Un programa sobre los libros que nos gustan&lt;/p&gt;</description>' + l.join('') + '</channel></rss>'
  const f = P.leerRss(rss([item(1, 72), item(2, 48), item(3, 24), '<item><title>Nota</title><enclosure url="http://a.cl/x.pdf" type="application/pdf"/></item>']), hoy)
  ok(f.caps.length === 3 && f.caps[0].t === 'Capítulo 3 & más' && f.caps[0].u === 'http://a.cl/3.mp3?a=1&b=2' && f.caps[0].s === 3723 && f.texto === 'Un programa sobre los libros que nos gustan', 'podcasts: lee el RSS, ordena por fecha y descarta lo que no es audio')
  ok(P.idioma('El invitado de hoy habla sobre la historia del país y de los años que vienen', 'en') === 'es' && P.idioma('The story of the man who was in the house with his dog and that is it', 'es') === 'en' && P.idioma('Hola', 'es-CL') === 'es', 'podcasts: el idioma lo decide el texto, no la etiqueta')
  const av = 'See the terms for information about our collection of data in this show', g = P.leerRss(rss([1, 2, 3, 4].map(n => item(n, n, av))), hoy)
  ok(g.caps.every(c => !c.x), 'podcasts: un texto repetido en todos los capitulos no es descripcion')
  ok(P.titulo('ENTREVISTA CON LA MINISTRA. ¿QUÉ VIENE AHORA?') === 'Entrevista con la ministra. ¿Qué viene ahora?' && P.titulo('CNN y FIFA: el Mundial') === 'CNN y FIFA: el Mundial' && P.resumen('<p>Charla con Ana.</p><p>Síguenos en Instagram: @ana</p><p>https://a.cl ana@a.cl</p>', 200) === 'Charla con Ana.', 'podcasts: titulos sin gritos y resumen sin publicidad')
  const dia = [0, 24, 48, 72].map(h => ({ d: (hoy - (h + 20) * Hh) / 60000 }))
  ok(P.cadencia(dia) === 24 && P.proxima(dia, hoy) === hoy + 4 * Hh && P.proxima([{ d: (hoy - 100 * 24 * Hh) / 60000 }], hoy) === hoy + 72 * Hh, 'podcasts: vuelve a mirar cuando toca capitulo nuevo; el dormido, cada 3 dias')
  const dir = fp.mkdtempSync(pp.join(op.tmpdir(), 'pod-')), fichas = [1, 2, 3, 4, 5].map(n => ({ id: String(n), p: 6 - n, r: { cl: n }, t: 'Podcast ' + n, a: 'Autor', f: 'f' + n, g: 0, l: '', e: 0 }))
  const des = async () => ({ l: fichas.map(x => Object.assign({}, x)) }), baj = async (u, cond) => u === 'f5' ? { xml: rss([item(1, 5, 'The story of the man who was in the house with his dog')].concat([2, 3].map(n => item(n, n * 9, 'This is the show for you and the people of the world')))) } : u === 'f4' ? Promise.reject(new Error('HTTP 500')) : cond && cond.et ? { igual: true } : { xml: rss([item(3, 5), item(2, 29), item(1, 53)]), et: 'x' }
  const op1 = { ahora: hoy, ampliar: false, dormir: false, descubrir: des, bajar: baj, probar: async u => u.replace('http:', 'https:') }
  P.ronda(dir, op1).then(async r => {
    const k = JSON.parse(fp.readFileSync(pp.join(dir, 'podcasts.json'), 'utf8')), c = JSON.parse(fp.readFileSync(pp.join(dir, 'podcasts', k.items[0].i + '.json'), 'utf8'))
    ok(r.total === 3 && r.otroIdioma === 1 && r.fallos === 1 && k.filas[0].t === 'Lo más escuchado en Chile' && k.filas[0].k === 'puesto' && c.caps[0].u.startsWith('https://') && k.items[0].t === 'Podcast 1', 'podcasts: una pasada completa publica solo los sanos en español, con https')
    const r2 = await P.ronda(dir, Object.assign({}, op1, { ahora: hoy + 23 * Hh })); ok(r2.sinCambio === 3 && r2.rev === r.rev, 'podcasts: si nada cambio, no se vuelve a bajar ni cambia la revision')
    let r3; for (let d = 2; d < 9; d++) r3 = await P.ronda(dir, Object.assign({}, op1, { ahora: hoy + d * 24 * Hh, descubrir: async () => { throw new Error('HTTP 429') } })); ok(r3.total === 3 && /429/.test(r3.error), 'podcasts: si la lista de Apple falla, se conserva lo que hay')
    fp.rmSync(dir, { recursive: true, force: true })
  }).catch(e => { console.error('podcasts:', e); process.exitCode = 1 })
}
{ // para dormir
  const Z = require('./dormir.cjs'), P = require('./podcasts.cjs'), CC = 'https://creativecommons.org/licenses/by/4.0/', C0 = 'http://creativecommons.org/publicdomain/zero/1.0/'
  const c = (title, creator, subject, licenseurl) => { const r = Z.clasificar({ title, creator, subject, licenseurl: licenseurl || CC, downloads: 5000 }); return r ? r.tipo || 'musica' : '' }
  ok(c('Nature Sounds - Rain Sounds', '', '', C0) === 'lluvia' && c('Heavy rain & thunder 5', 'M', 'field recording') === 'tormenta' && c('Two Hour White Noise', 'P', 'sleep') === 'blanco' && c('Ocean and Sea Sounds', '', '', C0) === 'mar' && c('An Hour of Pink Noise', 's', 'noise') === 'rosa', 'dormir: reconoce cada sonido por su titulo')
  ok(!c('Buddy Holly and the Crickets', 'B', 'music') && !c('Insight: Fireplace regulations', 'Capital Public Radio', 'news sounds') && !c('Campfire Tales', 'R', 'sounds') && !c('Ocean Waves', 'Mike', 'bootleg rock'), 'dormir: no entran grupos, programas ni cuentos que nombran un sonido')
  ok(!c('Rain Sounds', 'X', 'nature', 'https://creativecommons.org/publicdomain/mark/1.0/') && !c('Rain Sounds', 'X', 'nature', 'ninguna'), 'dormir: sin licencia del autor no entra')
  ok(c('Relaxing Piano', 'Ana', 'piano, calm') === 'musica' && !c('Relaxing Piano', '', 'piano, calm') && !c('Sleep', 'DJ X', 'ambient, techno, relax') && !c('Buddhist Mantra for Sleep', 'Y', 'meditation music') && !c('Guided Sleep Meditation', 'Y', 'ambient music'), 'dormir: musica suave con autor, sin voces ni ritmo')
  const est = {}, docs = [{ identifier: 'lluvia1', title: 'Rain Sounds', subject: 'nature', licenseurl: C0, downloads: 9000 }, { identifier: 'disco1', title: 'Ana - Calm Piano', creator: 'Ana', subject: 'piano, relaxing', licenseurl: CC, downloads: 900 }], md = {
    lluvia1: { metadata: { title: 'Rain Sounds', subject: 'nature', licenseurl: C0 }, files: [{ name: 'rain a.mp3', length: '1900' }, { name: 'rain a_64kb.mp3', length: '1900' }] },
    disco1: { metadata: { title: 'Ana - Calm Piano', creator: 'Ana', subject: 'piano, relaxing', licenseurl: CC }, files: [{ name: '02 Dos.mp3', track: '2', length: '10:00' }, { name: '01 Uno.mp3', track: '1', length: '600' }] } }
  const dep = { json: async u => /advancedsearch/.test(u) ? { response: { docs } } : md[u.split('/').pop()], probar: async () => true }, hoy = Date.UTC(2026, 11, 26)
  Z.ronda(est, dep, { ahora: hoy, azar: () => 0.5 }).then(async r => {
    const t = Z.tarjetas(est, P.clave), ll = t.find(x => x.z === 's'), mu = t.find(x => x.z === 'm')
    ok(r.nuevas === 2 && ll.t === 'Lluvia' && ll.caps.length === 1 && ll.caps[0].u.endsWith('/lluvia1/rain%20a.mp3') && mu.t === 'Calm Piano' && mu.caps.map(x => x.t).join() === 'Uno,Dos', 'dormir: arma las tarjetas con sus pistas en orden')
    const k = { temas: ['A'], filas: [{ t: '1', i: [0] }], items: [{ i: 1, t: 'Cuentos para dormir' }, { i: 2, t: 'Medita hoy' }, { i: 3, t: 'Noticias' }, { i: 4, t: 'Historias aburridas' }, { i: 5, t: 'Mindfulness' }] }; Z.sumar(k, est, P.clave)
    ok(k.filas.filter(f => f.n).map(f => f.t).join() === 'Para dormir: historias,Para dormir: meditación' && k.items.length === 7 && k.items[0].z === 'h' && !k.items[2].z && k.temas[k.items[5].g] === 'Para dormir', 'dormir: suma sus filas sin mover los podcasts')
    const e2 = {}, no = { json: async () => { throw Object.assign(new Error('HTTP 429'), { codigo: 429 }) }, probar: async () => true }; const a = await Z.ronda(e2, no, { ahora: hoy }), b = await Z.ronda(e2, no, { ahora: hoy + 60000 }); ok(a.limite && b.espera, 'dormir: si Archive pide bajar el ritmo, espera')
  }).catch(e => { console.error('dormir:', e); process.exitCode = 1 })
}
{ // capitulos aparte: una ficha por serie en el catalogo de la app
  const K = require('./corto.cjs'), T = 'https://image.tmdb.org/t/p/w500/a.jpg', e = (i, sn, st, se, o) => Object.assign({ i, t: sn + ' - T' + st + ' E' + se, u: 'http://a/' + i, k: 1, l: 'https://archive.org/services/img/' + i, tp: 's', sn, st, se }, o)
  const co = { v: 1, n: 6, cats: ['a', 'b'], items: [{ i: 0, t: 'Canal', u: 'http://a/0', k: 0 }, e(1, 'Uno', 2, 1), e(2, 'Uno', 1, 2, { l: T, ca: 80 }), e(3, 'Dos', 1, 1), e(4, 'Uno', 1, 1, { k: 0 }), { i: 5, t: 'Suelto', u: 'http://a/5', k: 0, tp: 's' }] }
  const r = K.separar(co, { 2: ['http://b/2'] }), f = r.app.items.find(x => x.sn === 'Uno'), g = r.archivos[f.sid]
  ok(r.app.items.length === 4 && r.app.items.filter(x => x.nc).length === 2 && r.app.items.some(x => x.t === 'Suelto'), 'series aparte: una ficha por serie; canales y capitulos sueltos siguen igual')
  ok(f.nc === 3 && f.u === 'http://a/4' && f.l === T && f.ca === 80 && f.k === 1 && g.c.map(x => x.st + '.' + x.se).join() === '1.1,1.2,2.1', 'series aparte: la ficha toma el mejor cartel y nota, y los capitulos van en orden')
  ok(g.c[1].a[0] === 'http://b/2' && !g.c[1].l && g.c[0].l && !('i' in g.c[0]), 'series aparte: el capitulo lleva sus otras copias y nada que cambie en cada ronda')
  const r2 = K.separar({ ...co, items: co.items.map(x => ({ ...x, i: x.i + 9 })) }, { 11: ['http://b/2'] }), r3 = K.separar({ ...co, items: co.items.slice(0, 5).concat(e(9, 'Uno', 2, 2)) }, {})
  ok(r2.app.items.find(x => x.sn === 'Uno').r === f.r && r3.app.items.find(x => x.sn === 'Uno').r !== f.r && r3.app.items.find(x => x.sn === 'Uno').sid === f.sid, 'series aparte: la revision cambia solo si cambian los capitulos')
  const q = K.recortar(co, 3, o => o.sn === 'Dos' ? 1 : 5), q2 = K.recortar(co, 4)
  ok(q2 === co && q.items.filter(x => x.sn).map(x => x.sn).join() === 'Dos' && q.n === 3 && q.items.length === 3, 'apps anteriores: al pasar el tope quedan series enteras, las mas antiguas primero')
}
{ // novedades de series
  const N = require('./novedades.cjs'), Pa = require('./portadas.cjs'), D = 864e5, hoy = Date.UTC(2026, 11, 26, 15), L = 'https://image.tmdb.org/t/p/w500/a.jpg'
  const s = (sn, se, o) => Object.assign({ tp: 's', sn, st: 1, se, l: L, u: sn + se }, o), nov = (m, l, t, f) => N.calcular(m, l, t, f).map(x => x.s + ':' + x.e + (x.n || '')).join(' ')
  ok(N.empacar([3, 1, 2, 9]) === '1-3,9' && [...N.abrir('1-3,9')].join() === '1,2,3,9', 'novedades: guarda los capitulos en tramos')
  const m = {}, ini = [s('Vieja', 1), s('Vieja', 2)], visto = () => hoy - 20 * D
  ok(nov(m, ini, hoy, visto) === '', 'novedades: lo que ya estaba no es novedad')
  ok(nov(m, ini.map(x => Object.assign({}, x, { u: 'otro' + x.se })), hoy + 1) === '', 'novedades: cambiar el enlace no lo vuelve capitulo nuevo')
  ok(nov(m, ini.concat(s('Vieja', 3), s('Vieja', 4), s('Clasica', 1, { sy: 1970 }), s('Actual', 1, { sy: 2026 }), s('Fea', 1, { l: 'http://x/y.png' })), hoy + 2) === 'Actual:e Vieja:c2 Clasica:n', 'novedades: estreno solo si es de ahora, luego capitulos nuevos, luego recien agregadas y sin cartel no entra')
  ok(nov(m, ini.concat(s('Vieja', 3), s('Clasica', 1), s('Clasica', 2)), hoy + 3600e3) === 'Vieja:c2 Clasica:n', 'novedades: una serie que entra por partes no cuenta como capitulos nuevos')
  ok(nov(m, ini.concat(s('Vieja', 3), s('Clasica', 1), s('Actual', 1, { sy: 2026 })), hoy + 8 * D) === 'Actual:e', 'novedades: a los dias salen solas; el estreno dura un mes')
  const r = l => ({ results: l.map(([n, y, v]) => ({ name: n, original_name: n, first_air_date: y + '-01-01', vote_count: v, vote_average: 8 })) })
  ok(Pa.anioTmdb(r([['Chernobyl', 2019, 6000]]), 'Chernobyl').y === 2019 && !Pa.anioTmdb(r([['Arthur', 1996, 90], ['Arthur', 2015, 60]]), 'Arthur').y, 'años de series: solo si no hay duda')
}
{ // podcasts: ampliacion automatica (sin internet)
  const P = require('./podcasts.cjs'), hoy = Date.UTC(2026, 11, 26, 12), D = 24 * 3600000
  const f = (id, a, o) => Object.assign({ collectionId: id, collectionName: 'Pod ' + id, artistName: a, feedUrl: 'https://x.cl/' + id, trackCount: 50, releaseDate: new Date(hoy - D).toISOString(), genreIds: [] }, o)
  const est = { p: { 1: { id: '1', a: 'Radio Uno', p: 1, r: {}, d: 9, id_: 'es' } }, amp: { reg: {}, apr: { 'aut:Radio Uno': 1 }, ritmo: 1, hasta: 0, seguidos: 0 } }
  for (const q of P.CONSULTAS) est.amp.reg[q] = { usos: 1, nuevos: 0, ult: hoy }
  const urls = [], traer = async u => { urls.push(u); return { results: [f(2, 'Radio Uno'), f(3, 'Otra Radio'), f(4, 'Radio Uno', { trackCount: 2 }), f(5, 'Radio Uno', { releaseDate: new Date(hoy - 90 * D).toISOString() })] } }
  P.ampliar(est, hoy, { traer, azar: () => 0.9 }).then(async r => {
    ok(r.consultas === 1 && r.halladas === 1 && est.p[2] && !est.p[3] && !est.p[4] && !est.p[5] && P.valor(est.p[2], hoy) === 0.35, 'podcasts: de un autor bueno toma solo sus programas activos y con historia')
    ok(P.idioma('Alex Schulmans och Sigge Eklunds podcast som publiceras en gång i veckan. Förälskad i ett monster. Munnen den ska skratta och va gla', 'es') === 'sv', 'podcasts: el sueco no pasa por español')
    ok(P.valor({ t: 'A', mq: { uy: [0.2, hoy], ec: [0.2, hoy], pa: [0.2, hoy] } }, hoy) === 0.2 && P.valor({ t: 'Hecho en Chile', p: 0.25 }, hoy) > P.valor({ t: 'B', p: 0.34 }, hoy), 'podcasts: estar en muchas listas no suma, y lo chileno va primero')
    const muchos = [...Array(400)].map((_, k) => ({ id: 'd' + k, t: 'D' + k, a: '', r: {}, g: 0, d: 1, n: 1, p: 0.3 - k / 10000 })).concat([...Array(90)].map((_, k) => ({ id: 'h' + k, t: 'H' + k, a: '', r: {}, g: 0, d: 1, n: 1, p: 0, mq: { cl: [0.35, hoy] } }))), ix = P.indice(muchos, hoy).items
    ok(ix.length === 300 && ix.filter(x => x.t[0] === 'H').length === 40 && ix.some(x => x.t === 'D259'), 'podcasts: los descubrimientos tienen su cupo y no sacan a los mas escuchados')
    ok(P.valor(est.p[2], hoy + 11 * D) === 0 && est.amp.ritmo > 1, 'podcasts: un hallazgo que nadie repite caduca, y sin limites el ritmo sube')
    P.aprender(est, [est.p[1], est.p[2]], hoy); P.aprender(est, [est.p[1], est.p[2]], hoy); ok(est.amp.reg['aut:Radio Uno'].nuevos === 1, 'podcasts: premia una sola vez la busqueda que trajo algo publicado')
    P.aprender(est, [], hoy); ok(!est.amp.apr['aut:Radio Uno'], 'podcasts: olvida al autor que ya no esta publicado')
    const e2 = { p: {} }, l = await P.ampliar(e2, hoy, { traer: async () => { throw Object.assign(new Error('HTTP 429'), { codigo: 429 }) } }); let n = 0
    ok(l.limite && e2.amp.hasta > hoy && (await P.ampliar(e2, hoy + 60000, { traer: async () => { n++ } })).espera && n === 0, 'podcasts: si la fuente limita, espera y no insiste')
  }).catch(e => { console.error('ampliar podcasts:', e); process.exitCode = 1 })
}
{ // memoria del motor: mas chica y sin perder nada
  const M = require('./memoria.cjs'), it = (u, o) => Object.assign({ title: 'Canal', group: 'TV', tvg: { id: '', name: '', logo: '' }, url: u, fuente: 'http://f/l.m3u', pais: '', paisNombre: '', region: '', idioma: '', audio: '', year: 0, first: 5, ok: 0, checked: 0, fails: 0, motivo: '', formato: '' }, o)
  const st = { items: { 'http://a/1': it('http://a/1', { ok: 9, tvg: { id: 'x', name: '', logo: 'l' }, alt: ['u'], cors: false }), 'http://a/2': it('http://a/2', { fails: 4 }), 'http://a/3': it('http://a/3', { url: 'http://otra/3' }) }, feeds: { f: { url: 'f' } }, round: 7 }, cop = JSON.stringify(st)
  const t = M.texto(st); ok(t.texto.length < cop.length * 0.6 && t.sueltos === 0, 'memoria: ocupa mucho menos')
  assert.deepStrictEqual(M.expandir(JSON.parse(t.texto)), JSON.parse(cop)); ok(M.expandir(JSON.parse(cop)).round === 7, 'memoria: ida y vuelta sin perder nada, y entiende el formato antiguo')
  const gr = { items: {} }; for (let k = 0; k < 3000; k++) gr.items['http://z/' + k] = it('http://z/' + k, k < 100 ? { ok: 1 } : { fails: 3 })
  const g = M.texto(gr, 60000); ok(g.texto.length <= 60000 && g.sueltos > 0 && Object.values(gr.items).filter(x => x.ok).length === 100, 'memoria: sobre el tope suelta solo lo que nunca funciono')
}
{ // buscador de series
  const S = require('./series.cjs'), CatS = require('./categorias.cjs'), ns = t => { const r = S.nombreSerie(t); return r.n + '#' + r.t }
  ok(ns('Coraje, el perro cobarde: Temporada 1 - (Audio latino)') === 'Coraje, el perro cobarde#1' && ns('Rebelde Way - Segunda Temporada (2003) [540p]') === 'Rebelde Way#2' && ns('31 Minutos Serie Completa') === '31 Minutos#0' && ns('Telenovela - De pura sangre (1985)') === 'De pura sangre#0' && ns('Voltron—Temporada 1 a 8— Serie (2016-2018)— Español Latino') === 'Voltron#0' && ns('NANATSU NO TAIZAI TEMPORADA 3 LATINO') === 'Nanatsu No Taizai#3', 'series: nombre y temporada desde el titulo de la ficha')
  const d = (title, o) => S.puntaje(Object.assign({ identifier: 'x', title, language: 'spa', downloads: 100 }, o))
  ok(d('Metástasis (serie completa)') > 0 && d('Overlord Temporada 1 Latino', { language: undefined }) > 0, 'series: acepta series en español')
  ok(!d('El Pianista Película Completa') && !d('Telenovela Pantanal', { language: 'por' }) && !d('Serie de predicas del Apocalipsis') && !d('Gameplay temporada 3') && !d('Fashion House American Telenovela', { language: undefined }), 'series: descarta peliculas, otros idiomas, predicas y partidas')
  const f = (name, o) => Object.assign({ name, size: '90000000', length: '1400', format: 'MPEG4' }, o), cs = (l, n, t) => S.capitulos(l, n, t).map(x => x.t + 'x' + x.e + (x.n ? ' ' + x.n : '')).join(' | ')
  ok(cs([f('1x01 - Una Noche.mp4'), f('1x01 - Una Noche.ia.mp4', { format: 'h.264 IA' }), f('1x02 - La Barbacoa.mp4'), f('00 - Intro.mp4', { size: '2000000' }), f('tapa.jpg')], 'Coraje', 1) === '1x1 Una Noche | 1x2 La Barbacoa' && S.capitulos([f('1.mp4'), f('1.ia.mp4', { format: 'h.264 IA' })], 'x', 1)[0].f === '1.ia.mp4', 'series: un archivo por capitulo, el que abre antes')
  ok(cs([f('001. Capítulo 1 [1080p].mp4'), f('002. Capítulo 2 [1080p].mp4')], 'Gasoleros', 0) === '1x1 | 1x2' && cs([f('90210 - 03 [720p].mp4')], '90210', 2) === '2x3' && cs([f('Temporada 2/Ep 5 El viaje.mp4')], 'X', 1) === '2x5 El viaje' && cs([f('Tres Acordes - T04E03El viaje.mp4')], 'Tres Acordes', 4) === '4x3 El viaje', 'series: numero de capitulo en los formatos comunes')
  ok(cs([f('El comienzo.mp4'), f('La fuga.mp4'), f('Regreso.mp4')], 'X', 0) === '1x1 El comienzo | 1x2 La fuga | 1x3 Regreso', 'series: sin numeros manda el orden')
  const js = async u => /advancedsearch/.test(u) ? { response: { docs: [{ identifier: 'bien', title: 'Serie Buena Temporada 1', language: 'spa', downloads: 50 }, { identifier: 'otra', title: 'Serie Buena Temporada 1 HD', language: 'spa', downloads: 5 }, { identifier: 'corta', title: 'Serie Corta Temporada 1', language: 'spa', downloads: 40 }] } } : { metadata: {}, files: /corta/.test(u) ? [f('1.mp4')] : [1, 2, 3, 4, 5, 6, 7].map(n => f('Capitulo ' + n + '.mp4')) }
  const st = {}, l = [], dep = { json: js, tmdb: null, tengo: new Set(), total: 0, agregar: x => { l.push(x); return true } }
  S.ronda(st, dep, { ahora: 1e12, consultas: 1, fichas: 5 }).then(async r => {
    const si = CatS.serieInfo({ t: l[0].titulo }); ok(r.series === 1 && l.length === 7 && si.n === 'Buena' && si.t === 1 && si.e === 1 && l[0].url === 'https://archive.org/download/bien/Capitulo%201.mp4' && r.descartadas === 1, 'series: una copia por temporada, y fuera las que no llegan a tres capitulos')
    const r2 = await S.ronda(st, dep, { ahora: 1e12 + 9e5, consultas: 1, fichas: 5 }); ok(r2.capitulos === 0 && l.length === 7, 'series: lo ya visto no se repite')
    const r3 = await S.ronda({}, Object.assign({}, dep, { json: async () => { const e = new Error('HTTP 429'); e.status = 429; throw e } }), { ahora: 1e12, consultas: 2 }); ok(r3.errores > 0 && r3.fichas === 0, 'series: ante un limite se detiene')
  }).catch(e => { console.error('series:', e); process.exitCode = 1 })
}
{ // series: se amplia y se recupera sola
  const S = require('./series.cjs'), ep = (n, t, e, id, malo) => ({ n, t, e, id, titulo: n + ' - T' + t + ' E0' + e + ' - Nombre ' + e, malo: !!malo })
  const tm = S.temporadas([1, 2, 3].flatMap(e => [ep('Alfa', 1, e, 'a1', true), ep('Beta', 1, e, 'b1'), ep('Beta', 1, e, 'b2'), ep('Beta', 3, e, 'b3'), ep('Gama', 1, e, 'g1')]))
  ok(tm.get('alfa|1').riesgo && !tm.get('beta|1').riesgo && tm.get('beta|1').copias === 2 && tm.get('gama|1').copias === 1, 'series: sabe que temporadas estan en riesgo y cuales tienen repuesto')
  const e0 = { obj: {}, deseo: { l: [['Delta', 1], ['Beta', 0]] } }, ob = S.objetivos(tm, e0, 1e12, 4); ok(ob[0].n === 'Alfa' && ob[0].por === 'riesgo' && ['deseo Delta', 'hueco Beta', 'copia Gama'].every(x => ob.some(o => o.por + ' ' + o.n === x)), 'series: primero lo caido, luego lo pedido, lo que falta y los repuestos')
  ok(S.esfuerzo({ cola: {}, ritmo: 2 }).consultas > S.esfuerzo({ cola: Object.fromEntries(Array.from({ length: 900 }, (_, i) => [i, 1])), ritmo: 1 }).consultas && S.esfuerzo({ ritmo: 0.4 }).fichas === 6 && S.esfuerzo({ secas: 5 }).objetivos > S.esfuerzo({}).objetivos, 'series: ajusta solo cuanto buscar')
  const ap = { apr: {}, tem: {} }; for (let k = 0; k < 3; k++) S.aprender(ap, { creator: 'Canal Retro', collection: ['opensource_movies', 'series-retro'], subject: 'anime clasico;serie' }, 1); const qa = Object.keys(ap.apr).join('\n'); ok(/creator:\("Canal Retro"\)/.test(qa) && /collection:\(series-retro\)/.test(qa) && !/opensource/.test(qa) && /subject:\("anime clasico"\)/.test(qa), 'series: crea busquedas nuevas a partir de lo que sirvio')
  const st = { seriesBusq: { res: { 'alfa|1': [['copia-alfa', 'Alfa Temporada 1']] }, vistos: { 'copia-alfa': 9e15 } } }, l = [], fl = [1, 2, 3, 4, 5, 6].map(n => ({ name: 'Capitulo ' + n + '.mp4', size: '90000000', length: '1400' }))
  S.ronda(st, { json: async u => /advancedsearch/.test(u) ? { response: { docs: [] } } : { metadata: {}, files: fl }, tmdb: null, tengo: new Set(['alfa|1']), temps: tm, total: 0, agregar: x => { l.push(x); return true } }, { ahora: 1e12, consultas: 1 }).then(r => ok(r.recuperadas[0] === 'Alfa T1' && l[0].titulo === 'Alfa - T1 E01 - Nombre 1' && /copia-alfa/.test(l[0].url), 'series: una temporada caida se repone de la reserva en la misma ronda')).catch(e => { console.error('series:', e); process.exitCode = 1 })
}
{ // supervisor de motores
  const V = require('./supervisor.cjs'), st = {}
  ;(async () => {
    let n = 0; const r1 = await V.vigilar(st, 'a', async () => { if (!n++) throw new Error('x'); return 7 }, { espera: 1 }); ok(r1 === 7 && st.motores.a.estado === 'recuperado', 'supervisor: reintenta y se recupera')
    const r2 = await V.vigilar(st, 'b', () => new Promise(() => {}), { ms: 20, respaldo: 'viejo' }); ok(r2 === 'viejo' && /tiempo maximo/.test(st.motores.b.error), 'supervisor: un motor colgado no detiene la ronda')
    let c = 0; const mal = () => V.vigilar(st, 'c', () => { c++; throw new Error('y') }, { espera: 1, reintentos: 0, ahora: 1000 }); await mal(); await mal(); await mal(); await mal(); ok(c === 3 && st.motores.c.hasta > 1000, 'supervisor: tras tres fallos descansa')
    await V.vigilar(st, 'c', () => 1, { ahora: st.motores.c.hasta + 1 }); ok(st.motores.c.fallos === 0, 'supervisor: vuelve solo cuando el motor responde')
  })().catch(e => { console.error('supervisor:', e); process.exitCode = 1 })
  const caso = (k, u, motivo) => ({ it: { url: u, ok: motivo ? 5 : 99, fails: motivo ? 1 : 0, checked: 99, motivo }, antes: { ok: 5, fails: 0, checked: 5, motivo: '' }, motivo })
  const l = Array.from({ length: 10 }, (_, k) => caso(k, 'http://a.caido.com/' + k, 'tiempo_agotado')).concat(Array.from({ length: 20 }, (_, k) => caso(k, 'http://s' + k + '.sano.net/', k < 2 ? 'no_encontrado' : '')))
  const s2 = {}, r = V.cortes(s2, l, 1e12); ok(r.servidores[0] === 'caido.com' && !r.general && r.perdonados === 10 && l[0].it.fails === 0 && l[10].it.fails === 1, 'supervisor: si cae un servidor entero no castiga sus enlaces, y un enlace muerto si cuenta')
  const g = Array.from({ length: 60 }, (_, k) => caso(k, 'http://x' + k + '.com/', k < 50 ? 'sin_respuesta' : '')); ok(V.cortes({}, g, 1e12).general && g[0].it.fails === 0, 'supervisor: reconoce un corte de internet')
  ok(V.cortes({ cortes: { 'caido.com': 1 } }, [...Array(10)].map((_, k) => caso(k, 'http://a.caido.com/' + k, 'tiempo_agotado')), 1e12).perdonados === 0, 'supervisor: una caida de mas de tres dias ya cuenta como fallo')
  const cat = (t, k) => Array.from({ length: k }, (_, i) => ({ u: t + i, k: t })), nuevo = cat('tv', 100).concat(cat('serie', 10)), e = {}, rs = V.escudo(e, nuevo, cat('tv', 100).concat(cat('serie', 80)), x => x.k, x => x.u !== 'serie79', 1e12)
  ok(rs.serie.conservados === 69 && !rs.tv && nuevo.length === 179 && V.escudo({ serie: 1, escudo: { serie: { desde: 1, habia: 80 } } }, cat('serie', 10), cat('serie', 80), x => x.k, () => true, 1e12).serie === undefined, 'supervisor: si un tipo se desploma conserva lo anterior, por tiempo limitado')
}
{ // app Samsung: el paquete sale completo y el codigo no usa sintaxis que las TV de 2017 a 2019 no entienden
  const nv = require('./nucleo.cjs').version, vb = { codigo: 31, nombre: '3.1', url: 'https://github.com/jmbozo/iptv-lista/releases/download/orbita-3.1/Orbita.apk', sha256: 'a'.repeat(64) }, vj = o => JSON.stringify({ android: Object.assign({}, vb, o) })
  ok(nv(vj({})).android.codigo === 31 && nv(vj({ url: 'https://otro.sitio/Orbita.apk' })) === null && nv(vj({ sha256: 'x' })) === null && nv('roto') === null, 'nucleo: version de la app solo desde las publicaciones del proyecto y con huella')
  const tzd = require('fs').readFileSync('./tizen/datos.js', 'utf8').match(/function reglas\(\) \{[\s\S]*?\n  \}/)[0], tzr = n => new Function('nucleo', tzd + '; return reglas()')(n)
  ok(tzr({ reproduccion: { reintentoSeg: [3, 9], intentos: 4, estancadoSeg: 20 } }).esperas.join() === '3,9' && tzr({ reproduccion: { intentos: 4 } }).intentos === 4 && tzr(null).intentos === 12 && tzr({ reproduccion: { reintentoSeg: ['x'], estancadoSeg: 0 } }).estancado === 10, 'tizen: sigue las reglas de reproduccion del nucleo y tiene valores de reserva')
  const Tz = require('./tizen/empaquetar.cjs'), fz = require('fs'), w = Tz.armar()
  ok(w.readUInt32LE(0) === 0x04034b50 && w.readUInt16LE(w.length - 12) === Tz.ARCHIVOS.length && Tz.ARCHIVOS.every(a => w.includes(Buffer.from(a))), 'tizen: paquete .wgt con todos sus archivos')
  const js = Tz.ARCHIVOS.filter(a => /\.js$/.test(a)).map(a => fz.readFileSync('./tizen/' + a, 'utf8')).join('\n').replace(/^\s*\/\/.*$/gm, '')
  // En la TV hay webapis.avplay y se ejecuta codigo que el navegador nunca toca: el reproductor debe arrancar igual (1.3.0 quedo en negro).
  { const falso = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : falso(), apply: () => falso(), set: () => true }), v = []
    const win = { webapis: { avplay: { getState: () => 'NONE' } }, tizen: { tvaudiocontrol: { setVolume: x => v.push(x), getVolume: () => 10 } } }
    let m = null; try { m = new Function('window', 'document', 'localStorage', fz.readFileSync('./tizen/reproductor.js', 'utf8') + '; return Motor')(win, { getElementById: falso }, { getItem: () => '14', setItem() {}, removeItem() {} }) } catch (e) { console.log(e.message) }
    ok(m && m.nativo === true && v.join() === '14', 'tizen: el reproductor arranca en una TV real y repone el volumen') }
  // Actualizacion sola: lo publicado coincide con el codigo y la huella que calcula la TV es la misma que la de Node.
  { // fuentes: la lista no se llena de listas que no aportan
    const F = require('./fuentes.cjs'), T0 = 1.8e12, viejo = T0 - 5 * 864e5, st = { feeds: {} }, it = {}
    const f = (u, o) => { st.feeds[u] = Object.assign({ url: u, confianza: 0, first: viejo, last: T0 - 36e5, rondas: 9, agregados: 0, motivo: '' }, o) }
    f('vacia'); f('nueva', { first: T0, rondas: 1 }); f('buena', { validos: 1 }); f('mala'); f('limite', { motivo: 'limite' }); f('fija', { confianza: 2 }); f('dio', { agregados: 3 }); f('virgen', { last: 0, rondas: 0 })
    it.a = { fuente: 'buena', ok: 1, checked: 1 }; it.b = { fuente: 'mala', fails: 3, checked: 1 }
    const r = F.depurar(st, it, T0, 100)
    ok(r.vacias === 1 && r.flojas === 0 && !st.feeds.vacia && Object.keys(st.feeds).length === 7, 'fuentes: sale solo la que se leyo varias veces sin aportar')
    ok(F.descartada(st, 'vacia', T0) && !F.descartada(st, 'buena', T0) && !F.descartada(st, 'vacia', T0 + 16 * 864e5), 'fuentes: la descartada descansa dos semanas y puede volver')
    ok(F.ordenar([st.feeds.mala, st.feeds.buena, st.feeds.virgen], T0).map(x => x.url).join() === 'virgen,buena,mala', 'fuentes: primero las nuevas y luego las que rinden')
    const r2 = F.depurar(st, it, T0, 7); ok(r2.flojas === 1 && !st.feeds.mala && st.feeds.buena && st.feeds.fija, 'fuentes: con la lista llena sale la de peor rendimiento, nunca una buena ni una fija')
  }
  { // vigia: un motor que trabaja y no trae nada se detecta, se remedia y se reintenta solo
    const W = require('./vigia.cjs'), s = {}, H = 36e5; let t = 1.8e12, r; const pasa = (n, o) => { for (let i = 0; i < n; i++) { t += 48e4; r = W.anotar(s, [Object.assign({ id: 'A', busco: true, trajo: 0 }, o)], t) } return r }
    pasa(11); ok(!r.cero.length && !W.explorar(s), 'vigia: unas pocas rondas en cero son normales')
    pasa(1); ok(r.remedios[0].remedio === 'explorar' && W.explorar(s), 'vigia: 12 rondas en cero: explora otras busquedas')
    pasa(4); const d1 = r.remedios[0].hastaMin; t += H; const libre = !W.descansa(s, 'A', t); pasa(1); ok(d1 === 60 && libre && r.remedios[0].hastaMin === 120 && W.descansa(s, 'A', t + H) && !r.aviso, 'vigia: descansa, vuelve a intentar y si sigue en cero descansa mas')
    pasa(1, { busco: false }); ok(!r.remedios.length, 'vigia: una ronda en que no busco no cuenta')
    pasa(1, { trajo: 3 }); ok(r.volvieron[0] === 'A' && !W.descansa(s, 'A', t) && !r.cero.length, 'vigia: si trae algo, todo vuelve a lo normal')
    pasa(3, { lleno: true }); ok(r.remedios[0].remedio === 'lugar' && !W.descansa(s, 'A', t) && W.pideLugar(s, 'A') === 1 && W.pideLugar(s, 'A') === 0, 'vigia: tope lleno: pide lugar una vez y no descansa')
    pasa(12, { lleno: true }); ok(/Tope lleno/.test(r.aviso), 'vigia: si no se destraba tras varios remedios, avisa')
    // El estancamiento real: 10.000 fuentes, ninguna vacia ni retirada, nada entra.
    const F = require('./fuentes.cjs'), st = { feeds: {}, vigia: { L: { nivel: 1, lugar: true } } }, it = {}; for (let i = 0; i < 1000; i++) { st.feeds['f' + i] = { url: 'f' + i, confianza: 0, first: 1, last: 2, rondas: 9 }; it['u' + i] = i < 100 ? { fuente: 'f' + i, ok: 1, checked: 1 } : { fuente: 'f' + i, fails: 3, checked: 1 } }
    const q = F.depurar(st, it, 1.8e12, 1000, W.pideLugar(st, 'L')); ok(q.libres === 200 && st.feeds.f0 && st.feeds.f99, 'vigia: con la lista llena hace el doble de lugar sin tocar las buenas')
  }
  { // estado-vivo: la memoria se sube una vez por hora y nunca se vuelve a una anterior
    const E = require('./estado-vivo.cjs'), fs = require('fs'), os = require('os'), p = require('path'), b = fs.mkdtempSync(p.join(os.tmpdir(), 'ev-')), r = p.join(b, 'r'); fs.mkdirSync(r)
    const g = p.join(r, 'generador-estado.json'), pone = n => fs.writeFileSync(g, JSON.stringify({ round: n })), t = 1.8e12
    pone(5); const a = E.guardar(b, r, t); pone(6); const c = E.guardar(b, r, t + 6e5); pone(5); const d = E.traer(b, r), e = E.ronda(g); pone(9); const h = E.traer(b, r)
    fs.writeFileSync(p.join(b, 'estado-vivo.json'), '{"round":50'); const i = E.traer(b, r); const j = E.guardar(b, r, t + 36e5)
    ok(a === 'publica' && c === 'espera' && d === 'viva' && e === 6 && h === 'publicada' && i === 'publicada' && j === 'publica', 'estado-vivo: sube cada hora, sigue con la mas nueva y descarta una copia a medias'); fs.rmSync(b, { recursive: true })
  }
  { // tizen: recuerda la copia que funciono mientras la principal no cambie
    const g = {}, src = require('fs').readFileSync('./tizen/datos.js', 'utf8'), f = src.slice(src.indexOf('  function copia(p)'), src.indexOf('  /** Si esta TV sabe decir las lineas'))
    const reloj = { t: 1e12 }, D = new Function('leer', 'poner', 'Date', f + '; return { copia, sirvio, fallo }')((k, d) => g[k] || d, (k, v) => { g[k] = v }, { now: () => reloj.t })
    D.sirvio('hd', '360'); const a = D.copia('hd'), nueva = D.copia('hd-mejor'); reloj.t += 9e7; const vence = D.copia('hd')
    D.sirvio('hd', '360'); D.fallo('hd', 'otra'); const queda = D.copia('hd'); D.fallo('hd', '360'); const cae = D.copia('hd'); D.sirvio('hd', '360'); D.sirvio('hd', 'hd')
    ok(a === '360' && !nueva && !vence && queda === '360' && !cae && !D.copia('hd'), 'tizen: recuerda la copia buena un dia y la suelta si falla, si hay principal nueva o si la principal vuelve')
  }
  { // tizen: el MP4 se vuelve a envolver sin las cajas que dejan la TV en negro
    const En = new Function('window', require('fs').readFileSync('./tizen/reproductor.js', 'utf8').split('// Motor de video con una sola cara')[0] + '; return Envase')({})
    const n = x => { const b = Buffer.alloc(4); b.writeInt32BE(x); return b }, cj = (id, ...l) => { const c = Buffer.concat(l.map(x => typeof x === 'number' ? n(x) : Buffer.from(x))); return Buffer.concat([n(c.length + 8), Buffer.from(id), c]) }, z = k => Buffer.alloc(k)
    const avcC = cj('avcC', [1, 0x64, 0, 0x1f, 255, 225, 0, 0]), esds = cj('esds', 0, [3, 19, 0, 1, 0, 4, 15, 64, 21, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 2, 0x11, 0x90])
    const pista = (id, tipo, lang, esc, media, stsd, tam, sitio, dur, extra) => cj('trak', cj('tkhd', [0, 0, 0, 3], 0, 0, id, z(64)), cj('edts', cj('elst', 0, 1, 1000, media, 65536)), cj('mdia', cj('mdhd', 0, 0, 0, esc, 0, lang, [0, 0]), cj('hdlr', 0, 0, tipo, z(13)), cj('minf', cj('stbl', cj('stsd', 0, 1, stsd), cj('stts', 0, 1, tam.length, dur), cj('stsc', 0, 1, 1, 1, 1), cj('stsz', 0, 0, tam.length, ...tam), cj('stco', 0, tam.length, ...sitio), ...extra))))
    const vid = c => pista(1, 'vide', [0x55, 0xc4], 24000, 1001, cj(c, z(78), avcC), [10, 20, 30, 40], [100, 115, 140, 175], 24000, [cj('stss', 0, 2, 1, 3), cj('ctts', 0, 1, 4, 1001)])
    const son = pista(2, 'soun', [0x4e, 0x61], 48000, 0, cj('mp4a', z(28), esds), [5, 5, 5, 5], [110, 135, 170, 215], 48000, [])
    const mv = c => new Uint8Array(cj('moov', cj('mvhd', 0, 0, 0, 1000, 4000, z(80)), vid(c), son, cj('pssh', z(40)))), m = En.leer(mv('avc1'), () => true)
    ok(m && m.v.mime === 'video/mp4; codecs="avc1.64001f"' && m.a.mime === 'audio/mp4; codecs="mp4a.40.2"' && m.v.n === 4 && m.v.sitio[3] === 175 && m.v.corre === 0 && m.a.corre === 2002, 'envase: lee pistas, codec, posiciones y desfase de imagen y sonido')
    ok(En.clave(m.v, 1.5) === 0 && En.clave(m.v, 3.5) === 2 && En.clave(m.v, 99) === 2, 'envase: para saltar parte de un cuadro completo')
    const ini = Buffer.from(En.inicio(m, m.v)), tr = Buffer.from(En.trozo(m.v, 2, 4, 1, (p, k) => new Uint8Array(k).fill(p & 255)))
    ok(ini.includes('mvex') && ini.includes('avcC') && !ini.includes('pssh') && ini.readUInt32BE(0) + ini.readUInt32BE(ini.readUInt32BE(0)) === ini.length, 'envase: cabecera nueva sin restos de proteccion')
    const q = tr.readUInt32BE(0); ok(tr.readUInt32BE(q) === 78 && tr[q + 8] === 140 && tr[q + 38] === 175 && tr.readUInt32BE(tr.indexOf('trun') + 12) === q + 8 && tr.readUInt32BE(tr.indexOf('tfdt') + 12) === 48000, 'envase: pedazo con sus cuadros y su tiempo')
    ok(En.leer(mv('encv'), () => true) === null, 'envase: un video cifrado de verdad se rechaza')
  }
  { const P = require('./tizen/publicar.cjs').armar(), av = JSON.parse(fz.readFileSync('./app-version.json', 'utf8')).samsung, doc = { write() {}, addEventListener() {}, documentElement: { classList: { contains: () => false } } }
    const A = new Function('window', 'document', 'localStorage', 'setTimeout', fz.readFileSync('./tizen/arranque.js', 'utf8') + '; return Arranque')({ addEventListener() {} }, doc, { getItem: () => null, setItem() {}, removeItem() {} }, () => 0)
    ok(A.firmaDe(P.p) === P.sha256 && A.version === P.p.nombre, 'tizen: la huella y la version de la actualizacion coinciden')
    const pub = av && JSON.parse(fz.readFileSync('./tizen/paquete-' + av.codigo + '.json', 'utf8')); ok(pub && pub.codigo === av.codigo && A.firmaDe(pub) === av.sha256 && av.codigo <= P.p.codigo, 'tizen: el paquete publicado esta completo y con su huella')
    ok(av.codigo < P.p.codigo || av.sha256 === P.sha256, 'tizen: codigo cambiado sin publicar version nueva (subir version y correr tizen/publicar.cjs)') }
  { const Q = require('./retro.cjs'), hoy = Date.now(), c = Q.sanear({ e: 'caida', a: 'samsung', v: '1.4.0', t: hoy, x: 'TypeError https://a.b/c?k=1 \u0007<b>' + 'z'.repeat(500) }, hoy)
    ok(c && c.x.length <= 300 && !/https?:|\u0007/.test(c.x) && c.a === 'samsung' && !c.u && Q.sanear({ e: 'caida', a: 'otra', v: '1.0', x: 'x' }, hoy) === null, 'reportes: la caida se limpia y exige app y version')
    const b = Q.sanear({ u: 'http://a.b/c', e: 'ok', t: hoy, a: 'android', v: '3.5' }, hoy), vieja = Q.sanear({ u: 'http://a.b/c', e: 'ok', t: hoy }, hoy)
    ok(b.a === 'android' && b.v === '3.5' && vieja && !('a' in vieja), 'reportes: llevan app y version, y las apps viejas siguen valiendo')
    const m = Q.parsear([c, b, vieja].map(x => JSON.stringify(x)).join('\n'), hoy); ok(m.size === 1 && m.apps['samsung 1.4.0'].caidas === 1 && m.apps['android 3.5'].ok === 1, 'reportes: cuenta caidas y uso por version') }
  ok(!/\?\.[a-z(\[]|\?\?|\basync\b|\bawait\b|\.flat\(|padStart|matchAll|catch \{|(?:\{|,|\() ?\.\.\./.test(js), 'tizen: sin sintaxis nueva para TV antiguas')
}
{ // buscador de peliculas: identidad, idioma y solo obras libres
  const P = require('./peliculas.cjs'), np = x => { const r = P.nombrePeli(x); return r.l[0] + '|' + r.anio }
  ok(np('Capitana Marvel - 2019 Película completa') === 'Capitana Marvel|2019' && np('Mesa Of Lost Women -1953- subtitulado español') === 'Mesa Of Lost Women|1953' && np('1917 (2019)') === '1917|2019' && P.nombrePeli("DON'T PANIC/DIMENSIONES OCULTAS (1988)").l.includes('DIMENSIONES OCULTAS'), 'cine: separa nombre y año')
  const d = (title, x) => P.puntaje(Object.assign({ identifier: 'a', title, language: 'spa', subject: 'cine' }, x))
  ok(d('La Otra (1946)') > 0 && !d('La Otra Temporada 1') && !d('La Otra (1946) webrip') && !d('La Otra (1946)', { identifier: 'la-otra-cinecalidad' }) && !d('The Other (1946)', { language: 'eng' }) && d('The Other (1946) subtitulado español', { language: 'eng' }) > 0 && !d('La Otra (1946)', { subject: 'cine erotico' }), 'cine: solo peliculas en español o subtituladas, sin series, adultos ni copias pirata')
  const cc = { licenseurl: 'http://creativecommons.org/licenses/by/4.0/' }
  ok(P.libre(cc, 2013, {}) && P.libre({}, 1925, {}) && !P.libre({}, 1950, {}) && !P.libre(cc, 2023, { revenue: 1e9 }), 'cine: solo licencia abierta o dominio publico, y no cree licencias de cine comercial')
  const v = (name, length, size) => ({ name, length, size: size || 7e8, format: 'h.264' })
  ok(P.archivo([v('p.mp4', '5400'), v('p.ia.mp4', '5400')]).f === 'p.ia.mp4' && P.archivo([v('a.mp4', '5400'), v('b.mp4', '5400')]) === null && P.archivo([v('a.mp4', '600')]) === null, 'cine: un solo video largo por ficha')
  ok(P.calza(5400, 90, false) && !P.calza(5400, 110, false) && P.calza(0, 90, true) && !P.calza(0, 90, false), 'cine: sin año la duracion debe calzar')
  const it = [], st = {}, ficha = { metadata: Object.assign({ title: 'x' }, cc), files: [v('p.mp4', '5400')] }
  P.ronda(st, { json: async u => /advancedsearch/.test(u) ? { response: { docs: [{ identifier: 'otra', title: 'La Otra (1946)', language: 'spa', subject: 'cine', downloads: 10 }] } } : ficha, tmdb: async () => ({ results: [{ id: 1, title: 'La otra', original_title: 'La otra', release_date: '1946-01-01' }] }), detalle: async () => ({ runtime: 90 }), agregar: x => { it.push(x); return true } }, { consultas: 1, fichas: 5 })
    .then(r => ok(r.peliculas === 1 && it[0].titulo === 'La otra (1946)' && it[0].url === 'https://archive.org/download/otra/p.mp4' && !Object.keys(st.pelisBusq.cola).length, 'cine: una pasada suma la pelicula confirmada')).catch(e => { console.error('cine:', e); process.exitCode = 1 })
  const st2 = {}; P.ronda(st2, { json: async u => /advancedsearch/.test(u) ? { response: { docs: [{ identifier: 'otra', title: 'La Otra (1946)', language: 'spa', subject: 'cine' }] } } : ficha, tmdb: async () => { throw new Error('caido') }, detalle: async () => null, agregar: () => true }, { consultas: 1 })
    .then(r => ok(r.peliculas === 0 && st2.pelisBusq.cola.otra, 'cine: si TMDB cae, la ficha espera en la cola')).catch(e => { console.error('cine:', e); process.exitCode = 1 })
}
{ // idioma: "television" en ingles y subtitulos de otro idioma no prueban español
  const b = (g0, t, u) => g.bloqueado(g0, t, 'https://x/l.m3u', '', u, 'Internacional')
  ok(b('Classic TV', 'Jack Benny Television Special (1961)', 'http://a/x.mp4') && b('Películas', 'Esperalia (Russian Subs) (1983)', 'http://a/x.mp4') && b('Peliculas', 'Heretic (2024) [Eng]', 'http://a/x.mkv'), 'idioma: rechaza peliculas en otro idioma')
  ok(!b('Películas', 'Heretic (2024)', 'http://a/x.mp4') && !b('TV', 'Milenio Television', 'http://a/x.m3u8') && !b('Classic TV', 'Televisión Nacional (1980)', 'http://a/x.mp4') && !b('Películas', 'Heretic (2024) sub español', 'http://a/x.mp4'), 'idioma: conserva lo que si es')
  const r = g.rendimientoFuentes({ a: { fuente: 'f', checked: 1, ok: 1 }, b: { fuente: 'f', checked: 1, ok: 0 }, c: { fuente: 'f', checked: 0, ok: 0 } }).get('f'); ok(r[0] === 2 && r[1] === 1, 'fuentes: rendimiento en una sola pasada')
}
{ // reparto del esfuerzo entre tipos
  const R = require('./reparto.cjs'), H = 3600000, mem = { tv: { probados: 3000, buenos: 30 }, peliculas: { probados: 300, buenos: 25 }, series: { probados: 7000, buenos: 6700 } }, suma = p => p.tv + p.peliculas + p.series
  const a = R.partes(mem, { tv: 8000, peliculas: 65, series: 11000 }, 700), b = R.partes(mem, { tv: 8000, peliculas: 65, series: 0 }, 700), c = R.partes(null, { tv: 0, peliculas: 0, series: 0 }, 700), d = R.partes(mem, { tv: 8000, peliculas: 65, series: 11000 }, 700, { series: 0 })
  ok(a.series > 0.55 && a.tv >= 0.2 && a.peliculas >= 0.2 && b.series === 0.15 && d.series === 0.15 && [a, b, c, d].every(p => Math.abs(suma(p) - 1) < 1e-9), 'reparto: mas a donde hay mas por ganar, con minimo para todos')
  ok(R.orden(mem)[0] === 'series' && R.orden(mem, { series: 0.01 })[0] === 'peliculas', 'reparto: lo que sobra va primero a donde mas se acierta')
  const st = {}; R.aprender(st, [{ tipo: 'tv', estreno: true, bien: true }, { tipo: 'tv', estreno: true, bien: false }, { tipo: 'tv', estreno: true, perdonada: true }, { tipo: 'tv', estreno: false, bien: true }]); ok(st.reparto.tv.probados === 2 && st.reparto.tv.buenos === 1, 'reparto: solo aprende de estrenos y no de cortes')
  const t0 = 1e12, x = (h, o) => Object.assign({ ok: t0 - h * H, checked: t0 - h * H, fails: 0 }, o), l = [x(1), x(10), x(30), x(200), x(30, { fails: 1 }), x(30, { ok: 0 })], r = R.atrasados(l, t0, () => 6 * H, 1)
  ok(r.total === 2 && r.lista.length === 1 && r.lista[0] === l[2], 'reparto: primero lo que funciona y lleva mas atraso')
}
{ // una pelicula que se queda en negro se reporta con su motivo, limpio y corto
  const R = require('./retro.cjs'), T = Date.now(), r = R.sanear({ u: 'http://a.io/x.mp4', e: 'estanca', t: T, ms: 90000, a: 'samsung', v: '1.4.4', d: 'negro PLAYING <b>min 0</b> ' + 'x'.repeat(200) }, T)
  ok(r.e === 'estanca' && r.ms === 90000 && r.d.length <= 80 && /^negro PLAYING b min 0/.test(r.d) && R.sanear({ u: 'http://a.io/x', e: 'ok', t: T, d: 'web 360p' }, T).d === 'web 360p', 'retro: motivo de la pelicula en negro y con que reproductor se vio')
}
{ // medidor de peliculas: idioma real, peso y velocidad
  const M = require('./medidor.cjs'), T = Date.parse('2026-06-01T12:00:00Z'), DIA = 86400000
  const el = (id, ...h) => { const c = Buffer.concat(h.map(x => Buffer.isBuffer(x) ? x : Buffer.from(x))), t = Buffer.alloc(8); t.writeUIntBE(c.length, 2, 6); t[0] = 1; return Buffer.concat([Buffer.from(id, 'hex'), t, c]) }
  const dur = Buffer.alloc(8); dur.writeDoubleBE(6000000); const pista = (tipo, l, n) => el('ae', el('83', [tipo]), l ? el('22b59c', l) : Buffer.alloc(0), n ? el('536e', n) : Buffer.alloc(0))
  const mkv = (...p) => Buffer.concat([el('1a45dfa3', [0]), el('18538067', el('114d9b74', el('53ab', [0x16, 0x54, 0xae, 0x6b])), el('1549a966', el('2ad7b1', [0x0f, 0x42, 0x40]), el('4489', dur)), el('1654ae6b', ...p))])
  const doble = M.leerMkv(mkv(pista(1, 'und'), pista(2, 'eng'), pista(2, 'spa'))), sola = M.leerMkv(mkv(pista(2, 'eng'), pista(17, 'spa'))), muda = M.leerMkv(mkv(pista(2, ''))), nombre = M.leerMkv(mkv(pista(2, '', 'Latino 5.1')))
  ok(doble.segundos === 6000 && doble.audio.length === 2 && M.idioma(doble, 'X') === 1 && M.idioma(nombre, 'X') === 1, 'medidor: lee duracion e idioma de un mkv y no confunde el indice con las pistas')
  ok(M.idioma(sola, 'X') === 0 && M.idioma(muda, 'X') === undefined && M.idioma(sola, 'X [Latino]') === undefined && M.idioma({ audio: [{ l: 'eng', n: '' }], subs: [] }, 'X') === undefined && M.idioma({ audio: [{ l: 'eng', n: '' }], subs: [] }, 'X sub español') === 0, 'medidor: solo dice subtitulada cuando hay prueba')
  const it = (url, o) => Object.assign({ url, title: 'Peli (2015)', formato: 'mp4', fails: 0 }, o), x = (i, y, clave) => ({ it: i, y, clave: clave || i.url })
  const l = [x(it('vieja'), 1990), x(it('nueva'), 2026), x(it('sub', { title: 'Peli (2015) sub español' }), 2015), x(it('queja', { appMal: 1 }), 1990), x(it('c1'), 2000, 'k'), x(it('c2'), 2000, 'k'), x(it('hecha', { med: { t: T - 90 * DIA, es: 1, h: 720 } }), 2026), x(it('lenta', { med: { t: T - 3 * DIA, m: 6, v: 2, h: 720 } }), 2026), x(it('canal', { formato: 'hls' }), 2026)]
  ok(M.elegir(l, T, 9).lista.map(q => q.url).join() === 'queja,c1,c2,sub,nueva,lenta' && M.elegir(l, T, 2).pendientes === 4, 'medidor: mide solo donde cambia una decision; lo antiguo, unico y sin quejas no se toca')
  const r = (h, m, v, es = 1) => it('r' + h + m, { ok: 1, med: { es, h, m, v } }), A = r(480, 1), B = r(720, 2), C = r(1080, 6, 20), D2 = r(1080, 6, 8), E = r(1080, 2, undefined, 0)
  ok(M.costo(C) < M.costo(B) && M.costo(B) < M.costo(A) && M.costo(B) < M.costo(D2) && M.costo(A) < M.costo(E), 'medidor: entre las que cargan bien, primero la de mayor resolucion; la pesada solo con servidor holgado y el idioma manda')
  ok(M.masNitida(A, [A, B, C, E]) === C && M.masNitida(B, [A, D2, E]) === B && M.masNitida(it('s'), [C]).url === 's' && M.masNitida(A, [Object.assign({}, C, { fails: 1 })]) === A, 'medidor: la copia fijada cede solo ante una sana, en el mismo idioma y mas nitida')
  ok(M.elegir([x(it('c3', { med: { t: T, es: 1 } }), 2000, 'k'), x(it('c4', { med: { t: T, es: 1, h: 0 } }), 2000, 'k'), x(it('sola', { med: { t: T, es: 1 } }), 2026)], T, 9).lista.map(q => q.url).join() === 'c3,sola', 'medidor: a lo medido antes le anota la resolucion, una vez')
  const P = Object.assign(r(1080, 2), { url: 'prot' }); P.med.dr = 1; ok(M.costo(P) > M.costo(A) && M.masNitida(P, [A]) === A && M.masNitida(A, [P]) === A, 'medidor: una copia con restos de proteccion cede ante cualquier copia limpia')
  const cuadro = (w, h) => el('ae', el('83', [1]), el('e0', el('b0', [w >> 8, w & 255]), el('ba', [h >> 8, h & 255]))); ok(M.leerMkv(mkv(cuadro(1920, 800), pista(2, 'spa'))).h === 1080 && M.leerMkv(mkv(cuadro(640, 480), pista(2, 'spa'))).h === 480, 'medidor: resolucion de un mkv, tambien panoramica')
  const its = { pes: it('pes', { med: { es: 1, m: 8, v: 3 } }), liv: it('liv', { med: { es: 1, m: 2 } }), ing: it('ing', { med: { es: 0, m: 1 } }), otra: it('otra', { title: 'Peli (2016) sub' }) }
  const d = [{ t: 'Peli (2015)', y: 2015, u: 'pes', a: ['z'] }, { t: 'Peli (2015) sub español', y: 2015, u: 'ing', a: [] }, { t: 'Peli (2015) [Dual]', y: 2015, u: 'liv', a: [], ca: 70 }, { t: 'Peli (2016) sub', y: 2016, u: 'otra', a: [] }, { t: 'Canal', u: 'q', a: [] }]
  ok(M.juntar(d, u => its[u], q => q.u !== 'q') === 2 && !d[2].du && d[2].a.join() === 'pes,z,ing' && d[0].du && d[1].du && d[1].su && !d[2].su && d[3].su && !d[3].du && d.length === 5, 'medidor: al frente la doblada y liviana, las demas quedan como otras fuentes y no se quita ninguna')
  const c = require('./corto.cjs').armar([{ t: 'Peli (2015)', y: 2015, u: 'http://a/x.mp4', g: 'Películas', f: 'mp4', su: 1, dr: 1, du: 1, a: [] }]).corto.items[0]; ok(c.su === 1 && c.dr === 1 && c.du === 1, 'medidor: las marcas llegan a las apps')
  const S = {}; for (const q of [it('http://a/s', { title: 'Una historia (2026) 720p sub español', ok: T }), it('http://a/d', { title: 'Doblada (2026)', ok: T, med: { es: 1 } }), it('http://a/d2', { title: 'Doblada (2026)', ok: T })]) S[q.url] = q
  const o = g.titulosObjetivo(S, {}, T, q => q, () => 'peliculas', {}, 5), visto = {}; visto[S['http://a/s'].title] = T - 3 * DIA
  ok(o.length === 1 && o[0].sub && o[0].titulo === 'Una historia' && !g.titulosObjetivo(S, {}, T, q => q, () => 'peliculas', visto, 5).length, 'medidor: a la que solo esta subtitulada se le busca copia doblada, una vez por semana')
}
{ // la pelicula de una sola copia que se pega en la TV va antes en la busqueda de otra copia
  const T = Date.now(), S = {}; for (const [u, y, o] of [['http://a/n', 2026, {}], ['http://a/q', 1999, { appMal: 1 }], ['http://a/l', 1998, { med: { m: 6, v: 2 } }]]) S[u] = Object.assign({ url: u, title: 'Pelicula ' + u.slice(-1).repeat(5) + ' (' + y + ')', year: y, ok: T, fails: 0 }, o)
  const o = g.titulosObjetivo(S, {}, T, q => q, () => 'peliculas', {}, 5)
  ok(o.length === 3 && o[0].queja && o[1].queja && !o[2].queja, 'objetivo: primero las peliculas que se pegan')
}
{ // copias livianas y servidores gemelos de Internet Archive
  const L = require('./livianas.cjs'), u = 'https://archive.org/download/cosa/Peli%20Uno.mkv', p = L.partes(u)
  const F = { d1: 'ia601.us.archive.org', d2: 'malo.example.com', dir: '/3/items/cosa', files: [{ name: 'Peli Uno.mkv', size: '4000000000', length: '6000' }, { name: 'Peli Uno.mp4', original: 'Peli Uno.mkv', size: '600000000', length: '6000.1' }, { name: 'corta.mp4', original: 'Peli Uno.mkv', size: '700000000', length: '900' }, { name: 'otra.mp4', original: 'Otra.mkv', size: '900000000', length: '6000' }] }
  const r = L.deFicha(F, p)
  ok(p.f === 'Peli Uno.mkv' && r.l === 'Peli Uno.mp4' && r.s.join() === 'https://ia601.us.archive.org/3/items/cosa/Peli%20Uno.mkv', 'livianas: elige la copia completa del mismo video y solo servidores de archive.org')
  ok(L.partes('https://otro.com/download/a/b.mp4') === null && !L.deFicha({}, p).l, 'livianas: otros sitios o fichas vacias no dan nada')
  ok(L.audioSirve({ audio: [{ l: 'spa', n: '' }, { l: 'eng', n: '' }] }) && !L.audioSirve({ audio: [{ l: 'eng', n: '' }, { l: 'spa', n: '' }] }) && L.audioSirve(null), 'livianas: si el original parte en ingles, la copia no sirve')
  { const b = Buffer.alloc(64); b.write('ftyp', 4, 'latin1'); L.deUrl(u, { json: () => new Promise(() => {}), rango: async x => { if (x.endsWith('.mp4')) return { b, total: 6e8, ms: 5 }; throw new Error('x') } }).then(q => ok(q.liviana === 'https://archive.org/download/cosa/Peli%20Uno.mp4', 'livianas: pide la copia por su nombre sin esperar la ficha')) }
  const mem = { [u]: { t: 1, l: 'Peli Uno.mp4' } }, d = [{ u, a: ['x'] }, { u: 'http://a.b/c.mp4' }]
  ok(L.aplicar(d, mem) === 1 && d[0].a.join() === 'https://archive.org/download/cosa/Peli%20Uno.mp4,x' && L.aplicar(d, mem) === 0, 'livianas: queda de otra fuente una sola vez')
  L.ronda([{ u, y: 2026 }, { u: u.replace('cosa', 'dos'), y: 2020 }], {}, { ahora: Date.now(), hilos: 1, json: async () => { throw new Error('HTTP 429') }, rango: async () => null }).then(q => ok(q.calma && q.fallas === 1 && q.pendientes === 2, 'livianas: si el sitio pide calma, no insiste'))
}
{ // busqueda urgente de otra copia
  const U = require('./urgente.cjs'), T = Date.now(), it = (url, title, o) => Object.assign({ url, title, year: +/\d{4}/.exec(title)[0], checked: T, ok: 0, fails: 0 }, o)
  const P = [it('http://a.io/1.mp4', 'Peli (2015)', { ok: T }), it('http://b.io/2.mkv', 'PELI (2015) [Latino]', { checked: 0 }), it('http://c.io/3.mp4', 'Movie (2015)', { checked: 0 }), it('http://d.io/4.mp4', 'Peli (2015)', { fails: 9, motivo: 'no_encontrado' }), it('http://e.io/5.mp4', 'Peli (1990)', { checked: 0 }), ...Array.from({ length: 40 }, (_, k) => k).map(k => it('http://muerta.io/' + k + '.mp4', 'Peli (2015)', { fails: 1, motivo: 'sin_respuesta' }))]
  const titulosEs = { 'peli|2015': { n: 'Peli', p: '/x.jpg' }, 'movie|2015': { n: '', p: '/x.jpg' } }, o = { anio: x => x.year, titulosEs, esPeli: () => true }
  const I = U.indice([{ t: 'Peli (2015)', y: 2015, u: 'http://a.io/1.mp4', a: [] }], P, o)
  ok(Object.values(I).join() === 'http://b.io/2.mkv,http://c.io/3.mp4', 'urgente: junta la misma pelicula con otro nombre y descarta otro año, enlaces muertos y servidores muertos')
  const dS = [{ u: 'p', a: [] }], iS = { p: ['s', 'm', 'q'] }, sS = { s: { ok: T, fails: 0, title: 'X' }, m: { ok: 0, fails: 2, title: 'X' }, q: { ok: T, fails: 0, title: 'X sub español' } }
  ok(U.sumar(dS, iS, u => sS[u]) === 1 && dS[0].a.join() === 's' && iS.p.join() === 'm,q', 'urgente: la copia sana conocida queda de respaldo fijo; la subtitulada y la caida no')
  ok(U.faltos(P.slice(0, 5), o).map(x => x.url).sort().join() === 'http://b.io/2.mkv,http://c.io/3.mp4', 'urgente: lo que falta probar de las que tienen una sola copia')
  const items = {}; for (const x of P) items[x.url] = Object.assign({}, x, { checked: T - 1000 })
  ok(U.aplicar(JSON.stringify({ t: T, u: 'http://b.io/2.mkv', med: { t: T, gb: 1, es: 1 } }) + '\nbasura\n' + JSON.stringify({ t: T, u: 'http://no.existe/x.mp4' }), items, T) === 1 && items['http://b.io/2.mkv'].ok === T && items['http://b.io/2.mkv'].med.es === 1, 'urgente: lo hallado queda como respaldo y no se inventan enlaces')
  const ftyp = Buffer.alloc(4096); ftyp.write('ftyp', 4, 'latin1'); const texto = async u => { if (/buena/.test(u)) return '#EXTM3U'; throw new Error('HTTP 404') }
  U.buscar(['http://x.io/mala.m3u8', 'http://y.io/buena.m3u8', 'http://z.io/a.mp4'], { de: 'http://a.io/1.mp4', texto, rango: async () => ({ b: ftyp, total: 9e8, ms: 5 }), respiro: 20 }).then(r => ok(r.urls.length === 1 && r.urls[0].u === 'http://y.io/buena.m3u8' && r.probadas === 3, 'urgente: devuelve solo lo que de verdad abre'))
  U.buscar([], {}).then(r => ok(!r.urls.length && r.ms < 50, 'urgente: sin candidatas contesta al tiro'))
}
{ // mp4: lo mismo, saltando de caja en caja; y la velocidad solo en lo pesado
  const M = require('./medidor.cjs'), caja = (n, ...h) => { const c = Buffer.concat(h), t = Buffer.alloc(8); t.writeUInt32BE(c.length + 8, 0); t.write(n, 4, 'latin1'); return Buffer.concat([t, c]) }
  const mv = Buffer.alloc(100); mv.writeUInt32BE(1000, 12); mv.writeUInt32BE(6000000, 16)
  const tk = Buffer.alloc(84); tk.writeUInt32BE(1280 * 65536, 76); tk.writeUInt32BE(536 * 65536, 80); const pista = (l, tipo) => { const md = Buffer.alloc(24), hd = Buffer.alloc(24); md.writeUInt16BE([...l].reduce((a, q) => a * 32 + q.charCodeAt(0) - 96, 0), 20); hd.write(tipo, 8, 'latin1'); return caja('trak', caja('tkhd', tk), caja('mdia', caja('mdhd', md), caja('hdlr', hd))) }
  const f = Buffer.concat([caja('ftyp', Buffer.alloc(16)), caja('mdat', Buffer.alloc(70000)), caja('moov', caja('mvhd', mv), pista('und', 'vide'), pista('eng', 'soun'), pista('spa', 'soun'), caja('pssh', Buffer.alloc(40)))])
  M.leerMp4(async (p, k) => f.slice(p, p + k), f.length, f.slice(0, 65536)).then(r => ok(r && r.dr === 1 && r.h === 720 && r.segundos === 6000 && r.audio.map(q => q.l).join() === 'eng,spa' && M.idioma(r, 'X') === 1, 'medidor: mp4 con el indice al final'))
  let pedidos = 0; const rango = total => async (u, p, k) => { pedidos++; return { b: p < f.length ? f.slice(p, p + k) : Buffer.alloc(k), total, ms: 12000 } }
  M.medir({ url: 'a', title: 'X' }, { ahora: 1, rango: rango(6e9) }).then(m => ok(m.gb === 6 && m.m === 8 && m.v === 2 && M.lenta(m), 'medidor: pesada y con servidor lento queda marcada'))
  { const nunca = (u, p, k) => u === 'z' ? new Promise(() => {}) : rango(1e9)(u, p, k), a = { url: 'y', title: 'X', formato: 'mp4', med: { t: 1, m: 5, v: 20 } }, z = { url: 'z', title: 'X', formato: 'mp4' }, t0 = Date.now()
    M.ronda([{ it: a, clave: 'k', y: 2000 }, { it: z, clave: 'k', y: 2000 }], { ahora: 2, ms: 50, gracia: 200, rango: nunca }).then(r => ok(r.medidas === 1 && a.med.h === 720 && a.med.v === 20 && Date.now() - t0 < 3000, 'medidor: una descarga colgada no se lleva la ronda, y no repite la velocidad ya medida')) }
  let juntas = 0, tope = 0; const turno = async (u, p, k) => { if (k < 1e6) return { b: p < f.length ? f.slice(p, p + k) : Buffer.alloc(k), total: 6e9, ms: 5 }; tope = Math.max(tope, ++juntas); await new Promise(r => setTimeout(r, 5)); juntas--; return { b: Buffer.alloc(k), total: 6e9, ms: p > 3e9 ? 1000 : 12000 } }
  Promise.all(['c', 'd', 'e'].map(url => M.medir({ url, title: 'X' }, { ahora: 1, rango: turno }))).then(r => ok(tope === 1 && r.every(m => m.v === 24 && !M.lenta(m)), 'medidor: velocidad de a una y una muestra lenta suelta no condena'))
  M.medir({ url: 'b', title: 'X' }, { ahora: 1, rango: rango(1e9) }).then(m => ok(m.m === 1.3 && m.v === undefined && !M.lenta(m), 'medidor: a una liviana no se le gasta la prueba de velocidad'))
}
process.on('exit', c => { if (!c) console.log('Pruebas OK:', n) }) // al salir, para contar tambien las asincronas
