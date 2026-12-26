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
// ---- TMDB: busca por titulo en español (necesita clave; sin ella se salta) ----
const sinRuido = t => require('./titulos.cjs').limpiar(t, 'p', 0)
const nombreTmdb = t => variantes(sinRuido(t))[0] || consulta(sinRuido(t))
// Titulos con firma o etiquetas ("Volver al Futuro 3 | REGIOFLIX"): lo buscado antes con el nombre sucio no vale.
const sucio = t => claveTitulo(sinRuido(t)) !== claveTitulo(t)
// Cartel solo si no hay duda: titulo identico y mismo año; sin año, la obra claramente dominante; o el titulo con su subtitulo ("John Wick 3" = "John Wick 3: Parabellum").
function obraTmdb(r, titulo, anio) {
  const q = llano(nombreTmdb(titulo)); if (q.length < 2) return null
  const l = ((r && r.results) || []).map(x => ({ n: [x.title, x.name, x.original_title, x.original_name].filter(Boolean).map(llano), y: +String(x.release_date || x.first_air_date || '').slice(0, 4) || 0, v: +x.vote_count || 0, a: +x.vote_average || 0, p: x.poster_path, b: x.backdrop_path, t: x.title || x.name || '', traducido: (x.title || x.name) !== (x.original_title || x.original_name) || x.original_language === 'es' || x.original_language === 'en' }))
  const cerca = x => x.y && Math.abs(x.y - anio) <= 1, porVotos = a => a.slice().sort((a, b) => b.v - a.v)
  const claro = (a, min) => { const s = porVotos(a); return s.length && s[0].v >= min && (s.length === 1 || s[0].v >= 4 * s[1].v) ? s[0] : null }
  const iguales = l.filter(x => x.n.includes(q)), conSub = q.length >= 8 && q.includes(' ') ? l.filter(x => x.n.some(n => n.startsWith(q + ' ') && !/^(?:\d|ii|iii|iv|v|vi|parte)\b/.test(n.slice(q.length + 1)))) : []
  let e = null
  if (anio) {
    e = porVotos(iguales.filter(cerca))[0] || null
    if (!e) { const c = [...new Set([...conSub.filter(cerca), ...(l.length <= 3 ? l.filter(cerca) : [])])]; if (c.length === 1) e = c[0] } // otro nombre de la misma obra: TMDB lo encontro por sus titulos alternativos
  } else {
    e = iguales.length ? claro(iguales, q.length < 5 ? 1000 : 5) : conSub.length ? claro(conSub, 50) : l.length === 1 && l[0].v >= 100 ? l[0] : null
  }
  return e ? { ...e, seguro: anio > 0 || iguales.includes(e), identica: iguales.includes(e) && (anio > 0 ? !iguales.some(x => x !== e && cerca(x) && x.v * 4 >= e.v) : e.v >= 200) } : null
}
function elegirTmdb(r, titulo, anio) {
  const e = obraTmdb(r, titulo, anio)
  return e && /^\/[\w.-]+$/.test(e.p || '') ? 'https://image.tmdb.org/t/p/w500' + e.p : ''
}
// Titulo en español de la obra, solo si es seguro que es la misma y no se pierde un numero de parte ("Dune 2" no puede quedar en "Dune").
function tituloTmdb(r, titulo, anio) {
  const e = obraTmdb(r, titulo, anio), nums = s => (String(s).replace(/\b(?:19|20)\d{2}\b/g, ' ').match(/\d+|\b(?:II|III|IV|VI?|VII|VIII)\b/g) || []).join()
  if (!e || !e.seguro || !e.traducido || !/^[\p{Script=Latin}\p{P}\p{N}\p{S}\s]+$/u.test(e.t)) return ''
  // Si el nuestro ya esta en español solo se acepta para corregir tildes: en cada pais se llama distinto y el que trae la lista vale.
  const limpio = String(titulo).replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
  if (llano(nombreTmdb(titulo)) !== llano(e.t) && (require('./titulos.cjs').enEspanol(limpio) || /[áéíóúñ¿¡]/i.test(limpio) || /(?:^|\s)(?:el|la|los|las|de|del|en|y|un|una|con|al|por|mi|tu|su|sin|para|que)(?=\s)/i.test(limpio))) return ''
  return /\bpart[e]?\b/i.test(titulo) !== /\bpart[e]?\b/i.test(e.t) || nums(titulo) !== nums(e.t) ? '' : e.t.trim()
}
// Calificacion de TMDB en decimas (78 = 7,8). Con menos de 20 votos o sin seguridad de que sea la misma obra, no hay nota. q = muy votada (sirve para "Mejor calificadas").
function notaTmdb(r, titulo, anio) {
  const e = obraTmdb(r, titulo, anio)
  return e && e.seguro && e.v >= 20 && e.a > 0 ? { c: Math.round(e.a * 10), q: e.v >= 500 ? 1 : 0 } : {}
}
// Cartel de TMDB que puede reemplazar al que trae la lista (muchos vienen con sellos o cortados): solo con titulo identico y mismo año o, sin año, una obra muy votada.
function cartelSeguro(r, titulo, anio) {
  const e = obraTmdb(r, titulo, anio)
  return e && e.identica && /^\/[\w.-]+$/.test(e.p || '') ? e.p : ''
}
// Imagen horizontal sin texto (backdrop) para las portadas grandes de la app; solo con la obra segura.
function fondoSeguro(r, titulo, anio) { const e = obraTmdb(r, titulo, anio); return e && e.identica && /^\/[\w.-]+$/.test(e.b || '') ? e.b : '' }
const ponerCartel = (l, c) => { if (c && c.b) for (const x of l) x.fb = c.b; if (!c || !c.p) return 0; const u = 'https://image.tmdb.org/t/p/w500' + c.p; let n = 0; for (const x of l) if (x.l !== u) { x.l = u; n = 1 } return n }
const ponerNota = (l, c) => { if (!c || !c.c) return 0; for (const x of l) { x.ca = c.c; if (c.q) x.cq = 1 } return 1 }
// Año de estreno de la serie segun TMDB, solo con la obra segura. Con titulo identico y muchos votos manda sobre el de IMDb, que a veces calza con otra serie del mismo nombre.
function anioTmdb(r, titulo) { const e = obraTmdb(r, titulo, 0); return e && e.seguro && e.y && (e.identica || e.v >= 20) ? { y: e.y, m: e.identica ? 1 : 0 } : {} }
const ponerAnio = (l, c) => { if (!c || !c.y || !l.some(x => c.m || !x.sy)) return 0; for (const x of l) if (c.m || !x.sy) x.sy = c.y; return 1 }
// Series: una consulta por serie; la nota va en todos sus capitulos.
async function notasSeries(datos, cache, { serieFn, fetchTmdb, ahora = Date.now(), max = 120, pausa = 100 }) {
  const info = { series: 0, consultadas: 0, conNota: 0, conAnio: 0, carteles: 0, error: '' }, grupos = new Map()
  for (const x of datos) { const n = serieFn(x); if (!n || claveTitulo(n).length < 2) continue; const k = 'serie|' + claveTitulo(n); if (!grupos.has(k)) grupos.set(k, { n, l: [] }); grupos.get(k).l.push(x) }
  info.series = grupos.size
  for (const [k, g] of [...grupos].filter(([k]) => !cache[k] || cache[k].v !== 5 || ahora - cache[k].t > 30 * DIA).slice(0, max)) {
    try { const r = await fetchTmdb('tv', nombreTmdb(g.n)); cache[k] = { ...notaTmdb(r, g.n, 0), ...anioTmdb(r, g.n), p: cartelSeguro(r, g.n, 0), b: fondoSeguro(r, g.n, 0), t: ahora, v: 5 }; info.consultadas++ } catch (e) { info.error = String((e && e.message) || 'error').slice(0, 80); break }
    if (pausa) await new Promise(r => setTimeout(r, pausa))
  }
  for (const [k, g] of grupos) { ponerAnio(g.l, cache[k]); if (g.l.some(x => x.sy)) info.conAnio++; info.conNota += ponerNota(g.l, cache[k]); info.carteles += ponerCartel(g.l, cache[k]) }
  return info
}
async function completarTitulos(datos, cache, { esPeli, fetchTmdb, ahora = Date.now(), max = 900, pausa = 100, tope = 90000 }) {
  const info = { peliculas: 0, consultados: 0, conTitulo: 0, conNota: 0, carteles: 0, error: '' }, grupos = new Map(), inicio = Date.now()
  for (const x of datos) { if (!esPeli(x) || claveTitulo(x.t).length < 2) continue; const k = claveTitulo(x.t) + '|' + (x.y || 0); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x) }
  info.peliculas = grupos.size
  const cola = [...grupos].filter(([k]) => !cache[k] || cache[k].v !== 4 || ahora - cache[k].t > (cache[k].n || cache[k].c ? 60 : 30) * DIA).slice(0, max); let i = 0
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (i < cola.length && !info.error && Date.now() - inicio < tope) { // si TMDB anda lento, sigue en la proxima ronda
      const [k, l] = cola[i++]
      try { const r = await fetchTmdb('movie', nombreTmdb(l[0].t)); cache[k] = { n: tituloTmdb(r, l[0].t, l[0].y || 0), ...notaTmdb(r, l[0].t, l[0].y || 0), p: cartelSeguro(r, l[0].t, l[0].y || 0), b: fondoSeguro(r, l[0].t, l[0].y || 0), t: ahora, v: 4 }; info.consultados++ } catch (e) { info.error = String((e && e.message) || 'error').slice(0, 80) }
      if (pausa) await new Promise(r => setTimeout(r, pausa))
    }
  }))
  for (const [k, l] of grupos) { info.conNota += ponerNota(l, cache[k]); info.carteles += ponerCartel(l, cache[k]) }
  for (const [k, l] of grupos) if (cache[k] && cache[k].n) { for (const x of l) x.te = cache[k].n; info.conTitulo++ }
  for (const k of Object.keys(cache)) if (ahora - cache[k].t > 200 * DIA) delete cache[k]
  return info
}

