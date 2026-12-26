'use strict'
// Catalogo, guia, respaldos, sinopsis y memoria del equipo. Las mismas reglas que la app Android (Datos, Local, Guia, Sinopsis, Reporte).
var D = (function () {
  const BASE = 'https://jmbozo.github.io/iptv-lista/', CONTINUAR = 'Continuar viendo', MI_LISTA = 'Mi lista'
  const ORDEN = ['Estrenos', 'Chile', 'Noticias', 'Deportes', 'Cine y series', 'Infantil', 'Música', 'Documentales y cultura', 'Novelas', 'Cocina y estilo', 'Religión', 'Variedades', 'Internacional']
  let novs = [], items = [], cats = [], nucleo = null, respaldos = null, guia = { c: {}, p: {} }, series = new Map(), porU = new Map()

  // ---- memoria: lo grande en IndexedDB, lo chico en localStorage ----
  const base = new Promise(ok => { try { const r = indexedDB.open('iptv', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); setTimeout(() => ok(null), 5000) } catch (e) { ok(null) } }) // si la TV no contesta, se sigue sin memoria
  const leerG = k => base.then(b => new Promise(ok => { if (!b) return ok(null); try { const r = b.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null) } catch (e) { ok(null) } }))
  const ponerG = (k, v) => base.then(b => { if (b) try { b.transaction('kv', 'readwrite').objectStore('kv').put(v, k) } catch (e) { /* sin espacio: se baja de nuevo */ } })
  const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v } catch (e) { return d } }
  const poner = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { /* lleno */ } }
  const bajar = (u, ms) => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', u); x.timeout = ms || 20000; x.onload = () => { if (x.status === 200) ok(x.responseText); else no(new Error('HTTP ' + x.status)) }; x.onerror = () => no(new Error('red')); x.ontimeout = () => no(new Error('tiempo')); x.send() })

  const simple = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const pod = c => c.tp === 'c', cap = c => c.tp === 'e' // podcast y capitulo de podcast
  const vod = c => !!(c.sn || c.tp && c.tp !== 'c')
  const nombre = c => c.sn || c.t
  const anio = c => (c.sn && c.sy) || c.y || 0
  const conImg = l => !!l && l.length > 8 && l.indexOf('archive.org/services/img') < 0
  const esCartel = l => !!l && /media-amazon\.com|(?:tmdb|themoviedb)\.org\/t\/p\//.test(l)
  const nota = c => c.ca ? Math.floor(c.ca / 10) + ',' + c.ca % 10 : ''
  const categoria = c => cats[c.k] || ''
  const genero = c => { const g = categoria(c); return !g || /^(Estrenos|Más películas|Más series|Clásicos|Años )/.test(g) ? (c.sn ? 'Serie' : 'Película') : g }
  /** Tamaño justo para la tarjeta: la TV no baja imagenes gigantes. */
  const chica = l => l.replace(/\/t\/p\/(?:w\d+|original)\//, '/t/p/w342/').replace(/\._V1_[^/]*\.(jpg|png)$/i, '._V1_UX342_.$1')
  const fondo = c => c.b ? 'https://image.tmdb.org/t/p/w1280' + c.b : ''

  function analizar(txt) {
    const o = JSON.parse(txt), s = new Map(), m = new Map()
    // Una pagina segura no puede abrir video http: en el navegador se muestra solo lo que si abre. La app instalada muestra todo.
    if (location.protocol === 'https:' && !(window.webapis && window.webapis.avplay)) o.items = o.items.filter(c => !/^http:/i.test(c.u))
    for (const c of o.items) { if (!m.has(c.u)) m.set(c.u, c); if (c.sn) { if (!s.has(c.sn)) s.set(c.sn, []); s.get(c.sn).push(c) } }
    s.forEach(l => l.sort((a, b) => (a.st || 1) - (b.st || 1) || (a.se || 0) - (b.se || 0)))
    items = o.items.filter(c => !c.du) /* du: otra copia de una pelicula que ya tiene tarjeta */; cats = o.cats; series = s; porU = m
    novs = (o.nov || []).filter(x => s.has(x.s)).map(x => { const c = s.get(x.s)[0]; c.sumo = x.n > 0; c.nov = x.e === 'e' ? 'Estreno' : x.e === 'c' ? (x.n === 1 ? '1 capítulo nuevo' : (x.n > 99 ? '+' + x.n + ' capítulos' : x.n + ' capítulos nuevos')) : 'Recién agregada'; return c })
  }
  // ---- podcasts: el indice trae sus filas ya ordenadas por el nucleo; los capitulos se piden al abrir ----
  let pods = [], podFilas = [], podPor = {}
  function analizarPod(t) {
    const o = JSON.parse(t), m = {}, l = o.items.map(x => ({ tp: 'c', i: x.i, t: x.t, p: x.a, l: x.l, x: x.x || '', tema: o.temas[x.g] || '', d: x.d, exp: x.e, z: x.z || '' })); if (!l.length) return
    l.forEach(x => { m[x.i] = x }); pods = l; podPor = m; podFilas = o.filas.map(f => ({ t: f.t, puesto: f.k === 'puesto', noche: !!f.n, fuente: f.i.map(k => l[k]).filter(Boolean) }))
  }
  // Para dormir: z = s (sonido que se repite sin fin), m (musica suave), h (podcast de historias o meditacion). Desde las 21:00 y hasta las 6:00 sube a Inicio.
  const suelto = c => cap(c) && (c.pod.z === 's' || c.pod.z === 'm'), esNoche = () => { const h = new Date().getHours(); return h >= 21 || h < 6 }
  function deNoche() { const fs = podFilas.filter(f => f.noche), r = []; for (let k = 0; fs.some(f => k < f.fuente.length); k++) fs.forEach(f => { if (f.fuente[k]) r.push(f.fuente[k]) }); return r }
  function sincronizarPod() {
    const p = nucleo && nucleo.podcasts; if (!p || pods.length && p.rev === leer('podRev', '')) return Promise.resolve(false)
    return bajar(BASE + 'podcasts.json?' + p.rev, 30000).then(t => { analizarPod(t); ponerG('podcasts', t); poner('podRev', p.rev); return true }).catch(() => false)
  }
  const capsDe = p => bajar(BASE + 'podcasts/' + p.i + '.json?' + p.d, 20000).then(t => { const l = JSON.parse(t).caps.map(e => ({ tp: 'e', i: e.i, t: e.t, u: e.u, x: e.x || '', d: e.d, s: e.s, l: p.l, pod: p })); l.forEach(e => { e.lista = l }); return l })
  /** El siguiente mas nuevo sin escuchar (historias en orden) o, si no hay, uno anterior sin escuchar. */
  function sigueCap(c) { const l = c.lista || [], k = l.indexOf(c); if (suelto(c)) return l.length > 1 ? l[(k + 1) % l.length] : null; const no = e => avance(e) < 0.95; for (let j = k - 1; j >= 0; j--) if (no(l[j])) return l[j]; for (let j = k + 1; j < l.length; j++) if (no(l[j])) return l[j]; return null }
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  function fecha(min) { if (!min) return ''; const d = new Date(min * 6e4), h = new Date(), dia = x => Math.floor((x.getTime() - x.getTimezoneOffset() * 6e4) / 864e5), n = dia(h) - dia(d); return n <= 0 ? 'Hoy' : n === 1 ? 'Ayer' : d.getDate() + ' de ' + MESES[d.getMonth()] + (d.getFullYear() === h.getFullYear() ? '' : ' de ' + d.getFullYear()) }
  const largo = s => { const m = Math.max(1, Math.round(s / 60)); return !s ? '' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '') }
  let podRec = leer('podRec', [])
  const verCap = c => { const p = c.pod; podRec = [{ p: { tp: 'c', i: p.i, t: p.t, p: p.p, l: p.l, x: p.x, tema: p.tema, d: p.d, z: p.z }, e: { tp: 'e', i: c.i, t: c.t, u: c.u, x: c.x, d: c.d, s: c.s, l: c.l } }].concat(podRec.filter(r => r.p.i !== p.i)).slice(0, 20); poner('podRec', podRec) }
  const escuchando = () => podRec.map(r => { const e = Object.assign({}, r.e); e.pod = podPor[r.p.i] || r.p; return e }).filter(e => avance(e) < 0.95)
  function filasPod() {
    const r = [], e = escuchando(), m = miLista().filter(pod)
    if (e.length) r.push({ t: 'Seguir escuchando', items: e, cuadro: true, modo: 'avance' })
    if (m.length) r.push({ t: MI_LISTA, items: m.slice(0, 20), fuente: m, cuadro: true })
    const noche = esNoche(); podFilas.filter(f => noche && f.noche).concat(podFilas.filter(f => !(noche && f.noche))).forEach(f => r.push({ t: f.t, items: f.fuente.slice(0, f.puesto ? 10 : 20), fuente: f.fuente, cuadro: true, puesto: f.puesto }))
    return r
  }

  const revDe = n => n && n.catalogo ? n.catalogo.rev : ''

  function cargarLocal() {
    return Promise.all([leerG('corto'), leerG('nucleo'), leerG('guia'), leerG('podcasts')]).then(r => {
      try { if (r[1]) nucleo = JSON.parse(r[1]) } catch (e) { nucleo = null }
      try { if (r[2]) guia = JSON.parse(r[2]) } catch (e) { guia = { c: {}, p: {} } }
      try { if (r[3]) analizarPod(r[3]) } catch (e) { pods = [] }
      try { if (r[0]) analizar(r[0]) } catch (e) { items = [] }
      return items.length > 0
    })
  }
  /** Baja el catalogo solo si el nucleo dice que cambio. Devuelve true si hay contenido nuevo. */
  function sincronizar() {
    return bajar(BASE + 'nucleo.json?' + Date.now(), 15000).then(t => {
      const n = JSON.parse(t), igual = items.length && revDe(n) === revDe(nucleo); nucleo = n
      const cat = igual ? false : bajar(BASE + 'catalogo-corto.json?' + revDe(n), 45000).then(c => { analizar(c); respaldos = null; ponerG('corto', c); ponerG('nucleo', t); return true })
      return Promise.all([cat, sincronizarPod()]).then(r => r[0] || r[1])
    })
  }
  const cadaMin = () => Math.max(10, (nucleo && nucleo.sync && nucleo.sync.revisarCadaMin) || 16)
  /** Reglas de reproduccion del nucleo (las mismas que sigue la app Android); si faltan o vienen mal, las de siempre. */
  function reglas() {
    const r = nucleo && nucleo.reproduccion || {}, n = (v, min, max, d) => typeof v === 'number' && v >= min && v <= max ? v : d
    const e = Array.isArray(r.reintentoSeg) && r.reintentoSeg.length && r.reintentoSeg.every(x => n(x, 1, 600, 0)) ? r.reintentoSeg : [6, 12, 20, 30, 45, 60]
    return { esperas: e, intentos: n(r.intentos, 1, 50, 12), estancado: n(r.estancadoSeg, 5, 120, 10) }
  }
  function cargarGuia() { if (Date.now() - leer('guiaT', 0) < 2 * 3600e3 && Object.keys(guia.c).length) return Promise.resolve(false); return bajar(BASE + 'guia.json?' + Math.floor(Date.now() / 36e5)).then(t => { guia = JSON.parse(t); ponerG('guia', t); poner('guiaT', Date.now()); return true }) }
  function respaldosDe(c) {
    if (cap(c)) return Promise.resolve([])
    const de = () => ((respaldos && respaldos[c.i]) || []).filter(u => u !== c.u)
    if (respaldos) return Promise.resolve(de())
    return bajar(BASE + 'catalogo-respaldos.json?' + revDe(nucleo), 30000).then(t => { respaldos = JSON.parse(t); return de() }).catch(() => [])
  }

  // ---- guia ----
  const programas = c => guia.p[guia.c[c.u]] || []
  function ahora(c) { const m = Date.now() / 6e4; for (const p of programas(c)) if (p[0] <= m && p[1] > m) return { t: p[2], ini: p[0], fin: p[1], av: (m - p[0]) / Math.max(1, p[1] - p[0]) }; return null }
  const despues = (c, n) => { const m = Date.now() / 6e4; return programas(c).filter(p => p[0] > m).slice(0, n) }
  const dos = n => (n < 10 ? '0' : '') + n
  const hora = min => { const d = new Date(min * 6e4); return dos(d.getHours()) + ':' + dos(d.getMinutes()) }

  // ---- lo del usuario (vive solo en la TV) ----
  let fav = leer('fav', []), vis = leer('vis', []), prog = leer('prog', {})
  const clave = c => pod(c) ? 'c:' + c.i : cap(c) ? 'c:' + c.pod.i : c.sn ? 's:' + simple(c.sn) : c.u
  const esFav = c => fav.indexOf(clave(c)) >= 0
  const alternarFav = c => { const k = clave(c), p = fav.indexOf(k); if (p >= 0) fav.splice(p, 1); else fav.unshift(k); poner('fav', fav); return p < 0 }
  const verReciente = c => { if (suelto(c)) return; if (cap(c)) { verCap(c); return } if (!vod(c)) return; vis = [c.u].concat(vis.filter(u => u !== c.u)).slice(0, 60); poner('vis', vis) }
  const pos = c => (prog[c.u] || [0])[0]
  const avance = c => { const p = prog[c.u]; return p && p[1] > 0 && p[0] > 5000 ? Math.min(1, p[0] / p[1]) : 0 }
  const guardar = (c, p, d) => { if (!suelto(c) && d > 0 && p > 0) { prog[c.u] = [Math.round(p), Math.round(d)]; const k = Object.keys(prog); if (k.length > 800) delete prog[k[0]]; poner('prog', prog) } }
  const terminado = c => { if (suelto(c)) return; const d = (prog[c.u] || [0, 1])[1]; prog[c.u] = [d, d]; poner('prog', prog) }
  const episodios = s => series.get(s) || []
  /** El capitulo que sigue: el primero a medias o, tras lo ya visto, el primero sin ver. */
  function sigue(l) { for (const e of l) { const p = avance(e); if (p > 0 && p < 0.95) return e } let u = false; for (const e of l) { if (avance(e) >= 0.95) u = true; else if (u) return e } return l[0] }
  function falta(c) { if (c.sn) return 'T' + (c.st || 1) + ' E' + (c.se || 0); const a = avance(c); if (!a || a >= 0.95) return 'Ver de nuevo'; return quedan(c, a) }
  const quedan = (c, a) => { const m = Math.max(1, Math.round(pos(c) * (1 - a) / a / 6e4)); return m === 1 ? 'Queda 1 min' : 'Quedan ' + m + ' min' }

  // ---- filas ----
  function colapsar(l, max) { const r = [], ya = {}; for (const c of l) { if (c.sn) { if (ya[c.sn]) continue; ya[c.sn] = 1 } r.push(c); if (r.length >= max) break } if (r.length && vod(r[0])) r.sort((a, b) => anio(b) - anio(a)); return r }
  function deCat(n, s) { const k = cats.indexOf(n), con = [], sin = []; if (k >= 0) for (const c of items) { if (c.k !== k || (s === 'vivo' && vod(c)) || (s === 'pelis' && c.tp !== 'p') || (s === 'series' && !c.sn)) continue; (conImg(c.l) ? con : sin).push(c) } return con.concat(sin) }
  function mejores(s) { const l = items.filter(c => c.ca >= 70 && c.cq && (s === 'series' ? c.sn : c.tp === 'p')).sort((a, b) => b.ca - a.ca || (conImg(b.l) ? 1 : 0) - (conImg(a.l) ? 1 : 0)), ya = {}, r = []; for (const c of l) { const n = simple(nombre(c)); if (!ya[n] && r.length < 200) { ya[n] = 1; r.push(c) } } return r }
  function miLista() { const m = {}, ya = {}; for (const c of Array.from(porU.values()).concat(pods)) { const k = clave(c); if (!m[k]) m[k] = c } const r = []; for (const k of fav) if (m[k] && !ya[k]) { ya[k] = 1; r.push(m[k]) } return r }
  function continuar() { const r = [], ya = {}; for (const u of vis) { const c = porU.get(u); if (!c) continue; if (c.sn) { if (ya[c.sn]) continue; ya[c.sn] = 1; r.push(sigue(episodios(c.sn))) } else if (avance(c) < 0.95) r.push(c); if (r.length >= 20) break } return r }
  /** Primero las que sigues que sumaron capitulos; el resto en el orden del nucleo. */
  function novedades() { const mias = {}; for (const u of vis) { const c = porU.get(u); if (c && c.sn) mias[c.sn] = 1 } for (const c of miLista()) if (c.sn) mias[c.sn] = 1; const m = c => c.sumo && mias[c.sn]; return novs.filter(m).concat(novs.filter(c => !m(c))) }
  function filas(s) {
    if (s === 'podcasts') return filasPod()
    const r = []
    const mas = (t, fuente, o) => { const f = Object.assign({ t: t, fuente: fuente, items: colapsar(fuente, 20) }, o || {}); f.poster = f.items.some(vod); if (f.items.length) r.push(f) }
    if (s === 'inicio') { const v = continuar(); if (v.length) r.push({ t: CONTINUAR, items: v, poster: true, modo: 'avance' }); const m = miLista().filter(c => !pod(c)); if (m.length) r.push({ t: MI_LISTA, items: m.slice(0, 20), fuente: m, poster: m.some(vod) }); const z = esNoche() ? deNoche() : []; if (z.length) r.push({ t: 'Para dormir', items: z.slice(0, 20), fuente: z, cuadro: true }) }
    const ns = s === 'pelis' || s === 'series' ? cats : ORDEN.concat(s === 'vivo' ? cats.filter(c => ORDEN.indexOf(c) < 0) : [])
    for (const n of ns) mas(n, deCat(n, s))
    if (s === 'pelis' || s === 'series') {
      r.sort((a, b) => (b.t === 'Estrenos') - (a.t === 'Estrenos') || b.fuente.length - a.fuente.length)
      const m = mejores(s); if (m.length >= 4) r.splice(r.length && r[0].t === 'Estrenos' ? 1 : 0, 0, { t: 'Mejor calificadas', items: m.slice(0, 10), fuente: m, poster: true, puesto: true })
      if (s === 'series') { const v = novedades(); if (v.length >= 3) r.unshift({ t: 'Novedades', items: v.slice(0, 20), fuente: v, poster: true, modo: 'novedad' }) }
    }
    return r
  }
  function destacados(fs) { const r = [], ya = {}; for (let v = 0; v < 3; v++) for (const f of fs) { if (f.t === CONTINUAR || f.t === MI_LISTA) continue; let n = 0; for (const c of f.items) if (vod(c) && esCartel(c.l) && (v > 0 || c.b) && (n < 2 || v === 2) && r.length < 6 && !ya[nombre(c)]) { ya[nombre(c)] = 1; r.push(c); n++ } } return r }
  function buscar(q) { q = simple(q.trim()); const a = [], b = []; if (q.length >= 2) for (const c of items) { const n = simple(nombre(c)), p = n.indexOf(q); if (p === 0) a.push(c); else if (p > 0) b.push(c) } return colapsar(a, 200).concat(colapsar(b, 200)).filter((c, i, l) => !c.sn || l.findIndex(x => x.sn === c.sn) === i).concat(q.length >= 2 ? pods.filter(c => simple(c.t + ' ' + c.p).indexOf(q) >= 0) : []) }
  function similares(c) {
    const l = [], ya = {}, y0 = anio(c)
    for (const x of items) {
      if (x === c || (c.sn ? !x.sn || x.sn === c.sn || ya[x.sn] : x.tp !== 'p' || x.sn)) continue
      if (x.sn) ya[x.sn] = 1
      const d = Math.abs(y0 - anio(x)), p = (x.k === c.k ? 3 : 0) + (y0 && anio(x) ? (d <= 2 ? 2 : d <= 5 ? 1 : 0) : 0)
      if (p >= 2) l.push([p + (esCartel(x.l) ? 2 : conImg(x.l) ? 1 : 0), x])
    }
    return l.sort((a, b) => b[0] - a[0] || anio(b[1]) - anio(a[1])).slice(0, 20).map(x => x[1])
  }

  // ---- sinopsis de Wikipedia: solo si el titulo de la pagina calza y habla de una pelicula o serie ----
  const llano = s => simple(s).replace(/[^a-z0-9]+/g, ' ').trim()
  const TRAMA = /cuenta la|narra|relata|sigue a |sigue la |sigue las |trata sobre|gira en torno|historia de|ambientad|protagonista/
  function limpiarSin(s) {
    for (let i = 0; i < 3; i++) s = s.replace(/\s*\([^()]*\)/g, '').replace(/\s*\[[^\[\]]*\]/g, '')
    s = s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+([,.;:])/g, '$1').replace(/\s+/g, ' ').trim()
    const os = s.replace(/([a-záéíóúñü0-9»"]{2}\.) (?=[A-ZÁÉÍÓÚÑ¿¡«"])/g, '$1\n').split('\n'), a = os.filter(o => TRAMA.test(o)), b = os.filter(o => !TRAMA.test(o))
    return a.concat(b).join(' ')
  }
  function sinopsis(c) {
    const n = nombre(c).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\[[^\]]*\]/g, ' ').trim(), k = 'sin|' + llano(n) + '|' + anio(c)
    return leerG(k).then(g => {
      if (g !== null) return g
      const q = '"' + n + '" ' + (c.sn ? 'serie de televisión' : 'película') + (anio(c) ? ' ' + anio(c) : '')
      return bajar('https://es.wikipedia.org/w/api.php?origin=*&action=query&format=json&generator=search&gsrlimit=4&prop=extracts&exintro=1&explaintext=1&exsentences=4&redirects=1&gsrsearch=' + encodeURIComponent(q), 9000).then(t => {
        const j = JSON.parse(t), ps = j.query && j.query.pages ? Object.keys(j.query.pages).map(x => j.query.pages[x]).sort((a, b) => a.index - b.index) : [], b = llano(n)
        for (const p of ps) {
          const e = (p.extract || '').trim(), a = llano(p.title.replace(/\s*\([^)]*\)\s*/g, ' ')), m = e.toLowerCase()
          if (e.length < 60 || m.indexOf('puede referirse a') >= 0 || !(c.sn ? /serie|telenovela|programa|anime/ : /película|film|largometraje|cinta/).test(m)) continue
          const calza = a.length > 1 && b.length > 1 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) && Math.abs(a.length - b.length) <= Math.max(8, b.length / 2)
          if (calza || (b.length >= 5 && llano(e.slice(0, 250)).indexOf(b) >= 0)) { const r = limpiarSin(e); ponerG(k, r); return r }
        }
        return ''
      })
    }).catch(() => '')
  }

  // ---- reportes al nucleo: solo enlace, evento, hora y mecanismo. Solo aciertos: una falla de AVPlay no debe bajar un canal que en Android si abre. El navegador de pruebas no manda nada ----
  let cola = leer('cola', []), enviando = false
  function reportar(u, e, ms, c, d) { if (c && cap(c)) return; if (!window.webapis || e !== 'ok' && e !== 'abre' && e !== 'estanca') return; const o = { u: u, e: e, t: Date.now(), m: 'avplay', a: 'samsung', v: (window.Arranque || {}).version }; if (ms > 0) o.ms = Math.round(ms); if (d) o.d = d; cola.push(o); cola = cola.slice(-500); poner('cola', cola); enviar() }
  /** Copias que en esta TV se oyen pero no se ven con el reproductor principal: vale para todo ese servidor. Con v, lo anota. */
  function sinImagen(u, v) { const l = leer('sinimg', []); const s = q => q.split('/')[2]; if (v === undefined) return l.some(q => s(q) === s(u)); poner('sinimg', (v ? [u] : []).concat(l.filter(q => q !== u && (v || s(q) !== s(u)))).slice(0, 100)) }
  /** Copia que si funciono cuando la principal no: se abre directo por un dia. Va por el enlace principal: si el nucleo pone una mejor, esa manda. */
  function copia(p) { const o = leer('copias', []).filter(x => x[0] === p)[0]; return o && Math.abs(Date.now() - o[2]) < 864e5 ? o[1] : '' }
  function sirvio(p, u) { const l = leer('copias', []), hay = l.some(x => x[0] === p); if (u === p ? !hay : copia(p) === u) return; poner('copias', (u === p ? [] : [[p, u, Date.now()]]).concat(l.filter(x => x[0] !== p)).slice(0, 100)) }
  function fallo(p, u) { const l = leer('copias', []); if (l.some(x => x[0] === p && x[1] === u)) poner('copias', l.filter(x => x[0] !== p)) }
  /** Si esta TV sabe decir las lineas de imagen: entonces 0 lineas es que no se ve. */
  function daAlto(si) { if (si) { if (!leer('daAlto', 0)) poner('daAlto', 1); return true } return !!leer('daAlto', 0) }
  /** Al volver a la app se busca version nueva si ya paso media hora (el arranque por si solo espera 6). */
  function buscarPronto() { if (Date.now() - leer('buscada', 0) > 18e5) poner('buscada', 0) }
  /** Pide al nucleo otras copias de una pelicula que no carga: las prueba en el momento. Si no contesta, lista vacia. */
  function otraCopia(u) {
    const url = nucleo && nucleo.reportes && nucleo.reportes.url
    if (!window.webapis || !/^https:.*\/reporte$/.test(url || '')) return Promise.resolve([])
    return new Promise(ok => { const x = new XMLHttpRequest(); x.open('POST', url.replace(/\/reporte$/, '/otra')); x.timeout = 30000; x.setRequestHeader('Content-Type', 'text/plain'); x.onloadend = () => { let l = []; try { if (x.status === 200) l = JSON.parse(x.responseText).urls } catch (e) { /* respuesta rota */ } ok((Array.isArray(l) ? l : []).filter(q => typeof q === 'string' && /^https?:\/\//i.test(q)).slice(0, 5)) }; x.send(JSON.stringify({ u: u })) })
  }
  let abrio = false
  /** Una vez por apertura: que version es y cuanto tardo en mostrar el catalogo. */
  function reportarAbre() { if (abrio || !items.length) return; abrio = true; reportar(items[0].u, 'abre', window.performance ? performance.now() : 1000) }
  function enviar() {
    const url = nucleo && nucleo.reportes && nucleo.reportes.url
    if (enviando || !cola.length || !/^https:/.test(url || '')) return
    const n = Math.min(200, cola.length), x = new XMLHttpRequest(); enviando = true
    x.open('POST', url); x.timeout = 15000; x.setRequestHeader('Content-Type', 'text/plain'); x.onloadend = () => { enviando = false; if (x.status === 200) { cola = cola.slice(n); poner('cola', cola) } }; x.send(JSON.stringify(cola.slice(0, n)))
  }

  return { CONTINUAR, MI_LISTA, hay: () => items.length > 0, cargarLocal, sincronizar, cadaMin, reglas, cargarGuia, pod, cap, capsDe, sigueCap, escuchando, suelto, fecha, largo, respaldosDe, ahora, despues, hora, simple, vod, nombre, anio, conImg, esCartel, nota, categoria, genero, chica, fondo, esFav, alternarFav, verReciente, pos, avance, guardar, terminado, episodios, sigue, falta, quedan, colapsar, deCat, mejores, miLista, filas, destacados, buscar, similares, sinopsis, reportar, copia, sirvio, fallo, sinImagen, daAlto, buscarPronto, otraCopia, reportarAbre, enviar, dos, firma: () => fav.length + '|' + vis[0] + '|' + (prog[vis[0]] || '') + '|' + podRec.map(r => r.e.u + avance(r.e)).join() + esNoche(), reproduccion: () => (nucleo && nucleo.reproduccion) || {}, pref: (k, v) => { if (v === undefined) return leer('pref.' + k, null); poner('pref.' + k, v) } }
})()
