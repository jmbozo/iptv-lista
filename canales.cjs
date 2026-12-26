// Estabilizador de canales en vivo: identidad del canal y respaldos. Funciones puras, sin red ni disco.
//  - claveCanal: "CL | TNT Sports", "TNT Sports (Opc. 2)" y "TNT Sports HD" son el mismo canal (se une la señal de todos).
//  - respaldos: elige las mejores copias alternativas (sanas primero, luego las con fallos recientes pero vivas hace poco), de servidores distintos.
//  - resumen: cuantos canales tienen respaldo, para el panel.
'use strict'
const HORA = 3600000
// Prefijo de pais solo para paises de habla hispana: "UK | Sky Sports" NO se une con "ES | Sky Sports".
const PREFIJO = /^\s*(?:cl|ar|mx|pe|co|uy|bo|ec|py|ve|es|latam|la|cr|pa|gt|hn|sv|ni|do|cu|pr)\s*(?:\||:|»|›|>|-|–|—|\/)\s+/i

// Prefijos largos que usan muchas listas: "ARG | Telefe", "URU || TNU", "ECUADOR | Teleamazonas", "MX: Canal 5".
const LARGOS = { chl: 'cl', chile: 'cl', arg: 'ar', argentina: 'ar', mex: 'mx', mexico: 'mx', peru: 'pe', col: 'co', colombia: 'co', uru: 'uy', ury: 'uy', uruguay: 'uy', bol: 'bo', bolivia: 'bo', ecu: 'ec', ecuador: 'ec', par: 'py', pry: 'py', paraguay: 'py', ven: 've', venezuela: 've', esp: 'es', espana: 'es', spain: 'es', cri: 'cr', pan: 'pa', panama: 'pa', gua: 'gt', gtm: 'gt', guatemala: 'gt', hon: 'hn', hnd: 'hn', honduras: 'hn', slv: 'sv', nic: 'ni', nicaragua: 'ni', dom: 'do', rd: 'do', cuba: 'cu', pri: 'pr' }
const PREFIJO_LARGO = /^\s*([a-záéíóúñ]{2,9})\s*(?:\|+|:)\s*(?=\S)/i
function quitarPrefijo(t) {
  const s = String(t || ''), m = s.match(PREFIJO_LARGO)
  if (m) { const c = m[1].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); if (LARGOS[c] || HISPANOS.has(c)) return { pais: LARGOS[c] || c, resto: s.slice(m[0].length) } }
  return { pais: '', resto: s }
}
// Adornos que no son parte del nombre: letras voladas (ᴿᴬᵂ, ᴴᴰ), banderas, "KIDS | ", " | AR", atributos pegados.
const GENERO = /^\s*(?:kids|cul|dep|ent|not|mus|inf|doc|rel|cine|news|sports?)\s*\|\s*/i
const SUFIJO_PAIS = /\s*\|\s*(cl|ar|mx|pe|co|uy|bo|ec|py|ve|es|cr|pa|gt|hn|sv|ni|do|cu|pr)\s*$/i
const BANDERA = /[\u{1F1E6}-\u{1F1FF}]{2}/gu
function limpiarCanal(titulo) {
  return quitarPrefijo(titulo).resto.replace(/\btvg-[a-z]+=.*$/i, '').replace(BANDERA, ' ').replace(/[\p{Lm}\u2070-\u209f]+/gu, ' ')
    .replace(GENERO, '').replace(PREFIJO, '').replace(SUFIJO_PAIS, '')
    .replace(/\bfull\s*hd\b|\b(?:raw|h\.?26[45])\b/gi, ' ').replace(/\btelevisi[oó]n\b/gi, 'TV')
}
// Nombres que se quedan en nada al quitarles el pais: "TV Peru", "TV Chile" y "TV+" no son el mismo canal.
const VACIOS = new Set(['', 'tv', 'canal', 'radio', 'tele', 'news', 'noticias', 'deportes', 'cable'])
const norm = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
function claveCanal(titulo, baseTitulo) {
  const limpio = limpiarCanal(titulo), base = baseTitulo(limpio)
  if (!VACIOS.has(base)) return base
  return norm(limpio.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\b(?:HD|FHD|UHD|SD|4K|1080[pi]?|720[pi]?|opc\.?\s*\d+)\b/gi, ' ').replace(/\+/g, ' plus ')).replace(/[^a-z0-9]/g, '') || base
}

