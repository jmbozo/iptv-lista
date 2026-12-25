// Portadas de peliculas. Sin claves: miniatura de archive.org por identificador y buscador abierto de IMDb por titulo y año.
// Funciones puras (la red se inyecta) para poder probarlas. Resultado en cache por titulo+año (aciertos 90 dias, fallos 7).
'use strict'
const DIA = 86400000
const VERSION = 2 // subir al mejorar las reglas: vuelve a buscar los titulos que no tenian cartel
const quitaTildes = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Titulo limpio para buscar: sin año, etiquetas [..], calidad, idioma ni extension.
function claveTitulo(t) {
  let s = quitaTildes(t).toLowerCase()
  s = s.replace(/\.(mp4|mkv|webm|avi|m4v)\b/g, ' ').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
  s = s.replace(/\b(19|20)\d{2}\b/g, ' ').replace(/\b(480|720|1080|2160)p\b|\b(4k|uhd|hd|fhd|hdrip|bluray|dvdrip|webrip|web-dl)\b/g, ' ')
  s = s.replace(/\b(latino|castellano|espanol|spanish|dual|audio|sub|subtitulado|subtitulada|doblada|dob|esp|lat|cast)\b/g, ' ')
  return s.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

// Miniatura que archive.org genera para cada item (siempre existe si el item tiene video).
function portadaArchive(url) {
  const m = String(url || '').match(/^https?:\/\/(?:[a-z0-9-]+\.)*archive\.org\/(?:download\/|(?:\d+\/)?items\/)([^/?#]+)\//i)
  return m ? 'https://archive.org/services/img/' + m[1] : ''
}

// Titulo para preguntar: sin las palabras que agrega quien sube el video ("Ver ... online", "VHS rip", "version extendida") y sin cortar palabras.
function consulta(titulo) {
  let s = claveTitulo(String(titulo || '').replace(/\bv(?:ersi[oó]n)?\.?\s*(?:extendida|completa)\b/gi, ' ').replace(/\s+\|.*$/, ' '))
  s = s.replace(/^ver (?=\S+ \S)/, '').replace(/\b(online|cuevana|pelicula completa|vhs|tvrip|rip|fullscreen|subtitulos?|conlogo)\b/g, ' ').replace(/\s+/g, ' ').trim()
  s = s.replace(/(\D) 1$/, '$1') // "La sirenita 1" es "La sirenita"
  return s || claveTitulo(titulo)
}
const corte = (s, n) => s.length <= n ? s : s.slice(0, n + 1).replace(/ \S*$/, '').slice(0, n)

function urlBusqueda(titulo) {
  const q = corte(consulta(titulo), 40).trim().replace(/ /g, '_')
  return q ? 'https://v2.sg.media-imdb.com/suggestion/' + q[0] + '/' + q + '.json' : ''
}

const tokens = s => new Set(claveTitulo(s).split(' ').filter(w => w.length > 1))
function similitud(a, b) {
  const A = tokens(a), B = tokens(b); if (!A.size || !B.size) return 0
  let n = 0; for (const w of A) if (B.has(w)) n++
  return n / Math.max(A.size, B.size)
}

// Numero de la entrega ("2", "III"); sin numero = 1. Evita poner el cartel de otra parte de la saga.
const ROMANO = { ii: 2, iii: 3, iv: 4, vi: 6, vii: 7, viii: 8 }
function entrega(t) {
  const n = claveTitulo(t).split(' ').map(w => /^[1-9]$/.test(w) ? +w : ROMANO[w]).filter(Boolean)
  return n.join('.') || '1'
}
const cartel = x => x.i.imageUrl.replace(/\._V1_.*$/, '._V1_UX380_.jpg')
const esPeli = x => x && x.i && x.i.imageUrl && (x.qid === 'movie' || x.qid === 'tvMovie' || x.qid === 'video' || x.q === 'feature')

// IMDb responde el titulo original ("The Little Mermaid") aunque se pregunte en español. Wikipedia en español hace de testigo:
// su pagina debe nombrar nuestro titulo y su titulo original debe ser el del candidato.
function urlWiki(titulo) {
  const q = consulta(titulo)
  return q ? 'https://es.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&prop=extracts%7Clanglinks&exintro=1&explaintext=1&exsentences=3&exlimit=4&lllang=en&lllimit=10&gsrsearch=' + encodeURIComponent(q + ' película') : ''
}
const llano = s => quitaTildes(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
function elegirConWiki(imdb, wiki, titulo, anio) {
  const nuestro = llano(consulta(titulo)), cand = ((imdb && imdb.d) || []).filter(esPeli)
  if (nuestro.length < 4 || !cand.length) return ''
  const pags = Object.values((wiki && wiki.query && wiki.query.pages) || {}).sort((a, b) => a.index - b.index)
  for (const p of pags) {
    const ext = String(p.extract || ''), ini = ' ' + llano(ext.slice(0, 450)) + ' ', pt = String(p.title || '').replace(/\([^)]*\)/g, ' ')
    if (!/pel[ií]cula|filme?\b|largometraje|cinta/i.test(ext)) continue
    if (llano(pt) !== nuestro && similitud(pt, nuestro) < 0.8 && !(nuestro.split(' ').length > 1 && ini.includes(' ' + nuestro + ' '))) continue
    const en = p.langlinks && p.langlinks[0] && p.langlinks[0]['*']
    const original = [String(en || '').replace(/\([^)]*\)/g, ' '), pt].filter(x => x.trim())
    const anios = (ext.slice(0, 450).match(/\b(?:19|20)\d{2}\b/g) || []).map(Number)
    for (const x of cand) {
      if (!original.some(o => similitud(o, x.l) >= 0.75 && entrega(o) === entrega(x.l))) continue
      if (entrega(titulo) !== entrega(x.l)) continue
      if (anio ? Math.abs(anio - (x.y || 0)) > 1 : anios.length && x.y && !anios.some(a => Math.abs(a - x.y) <= 1)) continue
      return cartel(x)
    }
  }
  return ''
}

// Formas en que Wikipedia puede tener el titulo (distingue mayusculas; los TITULOS EN MAYUSCULAS se pasan a minusculas).
function variantes(titulo) {
  let t = String(titulo || '').replace(/\.(mp4|mkv|webm|avi|m4v)\b/gi, ' ').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+\|.*$/, ' ').replace(/[#<>[\]{}|_]/g, ' ')
  t = t.replace(/^ver (?=\S+ \S)/i, '').replace(/\b(?:online|cuevana|latino|castellano|subtitulad[oa])\b/gi, ' ').replace(/\b(?:19|20)\d{2}\b(?!.*\S)/, ' ').replace(/\s+/g, ' ').replace(/^[\s\-:.]+|[\s\-:.]+$/g, '').replace(/(\D) 1$/, '$1')
  if (t.length < 2 || /\uFFFD/.test(t)) return []
  const may = s => s.charAt(0).toUpperCase() + s.slice(1), baja = may(t.toLowerCase()).replace(/\b(?:ii|iii|iv|vi|vii|viii)\b/g, w => w.toUpperCase()), base = t === t.toUpperCase() ? [baja] : [may(t), baja]
  return [...new Set(base.flatMap(b => [b, b + ' (película)']))]
}
function urlWikiLote(titulos) {
  return 'https://es.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=langlinks%7Cpageterms&wbptterms=description&lllang=en&lllimit=500&titles=' + encodeURIComponent(titulos.join('|'))
}
// De la respuesta del lote, el cartel de un titulo: su pagina (o la redireccion) es de una pelicula y su nombre original esta entre los candidatos de IMDb.
function elegirDeLote(imdb, lote, titulo, anio) {
  const q = (lote && lote.query) || {}, paso = new Map([...(q.normalized || []), ...(q.redirects || [])].map(x => [x.from, x.to]))
  const pags = new Map(Object.values(q.pages || {}).map(p => [p.title, p])), cand = ((imdb && imdb.d) || []).filter(esPeli)
  for (let v of variantes(titulo).reverse()) {
    for (let k = 0; k < 4 && paso.has(v); k++) v = paso.get(v)
    const p = pags.get(v); if (!p || p.missing !== undefined) continue
    const en = String((p.langlinks && p.langlinks[0] && p.langlinks[0]['*']) || ''), des = String((p.terms && p.terms.description && p.terms.description[0]) || '')
    if (!/pel[ií]cula|filme?\b|largometraje/i.test(des + ' ' + p.title) && !/\bfilm\)/i.test(en)) continue
    const original = [en, p.title].map(x => x.replace(/\([^)]*\)/g, ' ')).filter(x => x.trim()), ap = +((/\b(?:19|20)\d{2}\b/.exec(des) || [])[0] || 0)
    for (const x of cand) {
      if (!original.some(o => similitud(o, x.l) >= 0.75 && entrega(o) === entrega(x.l))) continue
      if (anio && Math.abs(anio - (x.y || 0)) > 1) continue
      if (!anio && ap && x.y && Math.abs(ap - x.y) > 1) continue
      return cartel(x)
    }
  }
  return ''
}

// Elige el mejor candidato del buscador o '' si no hay uno confiable. Prefiere el año exacto; un cartel equivocado es peor que ninguno.
function elegir(respuesta, titulo, anio) {
  const lista = ((respuesta && respuesta.d) || []).filter(esPeli)
  let mejor = null, mejorPuntos = 0
  lista.slice(0, 6).forEach((x, rango) => {
    const sim = Math.max(similitud(titulo, x.l), similitud(titulo, x.s || ''))
    const dy = anio && x.y ? Math.abs(anio - x.y) : 9
    let p = 0
    if (anio) {
      if (dy === 0 && (sim >= 0.34 || rango === 0)) p = 3 + sim
      else if (dy === 1 && sim >= 0.6) p = 2 + sim
      else if (sim >= 0.9) p = 1.5 // mismo titulo, año distinto: solo si es identico
    } else if (sim > 0.8 && entrega(titulo) === entrega(x.l)) p = 2 + sim
    if (p > mejorPuntos) { mejorPuntos = p; mejor = x }
  })
  return mejor ? cartel(mejor) : ''
}

// Completa las portadas que faltan. cache: objeto persistente { clave: { u, t } }. fetchJson(url) -> objeto.
async function completar(live, cache, opt) {
  const { tipoFn, anioFn, fetchJson, fetchWiki, fetchImg, ahora = Date.now(), max = 30, pausa = 350, verificar = 120, maxBusquedas = 12 } = opt
  const peliculas = live.filter(x => tipoFn(x) === 'peliculas')
  // 1) Verifica que las portadas que traen las listas carguen (aciertos se revisan cada 14 dias, fallos cada 3).
  let revisadas = 0, rotas = 0
  if (fetchImg) {
    const logos = [...new Set(peliculas.map(x => x.tvg && x.tvg.logo).filter(Boolean))]
      .filter(u => { const v = cache['_v|' + u]; return !v || ahora - v.t > (v.ok ? 14 : 3) * DIA }).slice(0, verificar)
    for (let i = 0; i < logos.length; i += 8) {
      await Promise.all(logos.slice(i, i + 8).map(async u => {
        let ok = false; try { ok = !!(await fetchImg(u)) } catch {}
        cache['_v|' + u] = { ok, t: ahora }; revisadas++; if (!ok) rotas++
      }))
    }
  }
  const logoBueno = x => { const l = x.tvg && x.tvg.logo; if (!l) return ''; const v = cache['_v|' + l]; return v && v.ok === false ? '' : l }
  const cand = peliculas.filter(x => !logoBueno(x))
  const claveDe = x => claveTitulo(x.title) + '|' + (anioFn(x) || 0)
  const pendientes = cand.filter(x => {
    const c = cache[claveDe(x)]; if (!claveTitulo(x.title)) return false
    return !c || (!c.u && c.v !== VERSION) || ahora - c.t > (c.u ? 90 : 7) * DIA // un fallo de reglas antiguas se reintenta ya
  }).sort((a, b) => (anioFn(b) || 0) - (anioFn(a) || 0))
  let hechos = 0, hallados = 0, limite = false, wiki = !!fetchWiki, porWiki = 0
  const dudosos = [], espera = ms => pausa ? new Promise(r => setTimeout(r, ms)) : null
  const vistos = new Set()
  for (const x of pendientes) {
    const k = claveDe(x); if (vistos.has(k)) continue; vistos.add(k)
    if (hechos >= max) break
    hechos++
    try {
      const u = urlBusqueda(x.title)
      const r = u ? await fetchJson(u) : null
      const img = elegir(r, x.title, anioFn(x))
      if (!img && fetchWiki && ((r && r.d) || []).some(esPeli)) { dudosos.push({ x, k, r }); continue } // se confirma con Wikipedia mas abajo
      cache[k] = { u: img, t: ahora, v: VERSION }
      if (img) hallados++
    } catch (e) {
      if (e && (e.status === 429 || e.status === 403)) { limite = true; break }
      cache[k] = { u: '', t: ahora, v: VERSION }
    }
    if (pausa) await new Promise(r => setTimeout(r, pausa))
  }
  // Confirmacion con Wikipedia: primero por lotes (12 titulos por consulta) y lo que quede, unas pocas busquedas sueltas.
  // Si pide esperar, lo pendiente queda para la proxima ronda y no cuenta como fallo.
  const poner = (d, img) => { cache[d.k] = { u: img, t: ahora, v: VERSION }; d.listo = true; if (img) { hallados++; porWiki++ } }
  for (let i = 0; wiki && i < dudosos.length; i += 12) {
    const g = dudosos.slice(i, i + 12), tit = [...new Set(g.flatMap(d => variantes(d.x.title)))].slice(0, 50)
    if (!tit.length) continue
    try {
      const l = await fetchWiki(urlWikiLote(tit))
      for (const d of g) { d.lote = true; const img = elegirDeLote(d.r, l, d.x.title, anioFn(d.x)); if (img) poner(d, img) }
    } catch { wiki = false }
    await espera(1500)
  }
  for (const d of dudosos.filter(d => !d.listo).slice(0, maxBusquedas)) {
    if (!wiki) break
    try { poner(d, elegirConWiki(d.r, await fetchWiki(urlWiki(d.x.title)), d.x.title, anioFn(d.x))) } catch { wiki = false }
    await espera(1500)
  }
  // Paso por el lote y no alcanzo la busqueda suelta: se reintenta en 2 dias, para no repetir siempre los mismos y dar turno al resto.
  for (const d of dudosos) if (!d.listo && d.lote) cache[d.k] = { u: '', t: ahora - 5 * DIA, v: VERSION }
  // Orden de preferencia al publicar: logo de la lista > cartel de IMDb > miniatura de archive.org.
  const aplicar = x => logoBueno(x) || (cache[claveDe(x)] || {}).u || portadaArchive(x.url) || ''
  return { aplicar, consultados: hechos, hallados, porWiki, wikiEspera: !!fetchWiki && !wiki, limite, revisadas, rotas, enCache: Object.keys(cache).length }
}

// ---- Series y dibujos animados ----
const esSerieImdb = x => x && x.i && x.i.imageUrl && /^tv(Mini)?Series$/.test(x.qid || '')
const esCaptura = l => !l || /archive\.org\/services\/img/.test(l)

// Nombre de la serie cuando el titulo no lo separa: "Pucca - Temporada 1 - Capitulo 24C" o "S01E26 - Quizas soñar" (se usa el nombre del archivo en archive.org).
function nombreSerie(x) {
  const t = String(x.t || '')
  let m = /^(.{2,60}?)\s*[-–|:]\s*(?:temporada|temp|season|cap[ií]tulo|episodio)\b/i.exec(t)
  if (m) return m[1].trim()
  if (/^\s*(?:s\d{1,2}\s*e\d{1,3}|\d{1,2}x\d{1,3})\b/i.test(t)) {
    m = /archive\.org\/(?:download|services\/img|(?:\d+\/)?items)\/([^/?#]+)/i.exec((x.l || '') + ' ' + (x.u || ''))
    if (m) return m[1].replace(/[-_.]+/g, ' ').replace(/\b(?:la serie|serie|temporada|completa|animada|latino|espanol|castellano|dvd|hd|\d+)\b.*$/i, s => /^la serie a/i.test(s) ? 'la serie animada' : '').trim()
  }
  return ''
}
function variantesSerie(n) {
  const v = variantes(n).filter(s => !/\(película\)$/.test(s))
  return [...new Set(v.flatMap(s => [s, s + ' (serie de televisión)', s + ' (anime)', s + ' (serie animada)']))]
}
const igual = (a, b) => llano(a) === llano(b)
// Primero el nombre identico en IMDb; si IMDb responde el original, lo confirma Wikipedia.
function elegirSerie(imdb, lote, nombre) {
  const cand = ((imdb && imdb.d) || []).filter(esSerieImdb)
  const exacto = cand.find(x => igual(x.l, nombre)) || cand.find(x => similitud(x.l, nombre) > 0.8 && entrega(x.l) === entrega(nombre))
  if (exacto) return cartel(exacto)
  const q = (lote && lote.query) || {}, paso = new Map([...(q.normalized || []), ...(q.redirects || [])].map(x => [x.from, x.to])), pags = new Map(Object.values(q.pages || {}).map(p => [p.title, p]))
  for (let v of variantesSerie(nombre).reverse()) {
    for (let k = 0; k < 4 && paso.has(v); k++) v = paso.get(v)
    const p = pags.get(v); if (!p || p.missing !== undefined) continue
    const des = String((p.terms && p.terms.description && p.terms.description[0]) || ''), en = String((p.langlinks && p.langlinks[0] && p.langlinks[0]['*']) || '')
    if (!/serie|anime|manga|telenovela|programa|dibujos|personaje/i.test(des + ' ' + p.title)) continue
    const x = cand.find(x => [en, p.title].some(o => o && similitud(o.replace(/\([^)]*\)/g, ' '), x.l) >= 0.75))
    if (x) return cartel(x)
  }
  return ''
}
// AniList (anime): solo si el nombre es identico a uno de sus titulos o sinonimos.
function elegirAnime(r, nombre) {
  const l = (r && r.data && r.data.Page && r.data.Page.media) || []
  const m = l.find(m => [m.title && m.title.romaji, m.title && m.title.english, ...(m.synonyms || [])].some(t => t && igual(t, nombre)))
  return (m && m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || ''
}
function elegirTv(r, nombre) {
  const m = (Array.isArray(r) ? r : []).slice(0, 3).find(x => x && x.show && x.show.image && (igual(x.show.name, nombre) || similitud(x.show.name, nombre) >= 0.75))
  return m ? String(m.show.image.original || m.show.image.medium).replace(/^http:/, 'https:') : ''
}
// Pone cartel a las series que no traen uno (una busqueda por serie, no por capitulo). datos: entradas del catalogo { t, u, l }.
async function completarSeries(datos, cache, opt) {
  const { tipoFn, serieFn, fetchJson, fetchWiki, fetchAnime, fetchTv, ahora = Date.now(), max = 25, pausa = 700 } = opt
  const info = { series: 0, consultadas: 0, halladas: 0, aplicadas: 0, sinCartel: [] }, grupos = new Map()
  for (const x of datos) {
    if (tipoFn(x) !== 'serie') continue
    const n = serieFn(x) || nombreSerie(x) // siempre se llama: numera los capitulos en orden
    if (!esCaptura(x.l) || !n || claveTitulo(n).length < 3) continue
    const k = 'serie|' + claveTitulo(n); if (!grupos.has(k)) grupos.set(k, { n, l: [] }); grupos.get(k).l.push(x)
  }
  info.series = grupos.size
  const pedir = async (f, a) => { try { return f && a ? await f(a) : null } catch { return null } finally { if (pausa) await new Promise(r => setTimeout(r, pausa)) } }
  for (const [k, g] of grupos) {
    const c = cache[k]
    if (c && (c.u || c.v === VERSION) && ahora - c.t <= (c.u ? 90 : 7) * DIA) continue
    if (info.consultadas >= max) break
    info.consultadas++
    let im = await pedir(fetchJson, urlBusqueda(g.n))
    if (llano(g.n).length < 5) im = null // un nombre tan corto ("OVNI") calza con cualquier cosa
    let u = elegirSerie(im, null, g.n)
    if (!u && ((im && im.d) || []).some(esSerieImdb)) u = elegirSerie(im, await pedir(fetchWiki, urlWikiLote(variantesSerie(g.n))), g.n)
    if (!u && llano(g.n).length >= 5) u = elegirAnime(await pedir(fetchAnime, consulta(g.n)), g.n)
    if (!u && llano(g.n).length >= 5) u = elegirTv(await pedir(fetchTv, consulta(g.n)), g.n)
    cache[k] = { u, t: ahora, v: VERSION }; if (u) info.halladas++
  }
  for (const [k, g] of grupos) { const u = (cache[k] || {}).u; if (u) { for (const x of g.l) x.l = u; info.aplicadas++ } else info.sinCartel.push(g.n) }
  info.sinCartel = info.sinCartel.slice(0, 20)
  return info
}

module.exports = { completarSeries, elegirSerie, elegirAnime, elegirTv, nombreSerie, claveTitulo, portadaArchive, urlBusqueda, urlWiki, elegirConWiki, urlWikiLote, elegirDeLote, variantes, consulta, elegir, completar, similitud }
