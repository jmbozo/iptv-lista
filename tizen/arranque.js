'use strict'
// Arranque de Orbita en la TV. Es lo unico que solo cambia reinstalando, por eso es corto y no depende del resto.
//  1. Abre la version bajada si es mas nueva que la instalada y nunca fallo; si no, la que vino en el paquete.
//  2. Si algo revienta antes de la primera pantalla: vuelve a la instalada, no repite esa version y avisa en la TV. Nunca queda en negro.
//  3. Ya abierta, busca una version nueva (app-version.json), comprueba su huella y la deja lista para la proxima apertura.
//  4. Manda las caidas al receptor: app, version y texto del error. Nada personal.
var Arranque = (function () {
  const INSTALADA = { codigo: 143, nombre: '1.4.3' }, SCRIPTS = ['datos.js', 'reproductor.js', 'app.js']
  const BASE = 'https://jmbozo.github.io/iptv-lista/', HORA = 36e5, ESPERA = 30000
  const nativo = !!(window.webapis && window.webapis.avplay)
  const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v } catch (e) { return d } }
  const poner = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true } catch (e) { return false } }
  const bajar = (u, ms, cuerpo) => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open(cuerpo ? 'POST' : 'GET', u); x.timeout = ms; if (cuerpo) x.setRequestHeader('Content-Type', 'text/plain'); x.onload = () => { if (x.status === 200) ok(x.responseText); else no(new Error('HTTP ' + x.status)) }; x.onerror = () => no(new Error('red')); x.ontimeout = () => no(new Error('tiempo')); x.send(cuerpo || null) })

  /** SHA-256 en hexadecimal (crypto.subtle no existe en una app instalada de la TV). */
  function huella(texto) {
    const s = unescape(encodeURIComponent(texto)), n = s.length, total = ((n + 8 >> 6) + 1) * 16, w = new Array(64), K = [], H = []
    const m = new Uint32Array(total); let c = 2, k = 0
    while (k < 64) { let primo = true; for (let i = 2; i * i <= c; i++) if (c % i === 0) { primo = false; break } if (primo) { if (k < 8) H[k] = Math.pow(c, 1 / 2) * 4294967296 | 0; K[k++] = Math.pow(c, 1 / 3) * 4294967296 | 0 } c++ }
    for (let i = 0; i < n; i++) m[i >> 2] |= s.charCodeAt(i) << (24 - i % 4 * 8)
    m[n >> 2] |= 0x80 << (24 - n % 4 * 8); m[total - 2] = Math.floor(n / 536870912); m[total - 1] = n << 3
    const r = (x, y) => x >>> y | x << (32 - y)
    for (let b = 0; b < total; b += 16) {
      const v = H.slice()
      for (let i = 0; i < 64; i++) {
        if (i < 16) w[i] = m[b + i] | 0; else { const p = w[i - 15], q = w[i - 2]; w[i] = w[i - 16] + (r(p, 7) ^ r(p, 18) ^ p >>> 3) + w[i - 7] + (r(q, 17) ^ r(q, 19) ^ q >>> 10) | 0 }
        const e = v[4], a = v[0], t1 = v[7] + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + (e & v[5] ^ ~e & v[6]) + K[i] + w[i] | 0, t2 = (r(a, 2) ^ r(a, 13) ^ r(a, 22)) + (a & v[1] ^ a & v[2] ^ v[1] & v[2]) | 0
        v.pop(); v.unshift(t1 + t2 | 0); v[4] = v[4] + t1 | 0
      }
      for (let i = 0; i < 8; i++) H[i] = H[i] + v[i] | 0
    }
    return H.map(x => ('0000000' + (x >>> 0).toString(16)).slice(-8)).join('')
  }
  const firmaDe = p => huella(p.js.join('\n') + '\n' + p.css)

  // ---- caidas ----
  let vistas = {}
  function caida(texto) {
    const x = String(texto || 'error').replace(/[a-z]+:\/\/\S+/gi, 'URL').replace(/\s+/g, ' ').slice(0, 300)
    if (!nativo || vistas[x] || Object.keys(vistas).length > 4) return
    vistas[x] = 1; poner('caidas', leer('caidas', []).concat({ e: 'caida', a: 'samsung', v: A.version, t: Date.now(), x: x }).slice(-10)); if (abierta) enviar()
  }
  function enviar() {
    const l = leer('caidas', []); if (!l.length) return Promise.resolve()
    return bajar(BASE + 'nucleo.json?' + Date.now(), 15000).then(t => { const u = (JSON.parse(t).reportes || {}).url; if (/^https:/.test(u || '')) return bajar(u, 15000, JSON.stringify(l)).then(() => poner('caidas', leer('caidas', []).slice(l.length))) }).catch(() => {})
  }

  // ---- version bajada ----
  let abierta = false, fallo = false, lista = false, buscando = false, tFin, bajada = nativo ? leer('version', null) : null
  if (bajada && !(bajada.codigo > INSTALADA.codigo && Array.isArray(bajada.js) && bajada.css)) { bajada = null; poner('version', null) }
  // Dos aperturas seguidas sin llegar a la primera pantalla (tres si ya habia funcionado) bastan para desconfiar.
  if (bajada && (bajada.intentos || 0) >= (bajada.buena ? 3 : 2)) descartar('no llego a abrir')
  function descartar(por) { const c = bajada.codigo; poner('mala', c); poner('version', null); bajada = null; return 'version ' + c + ' descartada: ' + por }
  /** Baja la version nueva, si hay. Devuelve true si quedo lista para la proxima apertura. */
  function buscar() {
    if (!nativo || buscando) return Promise.resolve(false)
    buscando = true
    return bajar(BASE + 'app-version.json?' + Date.now(), 15000).then(t => {
      const v = JSON.parse(t).samsung, guardada = leer('version', null); poner('buscada', Date.now())
      if (!v || !(v.codigo > Math.max(INSTALADA.codigo, guardada ? guardada.codigo : 0)) || v.codigo === leer('mala', 0) || !/^[0-9a-f]{64}$/.test(v.sha256)) return false
      return bajar(BASE + 'tizen/paquete-' + Math.floor(v.codigo) + '.json', 60000).then(q => {
        const p = JSON.parse(q); if (p.codigo !== v.codigo || !Array.isArray(p.js) || !p.css || firmaDe(p) !== v.sha256) return false
        return poner('version', { codigo: p.codigo, nombre: String(p.nombre), js: p.js, css: p.css, intentos: 0 })
      })
    }).catch(() => false).then(si => { buscando = false; if (si) lista = true; return si })
  }

  // ---- si no abre ----
  function revento(texto) {
    if (abierta || fallo) { caida(texto); return }
    fallo = true; clearTimeout(tFin); caida(texto)
    if (bajada) { descartar(texto); enviar().then(() => location.reload()); return } // vuelve a la version instalada, que si abria
    avisar('Buscando una versión corregida…'); enviar()
    buscar().then(si => { if (abierta) return; if (si) location.reload(); else avisar('Pulsa OK para intentarlo de nuevo.') })
  }
  function avisar(texto) {
    let d = document.getElementById('caida')
    if (!d) { d = document.createElement('div'); d.id = 'caida'; d.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:99;background:#0B1220;color:#F1F5FB;text-align:center;padding-top:400px;font-size:36px;line-height:56px'; document.body.appendChild(d); document.addEventListener('keydown', tecla, true) }
    d.innerHTML = '<div style="font-size:56px;font-weight:700;line-height:80px">Órbita no pudo abrir</div><div id="caidaT"></div><div style="color:#9DACC4;font-size:28px">Versión ' + A.version + '</div>'; document.getElementById('caidaT').textContent = texto
  }
  function tecla(e) {
    if (!fallo) return
    e.preventDefault(); e.stopPropagation()
    if (e.keyCode === 13) location.reload(); else if (e.keyCode === 10009) try { window.tizen.application.getCurrentApplication().exit() } catch (x) { /* navegador */ }
  }
  window.addEventListener('error', e => { if (e.message) revento(e.message + ' (' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0) + ')') }) // las imagenes que no cargan no traen mensaje
  window.addEventListener('unhandledrejection', e => { const r = e.reason; if (r && /^(Type|Reference|Syntax|Range)Error$/.test(r.name) || !abierta) revento(r && (r.name || '') + ' ' + (r.message || r)) })

  const A = {
    version: bajada ? bajada.nombre : INSTALADA.nombre, INSTALADA: INSTALADA, huella: huella, firmaDe: firmaDe,
    /** La app avisa que ya mostro su primera pantalla. */
    listo() {
      if (abierta) return
      abierta = true; clearTimeout(tFin); const d = document.getElementById('caida'); if (d) { fallo = false; d.parentNode.removeChild(d) }
      if (bajada) { bajada.intentos = 0; bajada.buena = true; poner('version', bajada) }
      if (nativo) setTimeout(() => { enviar(); buscar() }, 8000)
    }
  }
  // Al volver a la app (la TV la deja dormida, no la cierra) se estrena la version lista, salvo que haya un video.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !abierta || document.documentElement.classList.contains('viendo')) return
    if (lista) location.reload(); else if (Date.now() - leer('buscada', 0) > 6 * HORA) buscar()
  })

  tFin = setTimeout(() => revento('no mostro nada en ' + ESPERA / 1000 + ' s'), ESPERA)
  A.abrir = () => {
    if (!bajada) { SCRIPTS.forEach(s => document.write('<script src="' + s + '"><\/script>')); return }
    bajada.intentos = (bajada.intentos || 0) + 1; poner('version', bajada)
    const viejo = document.querySelector('link[rel="stylesheet"]'), css = document.createElement('style'); css.textContent = bajada.css; document.head.appendChild(css); if (viejo) viejo.parentNode.removeChild(viejo)
    for (const js of bajada.js) { if (fallo) break; const s = document.createElement('script'); s.textContent = js; document.body.appendChild(s) }
  }
  return A
})()
Arranque.abrir()