// Pais del canal cuando hay prueba: prefijo "CL | ", bandera, nombre del pais en el titulo o identificador de iptv-org ("TVN.do@SD").
const NOMBRES = { cl: 'chile', ar: 'argentina', mx: 'mexico', pe: 'peru', co: 'colombia', uy: 'uruguay', bo: 'bolivia', ec: 'ecuador', py: 'paraguay', ve: 'venezuela', es: 'espana|spain', cr: 'costa rica', pa: 'panama', gt: 'guatemala', hn: 'honduras', sv: 'el salvador', ni: 'nicaragua', do: 'republica dominicana|dominican republic', cu: 'cuba', pr: 'puerto rico' }
const RE_NOMBRES = Object.entries(NOMBRES).map(([c, n]) => [c, new RegExp('\\((?:' + n + ')\\)|\\s(?:' + n + ')$')])
const HISPANOS = new Set(Object.keys(NOMBRES))
const grupoPais = new Map(Object.entries(NOMBRES).flatMap(([c, n]) => n.split('|').map(x => [x, c])))
function paisDeTitulo(titulo) {
  const t = String(titulo || '')
  // "AR:" no prueba nada: en muchas listas es arabe, no Argentina. Manda lo que diga el resto.
  const largo = quitarPrefijo(t); if (largo.pais && !/^\s*ar\s*[|:]/i.test(t)) return largo.pais
  let m = t.match(PREFIJO)
  if (m) { const c = m[0].toLowerCase().match(/[a-z]+/)[0]; if (HISPANOS.has(c) && c !== 'ar') return c }
  m = t.match(SUFIJO_PAIS); if (m) return m[1].toLowerCase()
  m = t.match(BANDERA); if (m) { const c = [...m[0]].map(x => String.fromCharCode(x.codePointAt(0) - 0x1F1E6 + 97)).join(''); if (HISPANOS.has(c)) return c }
  const n = norm(limpiarCanal(t).replace(/\[[^\]]*\]|\((?:\d+[pi]|opc?[^)]*)\)/gi, ' ').replace(/\b(?:F?HD|UHD|SD|4K)\b/gi, ' ')).replace(/\s+/g, ' ').trim()
  for (const [c, re] of RE_NOMBRES) if (re.test(n)) return c
  return ''
}
function paisFuerte(x) {
  const c = paisDeTitulo(x.title); if (c) return c
  const m = String((x.tvg && x.tvg.id) || '').match(/^[^\s.]+\.([a-z]{2})@/i)
  return m ? m[1].toLowerCase() : ''
}
// Grupo que es solo un pais hispano ("ECUADOR", "Spain", "PY | Paraguay").
function paisDeGrupo(grupo) {
  return grupoPais.get(norm(String(grupo || '')).replace(/^[a-z]{2}\s*[|:]\s*/, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()) || ''
}

// Marcas que transmiten la misma señal en varios paises: su version de otro pais si sirve de respaldo.
const MULTI = /^(?:espn|fox|star|discovery|hbo|cinemax|warner|tnt|tbs|tcm|cnn|disney|nick|mtv|vh1|cartoon|boomerang|natgeo|nationalgeo|history|axn|sony|universal|syfy|studiouniversal|paramount|comedycentral|amc|tlc|animalplanet|hgtv|foodnetwork|lifetime|directv|dsports|golden|distritocomedia|telemundo|univision|tudn|dw|rt|france24|euronews|bbc|bloomberg|cgtn|nhk|telesur|hispantv|ewtn|enlace|adultswim|tooncast|babytv|babyfirst|fifa|redbull|vix|pluto|investigationdiscovery|filmarts|europaeuropa|eurochannel)/
// Lo que distingue a dos señales de una misma marca: con esto de sobra en el nombre no se unen aunque compartan identificador.
const OTRA = /\d|bra[sz]il|portu|french|german|ital|english|plus|premium|kids|junior|series|extra|classic|catal|canarias|radio|fm|notici|news|sport|deport|movies|cine|east|west|musica|music|internac|america|eventos/

// Contexto de identidad: que nombres hay que separar por pais y cuales unir por identificador. Se calcula una vez por ronda.
function contexto(items, claveFn, sanoFn) {
  const alias = new Map(), separa = new Map(), porId = new Map(), porBase = new Map()
  for (const x of items) {
    const k = claveFn(x); if (!k || k.startsWith('u:')) continue
    const id = String((x.tvg && x.tvg.id) || '').toLowerCase().replace(/@.*$/, '')
    if (/^[a-z0-9]{4,}\.[a-z]{2}$/.test(id)) { const m = porId.get(id) || new Map(); m.set(k, (m.get(k) || 0) + 1); porId.set(id, m) }
    if (sanoFn(x) && !MULTI.test(k)) {
      const p = paisFuerte(x); if (!p) continue
      const m = porBase.get(k) || new Map(); m.set(p, (m.get(p) || 0) + 1); porBase.set(k, m)
    }
  }
  for (const m of porId.values()) {
    if (m.size < 2) continue
    const ks = [...m].sort((a, b) => b[1] - a[1]).map(x => x[0]), jefe = ks[0]
    for (const k of ks.slice(1)) {
      const [corta, larga] = k.length < jefe.length ? [k, jefe] : [jefe, k]
      if (corta.length >= 5 && larga.startsWith(corta) && !OTRA.test(larga.slice(corta.length)) && !alias.has(k) && !alias.has(jefe)) alias.set(k, jefe)
    }
  }
  for (const k of [...alias.keys()]) { const v = alias.get(k); if (alias.has(v)) alias.delete(k) } // sin cadenas
  for (const [k, m] of porBase) if (m.size > 1) separa.set(k, { mayor: [...m].sort((a, b) => b[1] - a[1] || (b[0] === 'cl') - (a[0] === 'cl'))[0][0], paises: new Set(m.keys()) })
  return { alias, separa }
}
function aplicarContexto(clave, x, ctx) {
  const k = ctx.alias.get(clave) || clave, s = ctx.separa.get(k)
  if (!s) return k
  const p = paisFuerte(x) || (s.paises.has(x.pais) ? x.pais : '')
  return !p || p === s.mayor ? k : k + '@' + p
}
// Canales locales publicados con pais seguro: una copia sin pais y con el mismo nombre es el mismo canal. Map clave -> pais.
function locales(items, claveFn) {
  const out = new Map()
  for (const x of items) {
    const k = claveFn(x)
    if (!k || k.includes('@') || k.length < 8 || MULTI.test(k)) continue
    const p = paisFuerte(x); if (HISPANOS.has(p)) out.set(k, p)
  }
  return out
}
// Pais que se le puede reconocer a una entrada de lista que llega sin el: por su titulo, su grupo o por ser un canal local ya publicado.
const GRUPO_NEUTRO = /^(?:|general|undefined|tv|news|noticias|sports?|deportes?|entertainment|entretenimiento|kids|infantil|music|musica|religious|religiosos?|education|culture|cultura|local|locales|nacionales|canales|variados|otros|radio|radios)$/
const GRUPO_AJENO = /arab|leban|iraq|iran|persa|persian|turk|turqu|india|hindi|pakist|marru|maroc|morocc|tunis|alger|algier|egyp|egipt|palest|yemen|syria|siria|khalij|gulf|kurd|afric|albani|german|deutsch|franc|ital|polsk|poland|roman|russia|greek|portug|bra[sz]il|chin[ae]|japan|korea|\bmbc\b|\bbein\b|\bosn\b|islam|quran/
function reconocerPais(x, grupo, mapaLocales, claveFn, publicados) {
  if (x.pais || GRUPO_AJENO.test(norm(String(grupo || '')))) return ''
  const t = paisDeTitulo(x.title); if (t) return t
  // El grupo "Spain" de las plataformas gratuitas trae tambien canales en ingles: ahi solo valen las copias de lo ya publicado.
  const c = paisDeGrupo(grupo); if (c && (c !== 'es' || (publicados && publicados.has(claveFn(x))))) return c
  if (!mapaLocales || !GRUPO_NEUTRO.test(norm(String(grupo || '')).trim())) return ''
  return mapaLocales.get(claveFn(x)) || ''
}

// grupo: [{url, ok, fails, ...}] copias del mismo canal (la principal ya excluida por el llamador).
// Salud: sana = 0 fallos y validada hace menos de 72 h. Flaca = viva en las ultimas 12 h con hasta 4 fallos seguidos (sirve de ultimo recurso).
function respaldos(principal, grupo, calidad, ahora, max = 10) {
  const host = u => { try { return new URL(u).hostname } catch { return '' } }
  const vistos = new Set([principal])
  const sanas = [], flacas = []
  for (const x of grupo) {
    if (!x || !x.url || vistos.has(x.url) || x.appFalla) continue // appFalla: las apps lo vieron fallar
    vistos.add(x.url)
    const edad = ahora - (x.ok || 0)
    if (!x.fails && edad <= 72 * HORA) sanas.push(x)
    else if (x.ok && (x.fails || 0) <= 4 && edad <= 12 * HORA) flacas.push(x)
  }
  const orden = l => l.sort((a, b) => calidad(b.url) - calidad(a.url))
  const usados = new Set([host(principal)])
  const distintos = [], repetidos = []
  for (const x of [...orden(sanas), ...orden(flacas)]) {
    const h = host(x.url)
    if (!h) continue
    ;(usados.has(h) ? repetidos : distintos).push(x.url)
    usados.add(h)
  }
  return distintos.concat(repetidos).slice(0, max)
}

// Motor de respaldos: que canales publicados tienen pocas copias sanas. Los que nunca han funcionado no cuentan: no hay canal que respaldar. Devuelve Map clave -> urgencia (2 = una sola copia sana, 1 = ninguna).
// items: enlaces en vivo conocidos; claveFn(x) da la identidad del canal. Sana = 0 fallos y validada hace menos de 72 h.
function escasos(items, claveFn, ahora) {
  const sanas = new Map()
  for (const x of items) {
    if (!x.ok || ahora - x.ok > 120 * HORA) continue
    const k = claveFn(x); if (!k) continue
    if (!sanas.has(k)) sanas.set(k, new Set())
    if (x.ok && !x.fails && ahora - x.ok <= 72 * HORA) sanas.get(k).add(x.url)
  }
  const out = new Map()
  for (const [k, s] of sanas) { if (s.size === 1) out.set(k, 2); else if (s.size === 0) out.set(k, 1) }
  return out
}

// Nombre buscable de un canal: sin pais, sin parentesis ni sufijos de calidad.
function nombreBusqueda(titulo) {
  const n = String(titulo || '').replace(PREFIJO, '').replace(/[([{].*?[)\]}]/g, ' ').replace(/\b(?:fhd|uhd|hd|sd|4k|hevc|opc\.?\s*\d+|opcion\s*\d+)\b/gi, ' ').replace(/["'`]/g, '').replace(/\s+/g, ' ').trim()
  return n.length >= 4 && n.length <= 40 ? n : ''
}

// Que canales buscar a mano: los de una sola copia sana (o ninguna), por prioridad y sin repetir antes de 48 h.
function consultasRespaldo(lista, escasez, claveFn, prioFn, hist, ahora, n) {
  const rep = new Map()
  for (const x of lista) {
    const k = claveFn(x), urg = escasez.get(k)
    if (!k || !urg) continue
    if (hist[k] && ahora - hist[k] < 48 * HORA) continue
    const p = prioFn(x), a = rep.get(k)
    if (!a || p > a.p) rep.set(k, { k, x, p, urg })
  }
  return [...rep.values()].sort((a, b) => b.p - a.p || b.urg - a.urg).map(c => ({ clave: c.k, nombre: nombreBusqueda(c.x.title), urg: c.urg })).filter(c => c.nombre).slice(0, n).map(c => ({ clave: c.clave, urg: c.urg, q: '"' + c.nombre + '" extension:m3u' }))
}

// Reparte la validacion de canales: primero la reserva para respaldos (antes lo nunca probado) y el resto en su orden. Nadie sale dos veces.
function elegirValidacion(cubo, escasez, reserva, total) {
  const conResp = cubo.filter(x => escasez(x) > 0).sort((a, b) => (a.checked ? 1 : 0) - (b.checked ? 1 : 0)).slice(0, reserva)
  const elegidos = new Set(conResp)
  return [...conResp, ...cubo.filter(x => !elegidos.has(x)).slice(0, Math.max(0, total - conResp.length))]
}

function resumen(canales) {
  // canales: [{alt:[...]}] solo canales en vivo
  const total = canales.length
  const sin = canales.filter(c => !(c.alt || []).length).length
  const uno = canales.filter(c => (c.alt || []).length === 1).length
  const medio = total ? +(canales.reduce((a, c) => a + (c.alt || []).length, 0) / total).toFixed(2) : 0
  return { total, sinRespaldo: sin, unRespaldo: uno, conRespaldo: total - sin, respaldoMedio: medio }
}

// Cuanto buscar segunda fuente: mas cuanto mas lejos esta la cobertura (canales con 2 o mas copias sanas) de la meta.
// Devuelve cuantas consultas hacer y cada cuantos minutos. El buscador de codigo de GitHub admite ~10 consultas por minuto: tope 9 con pausa entre ellas.
function intensidadRespaldos(cobertura, meta, base) {
  const falta = Math.max(0, meta - (Number.isFinite(cobertura) ? cobertura : 0))
  const n = Math.min(9, Math.max(1, Math.round(base * (1 + falta * 10))))
  const cadaMin = falta > 0.4 ? 5 : falta > 0.2 ? 10 : falta > 0 ? 18 : 30
  return { n, cadaMin, falta: Math.round(falta * 100) / 100 }
}

// Cuantos lugares de la validacion de canales se reservan para candidatos de canales con una sola copia sana: hasta el 40 % mientras la cobertura este lejos de la meta.
function cuotaRespaldo(cobertura, meta, cupo) {
  const falta = Math.max(0, meta - (Number.isFinite(cobertura) ? cobertura : 1))
  return Math.round(cupo * Math.min(0.4, falta * 0.8))
}

module.exports = { elegirValidacion, limpiarCanal, paisDeTitulo, paisDeGrupo, paisFuerte, contexto, aplicarContexto, locales, reconocerPais, cuotaRespaldo, intensidadRespaldos, claveCanal, respaldos, resumen, escasos, nombreBusqueda, consultasRespaldo, PREFIJO }
