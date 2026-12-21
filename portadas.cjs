// Portadas de peliculas. Sin claves: miniatura de archive.org por identificador y buscador abierto de IMDb por titulo y año.
// Funciones puras (la red se inyecta) para poder probarlas. Resultado en cache por titulo+año (aciertos 90 dias, fallos 7).
'use strict'
const DIA = 86400000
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

function urlBusqueda(titulo) {
  const q = claveTitulo(titulo).slice(0, 40).trim().replace(/ /g, '_')
  return q ? 'https://v2.sg.media-imdb.com/suggestion/' + q[0] + '/' + q + '.json' : ''
}

const tokens = s => new Set(claveTitulo(s).split(' ').filter(w => w.length > 1))
function similitud(a, b) {
  const A = tokens(a), B = tokens(b); if (!A.size || !B.size) return 0
  let n = 0; for (const w of A) if (B.has(w)) n++
  return n / Math.max(A.size, B.size)
}

// Elige el mejor candidato del buscador o '' si no hay uno confiable. Prefiere el año exacto; un cartel equivocado es peor que ninguno.
function elegir(respuesta, titulo, anio) {
  const lista = ((respuesta && respuesta.d) || []).filter(x => x && x.i && x.i.imageUrl && (x.qid === 'movie' || x.qid === 'tvMovie' || x.q === 'feature'))
  let mejor = null, mejorPuntos = 0
  lista.slice(0, 6).forEach((x, rango) => {
    const sim = Math.max(similitud(titulo, x.l), similitud(titulo, x.s || ''))
    const dy = anio && x.y ? Math.abs(anio - x.y) : 9
    let p = 0
    if (anio) {
      if (dy === 0 && (sim >= 0.34 || rango === 0)) p = 3 + sim
      else if (dy === 1 && sim >= 0.6) p = 2 + sim
      else if (sim >= 0.9) p = 1.5 // mismo titulo, año distinto: solo si es identico
    } else if (sim >= 0.8) p = 2 + sim
    if (p > mejorPuntos) { mejorPuntos = p; mejor = x }
  })
  return mejor ? mejor.i.imageUrl.replace(/\._V1_.*$/, '._V1_UX380_.jpg') : ''
}

// Completa las portadas que faltan. cache: objeto persistente { clave: { u, t } }. fetchJson(url) -> objeto.
async function completar(live, cache, opt) {
  const { tipoFn, anioFn, fetchJson, fetchImg, ahora = Date.now(), max = 30, pausa = 350, verificar = 120 } = opt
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
    return !c || ahora - c.t > (c.u ? 90 : 7) * DIA
  }).sort((a, b) => (anioFn(b) || 0) - (anioFn(a) || 0))
  let hechos = 0, hallados = 0, limite = false
  const vistos = new Set()
  for (const x of pendientes) {
    const k = claveDe(x); if (vistos.has(k)) continue; vistos.add(k)
    if (hechos >= max) break
    hechos++
    try {
      const u = urlBusqueda(x.title)
      const r = u ? await fetchJson(u) : null
      const img = elegir(r, x.title, anioFn(x))
      cache[k] = { u: img, t: ahora }
      if (img) hallados++
    } catch (e) {
      if (e && (e.status === 429 || e.status === 403)) { limite = true; break }
      cache[k] = { u: '', t: ahora }
    }
    if (pausa) await new Promise(r => setTimeout(r, pausa))
  }
  // Orden de preferencia al publicar: logo de la lista > cartel de IMDb > miniatura de archive.org.
  const aplicar = x => logoBueno(x) || (cache[claveDe(x)] || {}).u || portadaArchive(x.url) || ''
  return { aplicar, consultados: hechos, hallados, limite, revisadas, rotas, enCache: Object.keys(cache).length }
}

module.exports = { claveTitulo, portadaArchive, urlBusqueda, elegir, completar, similitud }
