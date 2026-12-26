// Nucleo: lo que el cerebro le dice a las apps en cada ronda (nucleo.json, chico). Las apps lo leen primero y deciden si bajar el catalogo.
// Funcion pura: recibe el informe de la ronda y el catalogo corto ya armado.
'use strict'
const crypto = require('crypto')

const REPRODUCCION = { reintentoSeg: [6, 12, 20, 30, 45, 60], intentos: 12, estancadoSeg: 10, flagsHls: ['FLAG_ALLOW_NON_IDR_KEYFRAMES', 'FLAG_DETECT_ACCESS_UNITS'], respaldos: 'catalogo-respaldos.json (clave = i del item)' }

// Mecanismos de reproduccion en orden de preferencia. La app prueba el siguiente si uno falla en un canal y lo reporta en el campo `m` del evento; asi el cerebro aprende cual sirve para cada canal.
const MECANISMOS = [
  { id: 'media3', uso: 'principal; tolera canales sin cuadros IDR (campo d=1) y HLS irregular', ordenSinIdr: 1, orden: 1 },
  { id: 'vlc', uso: 'respaldo nativo si Media3 decodifica mal', ordenSinIdr: 2, orden: 3 },
  { id: 'webview', uso: 'ultimo recurso; no sirve para canales sin IDR (d=1)', ordenSinIdr: null, orden: 2 }
]

// Estado de los limites de cada fuente de busqueda (registro limites.cjs): cuales esperan y cuanto se amplio la busqueda.
function limitesDato(l) {
  if (!l || !l.fuentes) return ''
  const espera = l.fuentes.filter(f => f.estado === 'espera').map(f => f.fuente + ' ' + f.hastaMin + ' min')
  return '; ' + (espera.length ? 'en espera: ' + espera.join(', ') : 'ninguna fuente en espera') + '; ampliación x' + l.necesidad
}

function portadasDato(p) { return p && p.peliculas ? (p.peliculas - (p.sinPortada || 0)) + ' de ' + p.peliculas + ' películas con portada' : 'sin datos de portadas' }
function portadasEstado(p) { return !p || !p.peliculas ? 'aviso' : (p.sinPortada || 0) / p.peliculas > 0.1 ? 'aviso' : 'ok' }

const FAMILIAS = [
  { id: 'catalogo', nombre: 'Catálogo', motores: ['catalogo', 'identidad', 'titulos', 'novedades', 'podcasts', 'dormir'] },
  { id: 'enriquecimiento', nombre: 'Enriquecimiento', motores: ['portadas', 'anios'] },
  { id: 'fuentes', nombre: 'Fuentes', motores: ['buscador', 'series', 'cine', 'respaldos', 'medidor', 'livianas', 'reparto'] },
  { id: 'reproduccion', nombre: 'Reproducción', motores: ['reproduccion'] },
  { id: 'aprendizaje', nombre: 'Aprendizaje', motores: ['retroalimentacion', 'personalizacion'] },
  { id: 'operacion', nombre: 'Operación', motores: ['guardian', 'supervisor', 'vigia', 'diagnostico', 'sincronizacion'] }
]
// Agrupa los motores en familias (marca cada motor con su familia) y calcula el estado de cada familia.
function agrupar(motores) {
  return FAMILIAS.map(f => {
    const ms = motores.filter(m => f.motores.includes(m.id)); ms.forEach(m => { m.familia = f.id })
    const estado = ms.some(m => m.estado === 'aviso') ? 'aviso' : ms.some(m => m.estado === 'trabajando') ? 'trabajando' : ms.every(m => m.estado === 'espera' || m.estado === 'app') ? 'espera' : 'ok'
    return { id: f.id, nombre: f.nombre, estado, motores: ms.map(m => m.id) }
  })
}