// ---- Wikidata: titulo en español -> codigo de IMDb, decenas de titulos por consulta ----
const capital = s => s.toLowerCase().replace(/(^|\s)(\S)/g, (a, b, c) => b + c.toUpperCase())
const nombresDatos = t => [...new Set(variantes(t).filter(s => !/\(película\)$/.test(s)).flatMap(s => [s, capital(s)]))]
function consultaDatos(titulos) {
  const l = [...new Set(titulos.flatMap(nombresDatos))].map(s => '"' + s.replace(/["\\\n\r]/g, '') + '"@es')
  return l.length ? 'SELECT ?l ?id (MIN(YEAR(?d)) AS ?y) (MAX(?s) AS ?n) WHERE { VALUES ?l { ' + l.join(' ') + ' } ?f rdfs:label|skos:altLabel ?l ; wdt:P345 ?id ; wikibase:sitelinks ?s . FILTER(STRSTARTS(?id,"tt")) OPTIONAL { ?f wdt:P577|wdt:P580 ?d } } GROUP BY ?l ?id' : ''
}
// Codigo de IMDb solo si no hay duda: mismo año (±1) si se sabe, y una unica obra con ese titulo o una 5 veces mas conocida que las demas (idiomas de Wikipedia que la tienen).
function elegirDatos(r, titulo, anio) {
  const n = new Set(nombresDatos(titulo)), obras = new Map()
  for (const b of (r && r.results && r.results.bindings) || []) if (n.has(b.l.value)) obras.set(b.id.value, [b.y ? +b.y.value : 0, b.n ? +b.n.value : 0])
  const l = [...obras].filter(([, [y]]) => !anio || (y && Math.abs(y - anio) <= 1)).sort((a, b) => b[1][1] - a[1][1])
  const claro = l.length === 1 || (l.length > 1 && l[0][1][1] >= 10 && l[0][1][1] >= 5 * l[1][1][1])
  return claro && /^tt\d+$/.test(l[0][0]) ? l[0][0] : ''
}
const urlId = id => 'https://v2.sg.media-imdb.com/suggestion/t/' + id + '.json'
const cartelDeId = (r, id, tipo) => { const x = ((r && r.d) || []).find(x => x.id === id && tipo(x) && x.i && x.i.imageUrl); return x ? cartel(x) : '' }

async function completar(live, cache, opt) {
  const { tipoFn, anioFn, fetchJson, fetchWiki, fetchImg, ahora = Date.now(), max = 30, pausa = 350, verificar = 120, maxBusquedas = 4, fetchDatos, lotesDatos = 3, fetchTmdb, maxTmdb = 400 } = opt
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
  const logoBueno = x => { const l = x.tvg && x.tvg.logo; if (!l || esCaptura(l)) return ''; const v = cache['_v|' + l]; return v && v.ok === false ? '' : l }
  const cand = peliculas.filter(x => !logoBueno(x))
  const claveDe = x => claveTitulo(x.title) + '|' + (anioFn(x) || 0)
  // TMDB primero: es la que mas titulos en español conoce. Un error corta la tanda y no se anota.
  let porTmdb = 0, tmdbConsultados = 0, tmdbError = ''
  if (fetchTmdb) {
    const cola = new Map()
    for (const x of cand.slice().sort((a, b) => (anioFn(b) || 0) - (anioFn(a) || 0))) { const k = claveDe(x), c = cache[k] || {}; if (claveTitulo(x.title) && !c.u && (!(ahora - (c.tm || 0) < 30 * DIA) || (!c.lm && sucio(x.title))) && !cola.has(k)) cola.set(k, x) }
    const l = [...cola].slice(0, maxTmdb); let i = 0
    await Promise.all([1, 2, 3, 4].map(async () => {
      while (i < l.length && !tmdbError) {
        const [k, x] = l[i++]
        try {
          const u = elegirTmdb(await fetchTmdb('movie', nombreTmdb(x.title)), x.title, anioFn(x)); tmdbConsultados++
          cache[k] = u ? { u, t: ahora, v: VERSION, tm: ahora } : { u: '', t: 0, ...cache[k], tm: ahora, lm: 1 }
          if (u) porTmdb++
        } catch (e) { tmdbError = String((e && e.message) || 'error').slice(0, 80) }
        if (pausa) await new Promise(r => setTimeout(r, 100))
      }
    }))
  }
  // Wikidata: es barato y resuelve los titulos en español. Un error no se anota: se reintenta en la proxima ronda.
  let porDatos = 0, datosError = ''
  if (fetchDatos) {
    const cola = new Map()
    for (const x of cand.slice().sort((a, b) => (anioFn(b) || 0) - (anioFn(a) || 0))) { const k = claveDe(x), c = cache[k] || {}; if (claveTitulo(x.title) && !c.u && !(ahora - (c.wd || 0) < 30 * DIA) && !cola.has(k)) cola.set(k, x) }
    const l = [...cola].slice(0, lotesDatos * 60)
    try {
      for (let i = 0; i < l.length; i += 60) {
        const g = l.slice(i, i + 60), q = consultaDatos(g.map(([, x]) => x.title)), r = q ? await fetchDatos(q) : null
        for (const [k, x] of g) {
          const id = elegirDatos(r, x.title, anioFn(x)); let u = ''
          if (id) { u = cartelDeId(await fetchJson(urlId(id)), id, esPeli); if (pausa) await new Promise(r => setTimeout(r, 150)) }
          cache[k] = u ? { u, t: ahora, v: VERSION, wd: ahora } : { u: '', t: 0, ...cache[k], wd: ahora }
          if (u) porDatos++
        }
        if (pausa) await new Promise(r => setTimeout(r, 1000))
      }
    } catch (e) { datosError = String((e && e.message) || 'error').slice(0, 80) }
  }
  const guardar = (k, u, t = ahora) => { const { wd, tm, lm } = cache[k] || {}; cache[k] = { u, t, v: VERSION }; if (wd) cache[k].wd = wd; if (tm) cache[k].tm = tm; if (lm) cache[k].lm = lm }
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
      guardar(k, img)
      if (img) hallados++
    } catch (e) {
      if (e && (e.status === 429 || e.status === 403)) { limite = true; break }
      // un corte de red no significa que no exista: queda para la proxima ronda
    }
    if (pausa) await new Promise(r => setTimeout(r, pausa))
  }
  // Confirmacion con Wikipedia: primero por lotes (12 titulos por consulta) y lo que quede, unas pocas busquedas sueltas.
  // Si pide esperar, lo pendiente queda para la proxima ronda y no cuenta como fallo.
  const poner = (d, img) => { guardar(d.k, img); d.listo = true; if (img) { hallados++; porWiki++ } }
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
    await espera(3000)
  }
  // Paso por el lote y no alcanzo la busqueda suelta: se reintenta en 2 dias, para no repetir siempre los mismos y dar turno al resto.
  for (const d of dudosos) if (!d.listo && d.lote) guardar(d.k, '', ahora - 5 * DIA)
  // Orden de preferencia al publicar: logo de la lista > cartel de IMDb > miniatura de archive.org.
  const aplicar = x => logoBueno(x) || (cache[claveDe(x)] || {}).u || portadaArchive(x.url) || (x.tvg && esCaptura(x.tvg.logo) && x.tvg.logo) || ''
  return { aplicar, consultados: hechos, hallados, porWiki, porTmdb, tmdbConsultados, tmdbError, porDatos, datosError, wikiEspera: !!fetchWiki && !wiki, limite, revisadas, rotas, enCache: Object.keys(cache).length }
}

