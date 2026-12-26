// Retroalimentacion de las apps: lo que pasa de verdad al reproducir llega al cerebro, sin credenciales ni servidor en internet.
//  App -> (red local) receptor.cjs en el PC -> reportes-app.jsonl (fuera del repositorio) -> cada ronda el generador lo lee y baja la prioridad de lo que falla.
// Evento: { t: epoch ms, u: url del enlace, e: 'ok' | 'falla' | 'estanca' | 'decodifica' }
'use strict'
const HORA = 3600000
const EVENTOS = new Set(['ok', 'falla', 'estanca', 'decodifica', 'abre']) // abre: la app mostro su primera pantalla (ms = tiempo de apertura); u = cualquier enlace del catalogo

// Valida un evento recibido de la red: devuelve la linea limpia o null.
const APP = /^(android|samsung)$/, VER = /^\d{1,3}(\.\d{1,3}){1,3}$/ // que app y que version lo mando (opcional: las viejas no lo dicen)
const deApp = (o, ev) => { if (APP.test(String(ev.a || '')) && VER.test(String(ev.v || ''))) { o.a = String(ev.a); o.v = String(ev.v) } return o }
function sanear(ev, ahora) {
  if (!ev || typeof ev !== 'object') return null
  if (ev.e === 'caida') { // la app se cerro o no pudo abrir: no lleva enlace. El texto es dato ajeno: se limpia, se corta y nunca sale de este PC.
    const x = String(ev.x || '').replace(/[a-z]+:\/\/\S+/gi, 'URL').replace(/[^\x20-\x7e\u00a1-\u017f]/g, ' ').slice(0, 300), t = Number(ev.t), o = deApp({ t: Number.isFinite(t) && t <= ahora + HORA && t >= ahora - 7 * 24 * HORA ? Math.round(t) : ahora, e: 'caida', x }, ev)
    return o.a && x.trim() ? o : null
  }
  const u = String(ev.u || ''), e = String(ev.e || '')
  if (!/^https?:\/\/[^\s]{4,480}$/i.test(u) || !EVENTOS.has(e)) return null
  let t = Number(ev.t)
  if (!Number.isFinite(t) || t > ahora + HORA || t < ahora - 7 * 24 * HORA) t = ahora
  const m = /^(media3|vlc|webview)$/.test(String(ev.m || '')) ? String(ev.m) : undefined // mecanismo de reproduccion usado (opcional)
  const o = deApp(m ? { t: Math.round(t), u, e, m } : { t: Math.round(t), u, e }, ev)
  const ms = Number(ev.ms) // tiempo hasta el primer cuadro de video (solo en eventos ok)
  if ((e === 'ok' || e === 'abre') && Number.isFinite(ms) && ms >= 50 && ms <= 120000) o.ms = Math.round(ms)
  if (e === 'abre' && !o.ms) return null
  if ((e === 'estanca' || e === 'ok') && ev.d) { const d = String(ev.d).replace(/[^\w .:-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80); if (d) o.d = d; if (e === 'estanca' && ms >= 50 && ms <= 6e5) o.ms = Math.round(ms) } // por que no se vio (dato ajeno: solo para leerlo aqui)
  return o
}

// Texto JSONL -> Map url -> { ok, mal, t } dentro de la ventana (horas).
function parsear(texto, ahora, ventanaH = 72) {
  const mapa = new Map()
  mapa.aperturas = [] // tiempos de apertura de la app (ms)
  mapa.apps = {} // 'android 3.5' -> { ok, mal, abre, caidas, t }
  const suma = (ev, k) => { if (!APP.test(ev.a || '') || !VER.test(ev.v || '')) return; const n = ev.a + ' ' + ev.v, q = mapa.apps[n] || (mapa.apps[n] = { ok: 0, mal: 0, abre: 0, caidas: 0, t: 0 }); q[k]++; q.t = Math.max(q.t, ev.t) }
  for (const ln of String(texto || '').split('\n')) {
    if (!ln.trim()) continue
    let ev; try { ev = JSON.parse(ln) } catch { continue }
    if (ev && ev.e === 'caida' && ev.t > ahora - ventanaH * HORA && ev.t <= ahora + HORA) { suma(ev, 'caidas'); continue }
    if (!ev || !EVENTOS.has(ev.e) || !ev.u || !(ev.t > ahora - ventanaH * HORA) || ev.t > ahora + HORA) continue
    suma(ev, ev.e === 'ok' ? 'ok' : ev.e === 'abre' ? 'abre' : 'mal')
    if (ev.e === 'abre') { if (ev.ms > 0 && ev.a !== 'samsung') mapa.aperturas.push(ev.ms); continue }
    const r = mapa.get(ev.u) || { ok: 0, mal: 0, t: 0 }
    if (ev.e === 'ok') { r.ok++; if (ev.ms > 0) (r.ms = r.ms || []).push(ev.ms) } else if (!/^lento/.test(ev.d || '')) r.mal++ // cambio por lentitud: no es un enlace malo
    r.t = Math.max(r.t, ev.t)
    if (/^(media3|vlc|webview)$/.test(ev.m || '')) { r.m = r.m || {}; const q = r.m[ev.m] || (r.m[ev.m] = { ok: 0, mal: 0 }); if (ev.e === 'ok') q.ok++; else q.mal++ }
    mapa.set(ev.u, r)
  }
  return mapa
}

// Mecanismo de reproduccion que conviene a un canal. Orden de calidad: Media3, WebView, VLC (sin IDR: Media3, VLC; WebView no sirve).
// Gana el de mayor calidad entre los que funcionan (algun ok y sin falla real). Sin datos devuelve null (la app usa el orden base).
// Los datos viejos salen de la ventana de 72 h, asi que el de mayor calidad se vuelve a probar solo.
const ORDEN = ['media3', 'webview', 'vlc'], ORDEN_SIN_IDR = ['media3', 'vlc']
function mejorMecanismo(m, sinIdr) {
  if (!m) return null
  const orden = sinIdr ? ORDEN_SIN_IDR : ORDEN
  const falla = q => q.mal >= 2 && q.mal > q.ok
  const sirve = orden.filter(id => m[id] && m[id].ok >= 1 && !falla(m[id]))
  if (sirve.length) return sirve[0]
  const noFalla = orden.filter(id => !(m[id] && falla(m[id])))
  return m && Object.keys(m).some(id => orden.includes(id)) && noFalla.length ? noFalla[0] : null
}

// Marca en cada enlace lo que dijeron las apps. Falla real: al menos 2 malos y mas malos que buenos.
function aplicar(items, mapa) {
  let eventos = 0, fallando = 0, conocidos = 0, aprendidos = 0
  const tiempos = []
  const mecanismos = {}
  for (const it of Object.values(items)) { if (it.appMal !== undefined || it.appFalla || it.appMec) { delete it.appOk; delete it.appMal; delete it.appFalla; delete it.appMec } }
  for (const [u, r] of mapa) {
    eventos += r.ok + r.mal
    if (r.ms) for (const x of r.ms) tiempos.push(x)
    const it = items[u]; if (!it) continue
    conocidos++
    it.appOk = r.ok; it.appMal = r.mal
    if (r.mal >= 2 && r.mal > r.ok) { it.appFalla = 1; fallando++ }
    if (r.m) {
      for (const [id, q] of Object.entries(r.m)) { const a = mecanismos[id] || (mecanismos[id] = { ok: 0, mal: 0 }); a.ok += q.ok; a.mal += q.mal }
      const mp = mejorMecanismo(r.m, it.d)
      if (mp) { it.appMec = mp; aprendidos++ }
    }
  }
  tiempos.sort((a, b) => a - b)
  const pct = p => tiempos.length ? tiempos[Math.min(tiempos.length - 1, Math.floor(p * tiempos.length))] : null
  const reproducciones = Object.values(mecanismos).reduce((s, q) => s + q.ok + q.mal, 0)
  const exito = reproducciones ? Math.round(100 * Object.values(mecanismos).reduce((s, q) => s + q.ok, 0) / reproducciones) : null
  const ap = (mapa.aperturas || []).slice().sort((a, b) => a - b)
  const pa = p => ap.length ? ap[Math.min(ap.length - 1, Math.floor(p * ap.length))] : null
  return { eventos, enlaces: mapa.size, conocidos, fallando, aprendidos, mecanismos, primerCuadroP50: pct(0.5), primerCuadroP95: pct(0.95), exitoPct: exito, aperturaP50: pa(0.5), aperturaP95: pa(0.95), aperturas: ap.length, versiones: mapa.apps || {} }
}

// Descarta lo viejo (para que el archivo no crezca sin fin). Devuelve el texto nuevo.
function recortar(texto, ahora, dias = 7) {
  return String(texto || '').split('\n').filter(ln => { try { return JSON.parse(ln).t > ahora - dias * 24 * HORA } catch { return false } }).join('\n') + '\n'
}
module.exports = { mejorMecanismo, sanear, parsear, aplicar, recortar, EVENTOS }