// Metas: apertura < 2 s, primer cuadro p50 < 3 s (p95 < 8 s), exito a 30 s >= 98 %, canales con respaldo >= 80 %.
function metricas(r, c) {
  const a = r.apps || {}
  const respPct = c.total ? Math.round(100 * (c.conRespaldo || 0) / c.total) : null
  return {
    aperturaMs: a.aperturaP50 == null ? null : a.aperturaP50, primerCuadroMs: a.primerCuadroP50 == null ? null : a.primerCuadroP50, primerCuadroP95Ms: a.primerCuadroP95 == null ? null : a.primerCuadroP95,
    exitoPct: a.exitoPct == null ? null : a.exitoPct, respaldoPct: respPct, eventos: a.eventos || 0,
    metas: { aperturaMs: 2000, primerCuadroMs: 3000, primerCuadroP95Ms: 8000, exitoPct: 98, respaldoPct: 80 }
  }
}

// Que versiones de las apps estan en uso (72 h) y cuantas veces se cayeron.
const versiones = a => Object.entries(a && a.versiones || {}).sort((x, y) => y[1].t - x[1].t)
const caidasDe = a => versiones(a).reduce((s, x) => s + x[1].caidas, 0)
const versionesDe = a => versiones(a).slice(0, 4).map(x => '; ' + x[0] + (x[1].caidas ? ' (' + x[1].caidas + (x[1].caidas === 1 ? ' caída)' : ' caídas)') : '')).join('')
// Ultima version publicada de la app (app-version.json, lo escribe android-claude/publicar.cjs). Si algo no calza, las apps no reciben aviso.
function version(texto) {
  try {
    const v = JSON.parse(texto), a = v.android, s = v.samsung // la de Samsung la baja sola la TV (tizen/arranque.js)
    if (a.codigo > 0 && a.nombre && /^https:\/\/github\.com\/jmbozo\/iptv-lista\/releases\/download\/[^/]+\/Orbita\.apk$/.test(a.url) && /^[0-9a-f]{64}$/.test(a.sha256)) return Object.assign({ android: a }, s && s.codigo > 0 && s.nombre && /^[0-9a-f]{64}$/.test(s.sha256) ? { samsung: s } : {})
  } catch {}
  return null
}