// ---- Series y dibujos animados ----
const VSERIES = 4 // subirlo reintenta ya las series que quedaron sin cartel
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
  const { tipoFn, serieFn, fetchJson, fetchWiki, fetchAnime, fetchTv, fetchDatos, fetchTmdb, ahora = Date.now(), max = 25, pausa = 700 } = opt
  const info = { series: 0, consultadas: 0, halladas: 0, aplicadas: 0, sinCartel: [] }, grupos = new Map()
  for (const x of datos) {
    if (tipoFn(x) !== 'serie') continue
    const n = serieFn(x) || nombreSerie(x) // siempre se llama: numera los capitulos en orden
    if (!esCaptura(x.l) || !n || claveTitulo(n).length < 3) continue
    const k = 'serie|' + claveTitulo(n); if (!grupos.has(k)) grupos.set(k, { n, l: [] }); grupos.get(k).l.push(x)
  }
  info.series = grupos.size
  let fallo = false // alguna fuente no respondio: un "no hay" de esa serie no es de fiar
  const pedir = async (f, a) => { try { return f && a ? await f(a) : null } catch { fallo = true; return null } finally { if (pausa) await new Promise(r => setTimeout(r, pausa)) } }
  const vigente = c => c && (c.u || c.v === VSERIES) && ahora - c.t <= (c.u ? 90 : 7) * DIA
  const faltan = [...grupos].filter(([k]) => !vigente(cache[k])).slice(0, max)
  const datosWd = faltan.length ? await pedir(fetchDatos, consultaDatos(faltan.map(([, g]) => g.n))) : null, falloWd = fallo
  for (const [k, g] of faltan) {
    fallo = falloWd
    info.consultadas++
    let u = fetchTmdb ? elegirTmdb(await pedir(q => fetchTmdb('tv', q), nombreTmdb(g.n)), g.n, 0) : ''
    const id = u ? '' : elegirDatos(datosWd, g.n, 0)
    if (!u) u = id ? cartelDeId(await pedir(fetchJson, urlId(id)), id, esSerieImdb) : ''
    let im = u ? null : await pedir(fetchJson, urlBusqueda(g.n))
    if (llano(g.n).length < 5) im = null // un nombre tan corto ("OVNI") calza con cualquier cosa
    if (!u) u = elegirSerie(im, null, g.n)
    if (!u && ((im && im.d) || []).some(esSerieImdb)) u = elegirSerie(im, await pedir(fetchWiki, urlWikiLote(variantesSerie(g.n))), g.n)
    if (!u && llano(g.n).length >= 5) u = elegirAnime(await pedir(fetchAnime, consulta(g.n)), g.n)
    if (!u && llano(g.n).length >= 5) u = elegirTv(await pedir(fetchTv, consulta(g.n)), g.n)
    if (u || !fallo) cache[k] = { u, t: ahora, v: VSERIES }; else info.reintentar = (info.reintentar || 0) + 1
    if (u) info.halladas++
  }
  for (const [k, g] of grupos) { const u = (cache[k] || {}).u; if (u) { for (const x of g.l) x.l = u; info.aplicadas++ } else info.sinCartel.push(g.n) }
  info.sinCartel = info.sinCartel.slice(0, 20)
  return info
}

module.exports = { anioTmdb, cartelSeguro, notaTmdb, notasSeries, elegirTmdb, tituloTmdb, completarTitulos, consultaDatos, elegirDatos, completarSeries, elegirSerie, elegirAnime, elegirTv, nombreSerie, claveTitulo, portadaArchive, urlBusqueda, urlWiki, elegirConWiki, urlWikiLote, elegirDeLote, variantes, consulta, elegir, completar, similitud }