function armar({ informe, corto, respaldos, ahora }) {
  const r = informe || {}, c = r.canales || {}, cer = r.cerebro || {}
  const sCorto = JSON.stringify(corto), sResp = JSON.stringify(respaldos)
  const rev = crypto.createHash('sha1').update(sCorto).digest('hex').slice(0, 12)
  const conCat = corto.items.filter(x => corto.cats[x.k]).length
  const dur = r.duracionSeg || 600
  const motores = [
    { id: 'catalogo', nombre: 'Catálogo', estado: conCat === corto.n ? 'ok' : 'aviso', dato: conCat + ' de ' + corto.n + ' con categoría' },
    { id: 'respaldos', nombre: 'Respaldos', estado: c.total && c.sinRespaldo / c.total > 0.5 ? 'aviso' : 'ok', dato: (c.conRespaldo || 0) + ' de ' + (c.total || 0) + ' canales con respaldo' },
    { id: 'sincronizacion', nombre: 'Sincronización', estado: 'ok', dato: 'catálogo corto ' + Math.round(Buffer.byteLength(sCorto) / 1024) + ' KB, respaldos ' + Math.round(Buffer.byteLength(sResp) / 1024) + ' KB' },
    { id: 'reproduccion', nombre: 'Reproducción', estado: c.sinIdr ? 'aviso' : 'ok', dato: (c.sinIdr || 0) + ' canales sin cuadros IDR (solo Media3/VLC)' },
    { id: 'diagnostico', nombre: 'Diagnóstico', estado: (r.fases ? 'ok' : 'aviso'), dato: r.fases ? 'ronda ' + dur + ' s medida por fases' : 'esperando la primera medición por fases' },
    { id: 'retroalimentacion', nombre: 'Retroalimentación', estado: caidasDe(r.apps) ? 'aviso' : (r.apps && r.apps.eventos) ? (r.apps.fallando ? 'aviso' : 'ok') : 'espera', dato: (r.apps && r.apps.eventos) ? r.apps.eventos + ' eventos de las apps, ' + r.apps.fallando + ' enlaces con fallos reales' + versionesDe(r.apps) : 'esperando reportes de las apps' + versionesDe(r.apps) },
    { id: 'buscador', nombre: 'Buscador de fuentes', estado: (r.candidatos || r.fuentes) ? 'ok' : 'aviso', dato: (r.candidatos || 0) + ' candidatos, ' + (r.nuevos || 0) + ' nuevos en la ronda' + limitesDato(r.limites) + (r.buscaRespaldos && r.buscaRespaldos.cobertura != null ? '; respaldos: cobertura ' + r.buscaRespaldos.cobertura + ' % (meta 80), ' + (r.buscaRespaldos.omitido ? 'en espera' : (r.buscaRespaldos.consultas || 0) + ' consultas, ' + (r.buscaRespaldos.nuevos || 0) + ' nuevos') + ', ritmo ' + r.buscaRespaldos.n + ' cada ' + r.buscaRespaldos.cadaMin + ' min' : '') },
    { id: 'anios', nombre: 'Años de películas', estado: r.anios ? (r.anios.pendientes > 0 ? 'trabajando' : 'ok') : 'espera', dato: r.anios ? r.anios.hallados + ' años hallados en la ronda, ' + r.anios.aplicados + ' aplicados, ' + (r.anios.corregidos || 0) + ' corregidos, ' + r.anios.pendientes + ' por buscar' : 'esperando la primera ronda con el motor' },
    { id: 'titulos', nombre: 'Títulos legibles', estado: 'ok', dato: (corto.tl || 0) + ' de ' + corto.n + ' títulos limpiados (extensión, etiquetas, calidad, año repetido)' },
    { id: 'identidad', nombre: 'Identidad de series', estado: 'ok', dato: (corto.items.filter(x => x.tp === 's' && !x.sn).length) + ' capítulos sueltos sin nombre de serie' },
    { id: 'portadas', nombre: 'Portadas', estado: portadasEstado(r.portadas), dato: portadasDato(r.portadas) },
    { id: 'personalizacion', nombre: 'Personalización', estado: 'app', dato: 'vive en la app (favoritos, historial)' }
  ]
  return {
    v: 1, fecha: new Date(ahora || Date.now()).toISOString(), ronda: r.ronda || 0,
    catalogo: { rev, items: corto.n, conRespaldo: Object.keys(respaldos).length, archivos: { corto: 'catalogo-corto.json', respaldos: 'catalogo-respaldos.json', completo: 'catalogo.json' } },
    reportes: { puerto: 8780, ruta: '/reporte', evento: '{u: url, e: ok|falla|estanca|decodifica, t: epoch ms}', lote: 'hasta 200 eventos' },
    sync: { revisarCadaMin: Math.max(10, Math.ceil(dur / 60) + 2) },
    reproduccion: Object.assign({ mecanismos: MECANISMOS, cambiarSiFalla: true, reportarMecanismo: true }, REPRODUCCION),
    diagnostico: { validos: r.validos || 0, duracionSeg: dur, fases: r.fases || null, alertas: (cer.diagnostico || []).filter(d => d.nivel !== 'ok').map(d => d.texto), calidadAlerta: !!(r.controlCalidad && r.controlCalidad.alerta) },
    motores,
    familias: agrupar(motores),
    // Los 4 numeros que dicen si el sistema esta al nivel. null = todavia sin datos de las apps.
    metricas: metricas(r, c)
  }
}
function escribir(informe, datos, dir) {
  const fs = require('fs'), k = require('./corto.cjs').armar(datos)
  const n = armar({ informe, corto: k.corto, respaldos: k.respaldos, ahora: Date.now() })
  // Catalogo de las apps nuevas (capitulos aparte): su propia revision, porque puede cambiar sin que cambie el de las anteriores.
  try { const t = fs.readFileSync(dir + '/catalogo-app.json'); n.catalogo.revApp = crypto.createHash('sha1').update(t).digest('hex').slice(0, 12); Object.assign(n.catalogo.archivos, { app: 'catalogo-app.json', series: 'series/' }); const m = n.motores.find(x => x.id === 'sincronizacion'); if (m) m.dato = 'catálogo de las apps ' + Math.round(t.length / 1024) + ' KB, con los capítulos aparte' } catch {}
  // Direccion publica del receptor (tunel de Cloudflare): la deja tunel-receptor.ps1 en la carpeta de la ronda local, una carpeta arriba del repositorio.
  try { const u = fs.readFileSync(require('path').join(dir, '..', 'tunel-receptor.txt'), 'utf8').trim(); if (/^https:\/\/[a-z0-9.-]+$/i.test(u)) n.reportes.url = u + '/reporte' } catch {}
  try { const v = version(fs.readFileSync(dir + '/app-version.json', 'utf8')); if (v) n.app = v } catch {}
  // Guardian de la ronda local (lo deja ronda.ps1 una carpeta arriba del repositorio).
  try {
    const g = JSON.parse(fs.readFileSync(require('path').join(dir, '..', 'guardian.json'), 'utf8'))
    n.motores.push({ id: 'guardian', nombre: 'Guardián', estado: g.fallosSeguidos >= 2 ? 'aviso' : 'ok', dato: g.fallosSeguidos ? g.fallosSeguidos + ' rondas seguidas con fallo' : 'sin fallos' + (g.ultimoOk ? ', última ronda ok ' + g.ultimoOk : '') })
  } catch {}
  const nv = informe && informe.novedades
  if (nv) n.motores.push({ id: 'novedades', nombre: 'Novedades de series', estado: nv.error ? 'aviso' : 'ok', dato: nv.error ? 'sin datos: ' + nv.error : nv.estrenos + ' estrenos, ' + nv.conCapitulos + ' con capítulos nuevos y ' + nv.nuevas + ' recién agregadas' })
  // Podcasts: van aparte del catalogo; la app baja podcasts.json solo si cambia su revision.
  try {
    const p = informe && informe.podcasts
    if (p && p.rev) n.podcasts = { rev: p.rev, items: p.total, archivos: { indice: 'podcasts.json', capitulos: 'podcasts/<i>.json' } }
    if (p) n.motores.push({ id: 'podcasts', nombre: 'Podcasts', estado: p.rev && p.total >= 50 ? 'ok' : 'aviso', dato: p.rev ? p.total + ' podcasts en español, ' + p.nuevos + ' con capítulo nuevo; ' + p.leidos + ' revisados en la ronda, ' + p.fallos + ' con fallo' + (p.ampliar && !p.ampliar.error ? '; ampliación: ' + (p.ampliar.espera ? 'en pausa por limite de la fuente' : p.ampliar.consultas + ' búsquedas, ' + p.ampliar.halladas + ' hallados, ' + p.ampliar.aprendidas + ' aprendidas') : '') : 'sin datos: ' + (p.error || 'error') })
    const z = p && p.dormir
    if (z) n.motores.push({ id: 'dormir', nombre: 'Para dormir', estado: z.error ? 'aviso' : 'ok', dato: z.error ? 'sin datos: ' + z.error : (p.sueno || 0) + ' tarjetas de sonidos y música; ' + (z.espera ? 'en pausa por limite de la fuente' : z.consultas + ' búsquedas, ' + z.fichas + ' revisadas, ' + z.nuevas + ' nuevas, ' + (z.cola || 0) + ' en espera') })
  } catch {}
  // Supervisor: cuantos motores andan bien, cuales se recuperaron solos y si hay un corte en curso.
  try {
    const s = informe && informe.supervisor
    if (s) { const c = s.cortes || {}, x = Object.keys(s.escudo || {}); n.motores.push({ id: 'supervisor', nombre: 'Supervisor', estado: s.conFalla.length || c.general || x.length ? 'aviso' : 'ok', dato: s.bien + ' de ' + s.total + ' motores bien' + (s.recuperados.length ? ', se recuperaron: ' + s.recuperados.join(', ') : '') + (s.conFalla.length ? ', en recuperacion: ' + s.conFalla.map(m => m.id).join(', ') : '') + (c.general ? ', corte de internet: no se castigo ningun enlace' : c.perdonados ? ', ' + c.perdonados + ' enlaces protegidos por caida de su servidor' : '') + (x.length ? ', catalogo anterior conservado en: ' + x.join(', ') : '') }) }
  } catch {}
  // Vigia: buscadores que trabajan sin traer nada y que se esta haciendo con ellos.
  try {
    const v = informe && informe.vigia, h = m => m < 60 ? m + ' min' : Math.round(m / 60) + ' h'
    if (v) n.motores.push({ id: 'vigia', nombre: 'Vigía', estado: v.aviso ? 'aviso' : 'ok', dato: v.aviso || (v.cero.length ? v.cero.map(x => x.id + ': ' + (x.descansaMin ? 'sin novedades, vuelve a intentar en ' + h(x.descansaMin) : x.remedio === 'lugar' ? 'lleno, haciendo lugar' : 'sin novedades, probando otras busquedas')).join(' · ') : 'ningún buscador estancado') + (v.volvieron.length ? ' · volvieron a traer: ' + v.volvieron.join(', ') : '') })
  } catch {}
  // Buscador de series: lo que sumo la ronda y lo que tiene en espera.
  try {
    const c = informe && informe.cine
    if (c) n.motores.push({ id: 'cine', nombre: 'Buscador de películas', estado: c.error || c.sinClave ? 'aviso' : c.espera ? 'espera' : 'ok', dato: c.error ? 'sin datos: ' + c.error : c.sinClave ? 'falta la clave de TMDB' : c.espera ? 'en pausa por limite de la fuente' : '+' + (c.peliculas || 0) + ' en la ultima ronda · ' + (c.total || 0) + ' halladas · ' + (c.enCola || 0) + ' en cola' })
    const lv = informe && informe.livianas
    if (lv) n.motores.push({ id: 'livianas', nombre: 'Copias livianas', estado: lv.falla || lv.calma ? 'aviso' : lv.pendientes ? 'trabajando' : 'ok', dato: lv.falla ? 'sin respuesta en la última ronda' : (lv.conLiviana || 0) + ' películas con copia liviana de reserva · ' + (lv.pendientes || 0) + ' por revisar' })
    const m = informe && informe.medidor
    if (m) n.motores.push({ id: 'medidor', nombre: 'Medidor de películas', estado: m.falla ? 'aviso' : m.pendientes ? 'trabajando' : 'ok', dato: m.falla ? 'sin respuesta en la última ronda' : m.medidas + ' medidas en la ronda, ' + m.pendientes + ' por medir · ' + m.dobladas + ' con audio en español, ' + (m.soloSub || 0) + ' solo subtituladas, ' + m.lentas + ' lentas · ' + (m.juntas || 0) + ' copias juntadas' })
    const p = informe && informe.reparto
    if (p) n.motores.push({ id: 'reparto', nombre: 'Reparto del esfuerzo', estado: 'ok', dato: p.cuidado + ' enlaces para cuidar y ' + p.sumar + ' para sumar (canales ' + p.cupos.tv + ', películas ' + p.cupos.peliculas + ', series ' + p.cupos.series + '); ' + p.atrasados + ' atrasados' })
    const s = informe && informe.series
    if (s) n.motores.push({ id: 'series', nombre: 'Buscador de series', estado: s.error ? 'aviso' : s.espera ? 'espera' : 'ok', dato: s.error ? 'sin datos: ' + s.error : s.espera ? 'en pausa por limite de la fuente' : s.series + ' series y ' + s.capitulos + ' capítulos nuevos en la ronda, ' + s.total + ' capítulos encontrados, ' + s.enCola + ' fichas en cola' + (s.temporadas ? '; ' + s.conRepuesto + ' de ' + s.temporadas + ' temporadas con repuesto, ' + s.riesgo + ' en recuperación, ' + s.aprendidas + ' búsquedas aprendidas' : '') })
  } catch {}
  n.familias = agrupar(n.motores)
  // Reversion: si el exito de las apps cae tras una revision nueva, las apps vuelven a la estable.
  try { require('./revision.cjs').aplicar(n, k, dir, informe) } catch (e) { console.error('Aviso: revision del catalogo no evaluada: ' + (e && e.message)) }
  fs.writeFileSync(dir + '/nucleo.json', JSON.stringify(n))
  return n
}
module.exports = { armar, escribir, version, REPRODUCCION }
