'use strict'
// Vuelve a envolver un MP4 para la TV: lee el indice del archivo, arma el envase de nuevo (sin las cajas que traban al reproductor de Samsung)
// y entrega imagen y sonido tal cual vienen (MediaSource). No descifra nada: un archivo cifrado de verdad se rechaza.
var Envase = (function () {
  const CAJA = 'moov trak mdia minf stbl edts'.split(' ')
  const tipo = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]), n4 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0, i4 = (b, p) => n4(b, p) | 0, n8 = (b, p) => n4(b, p) * 4294967296 + n4(b, p + 4)
  /** Caja en p: [id, largo, inicio del contenido]. */
  function caja(b, p, fin) { let t = n4(b, p), c = p + 8; if (t === 1) { t = n8(b, p + 8); c = p + 16 } else if (t === 0) t = fin - p; return [tipo(b, p + 4), t, c] }
  function hijas(b, a, z, f) { while (a + 8 <= z) { const c = caja(b, a, z); if (c[1] < 8 || a + c[1] > z) return; f(c[0], c[2], a + c[1], a); a += c[1] } }
  const hex = x => ('0' + x.toString(16)).slice(-2)
  /** Nombre del codec como lo pide MediaSource; vacio si no se conoce o viene cifrado. */
  function codec(b, e) {
    const id = tipo(b, e + 4), fin = e + n4(b, e); let r = ''
    if (/^avc[13]$/.test(id)) hijas(b, e + 86, fin, (k, c) => { if (k === 'avcC') r = id + '.' + hex(b[c + 1]) + hex(b[c + 2]) + hex(b[c + 3]) })
    else if (/^h(vc|ev)1$/.test(id)) hijas(b, e + 86, fin, (k, c) => {
      if (k !== 'hvcC') return; let v = n4(b, c + 2), q = 0; for (let i = 0; i < 32; i++) { q = (q << 1 | v & 1) >>> 0; v >>>= 1 }
      const s = []; for (let i = 0; i < 6; i++) s.push(b[c + 6 + i].toString(16)); while (s.length && s[s.length - 1] === '0') s.pop()
      r = [id, ['', 'A', 'B', 'C'][b[c + 1] >> 6] + (b[c + 1] & 31), q.toString(16), (b[c + 1] & 32 ? 'H' : 'L') + b[c + 12]].concat(s).join('.')
    })
    else if (id === 'mp4a') hijas(b, e + 36, fin, (k, c, z) => {
      if (k !== 'esds') return; let p = c + 4; const largo = () => { let n = 0, x; do { x = b[p++]; n = n << 7 | x & 127 } while (x & 128); return n }
      while (p < z) { const t = b[p++]; largo(); if (t === 3) { const g = b[p + 2]; p += 3; if (g & 128) p += 2; if (g & 64) p += b[p] + 1; if (g & 32) p += 2 } else if (t === 4) { const o = b[p]; r = 'mp4a.' + hex(o); if (o !== 64) return; p += 13 } else if (t === 5) { r = 'mp4a.40.' + (b[p] >> 3); return } else return }
    })
    else if (id === 'ac-3' || id === 'ec-3') r = id
    return r
  }
  function pista(b, a, z, escala) {
    const t = { cts: null, clave: null, media: 0, vacio: 0, on: true }; let stts, stsc, stsz, stco, co64, ctts, stss
    const entra = (id, c, f, p) => {
      if (id === 'tkhd') { t.tkhd = b.subarray(p, f); t.on = !!(b[c + 3] & 1) } else if (id === 'mdhd') { t.mdhd = b.subarray(p, f); const q = b[c] ? 20 : 12; t.esc = n4(b, c + q); const l = b[c + q + (b[c] ? 12 : 8)] << 8 | b[c + q + (b[c] ? 13 : 9)]; t.l = [10, 5, 0].map(k => String.fromCharCode((l >> k & 31) + 96)).join('') }
      else if (id === 'hdlr') { t.hdlr = b.subarray(p, f); t.tipo = tipo(b, c + 8) } else if (id === 'elst') { let q = c + 8; const v = b[c]; for (let k = n4(b, c + 4); k--; q += v ? 20 : 12) { const d = v ? n8(b, q) : n4(b, q), m = v ? i4(b, q + 12) : i4(b, q + 4), nada = v ? i4(b, q + 8) < 0 : m < 0; if (nada) t.vacio += d / escala; else { t.media = m; break } } }
      else if (id === 'vmhd' || id === 'smhd') t.cab = b.subarray(p, f); else if (id === 'dinf') t.dinf = b.subarray(p, f)
      else if (id === 'stsd') { t.stsd = b.subarray(p, f); t.cod = n4(b, c + 4) ? codec(b, c + 8) : '' }
      else if (id === 'stts') stts = c; else if (id === 'stsc') stsc = c; else if (id === 'stsz') stsz = c; else if (id === 'stco') stco = c; else if (id === 'co64') co64 = c; else if (id === 'ctts') ctts = c; else if (id === 'stss') stss = c
      else if (CAJA.indexOf(id) >= 0) hijas(b, c, f, entra)
    }
    hijas(b, a, z, entra); if (t.tipo !== 'vide' && t.tipo !== 'soun') return null
    const N = stsz ? n4(b, stsz + 8) : 0; if (!N || !stts || !stsc || !(stco || co64) || !t.esc) return null
    const fijo = n4(b, stsz + 4); t.n = N; t.tam = new Uint32Array(N); t.sitio = new Float64Array(N); t.dts = new Float64Array(N + 1)
    for (let i = 0; i < N; i++) t.tam[i] = fijo || n4(b, stsz + 12 + i * 4)
    let i = 0, x = 0; for (let k = 0, m = n4(b, stts + 4); k < m; k++) { const d = n4(b, stts + 12 + k * 8); for (let c = n4(b, stts + 8 + k * 8); c-- && i < N;) { t.dts[i++] = x; x += d } } while (i <= N) t.dts[i++] = x
    if (ctts) { t.cts = new Int32Array(N); i = 0; for (let k = 0, m = n4(b, ctts + 4); k < m; k++) { const d = i4(b, ctts + 12 + k * 8); for (let c = n4(b, ctts + 8 + k * 8); c-- && i < N;) t.cts[i++] = d } }
    if (stss) { t.clave = new Uint8Array(N); for (let k = 0, m = n4(b, stss + 4); k < m; k++) t.clave[n4(b, stss + 8 + k * 4) - 1] = 1 }
    const nc = n4(b, (stco || co64) + 4), ns = n4(b, stsc + 4); i = 0
    for (let k = 0, s = 0; k < nc && i < N; k++) { while (s + 1 < ns && n4(b, stsc + 8 + (s + 1) * 12) <= k + 1) s++; let p = stco ? n4(b, stco + 8 + k * 4) : n8(b, co64 + 8 + k * 8); for (let c = n4(b, stsc + 12 + s * 12); c-- && i < N; i++) { t.sitio[i] = p; p += t.tam[i] } }
    if (i < N) return null
    return t
  }
  /** Indice completo (la caja moov) -> imagen y sonido con sus tiempos en segundos. sirve(mime) dice que sabe abrir esta TV. */
  function leer(b, sirve) {
    const pistas = [], c0 = caja(b, 0, b.length); let mvhd = null, esc = 1000
    hijas(b, c0[2], c0[1], (id, c, f, p) => { if (id === 'mvhd') { mvhd = b.subarray(p, f); esc = n4(b, c + (b[c] ? 20 : 12)) || 1000 } })
    hijas(b, c0[2], c0[1], (id, c, f) => { if (id === 'trak') { const t = pista(b, c, f, esc); if (t) pistas.push(t) } })
    pistas.forEach(t => { t.mime = (t.tipo === 'vide' ? 'video' : 'audio') + '/mp4; codecs="' + t.cod + '"' })
    const v = pistas.filter(t => t.tipo === 'vide' && t.cod)[0], au = pistas.filter(t => t.tipo === 'soun'), ok = au.filter(t => t.cod && sirve(t.mime)), a = ok.filter(t => /^(spa|esp)/.test(t.l))[0] || ok.filter(t => t.on)[0] || ok[0]
    if (!mvhd || !v || !sirve(v.mime) || au.length && !a) return null
    const l = a ? [v, a] : [v], corre = Math.max.apply(null, l.map(t => t.media / t.esc)) // el primer cuadro nunca queda antes de cero
    l.forEach(t => { t.corre = Math.round((corre - t.media / t.esc + t.vacio) * t.esc) })
    return { mvhd: mvhd, l: l, v: v, a: a, dur: Math.max.apply(null, l.map(t => (t.dts[t.n] + t.corre) / t.esc)) }
  }
  function une(l) { let n = 0; l.forEach(x => { n += x.length }); const r = new Uint8Array(n); n = 0; l.forEach(x => { r.set(x, n); n += x.length }); return r }
  const num = x => [x >>> 24, x >>> 16 & 255, x >>> 8 & 255, x & 255]
  function arma(id, l) { const c = une(l.map(x => x.length === undefined ? [x] : x)); return une([num(c.length + 8), [0, 1, 2, 3].map(k => id.charCodeAt(k)), c]) }
  const CERO = [0, 0, 0, 0]
  function inicio(m, t) {
    const id = t.tkhd.subarray(t.tkhd[8] ? 28 : 20, t.tkhd[8] ? 32 : 24), vacia = x => arma(x, [CERO, CERO])
    const stbl = arma('stbl', [t.stsd, vacia('stts'), vacia('stsc'), arma('stsz', [CERO, CERO, CERO]), vacia('stco')])
    return une([arma('ftyp', [[105, 115, 111, 53], CERO, [105, 115, 111, 53, 105, 115, 111, 54, 109, 112, 52, 49]]),
      arma('moov', [m.mvhd, arma('trak', [t.tkhd, arma('mdia', [t.mdhd, t.hdlr, arma('minf', [t.cab || [], t.dinf || [], stbl])])]), arma('mvex', [arma('trex', [CERO, id, num(1), CERO, CERO, CERO])])])])
  }
  /** Primera muestra que parte en ese segundo o despues. */
  function desde(t, s) { const x = s * t.esc - t.corre; let a = 0, z = t.n; while (a < z) { const k = a + z >> 1; if (t.dts[k] < x) a = k + 1; else z = k } return a }
  /** Cuadro completo del que se puede partir para ver el segundo s. */
  function clave(t, s) { let k = Math.min(desde(t, s), t.n - 1); while (k > 0 && (t.clave && !t.clave[k] || (t.dts[k] + (t.cts ? t.cts[k] : 0) + t.corre) / t.esc > s)) k--; return k }
  /** Muestras a..z de una pista; toma(sitio, largo) entrega sus bytes. */
  function trozo(t, a, z, serie, toma) {
    const id = t.tkhd.subarray(t.tkhd[8] ? 28 : 20, t.tkhd[8] ? 32 : 24), n = z - a, tabla = new Uint8Array(n * 16), datos = [], base = t.dts[a] + t.corre
    for (let i = 0; i < n; i++) { const k = a + i; tabla.set(num(t.dts[k + 1] - t.dts[k]).concat(num(t.tam[k]), num(!t.clave || t.clave[k] ? 0x2000000 : 0x1010000), num(t.cts ? t.cts[k] : 0)), i * 16); datos.push(toma(t.sitio[k], t.tam[k])) }
    const hace = d => arma('moof', [arma('mfhd', [CERO, num(serie)]), arma('traf', [arma('tfhd', [[0, 2, 0, 0], id]), arma('tfdt', [[1, 0, 0, 0], num(Math.floor(base / 4294967296)), num(base % 4294967296)]), arma('trun', [[1, 0, 15, 1], num(n), num(d), tabla])])])
    return une([hace(hace(0).length + 8), arma('mdat', datos)])
  }

  const LEJOS = 60, TROZO = 4, LARGO = 12 // segundos: reserva, primer pedazo y los siguientes (menos pedidos = menos esperas)
  /** Abre url en el <video>. o: avanza() mientras baja, falla(motivo). Devuelve cerrar(). */
  function abrir(vid, url, pos, o) {
    let fuera = false, xhr = null, m = null, ms = new window.MediaSource(), total = 0, serie = 0, k = 0, ka = 0, ocupado = false, tanda = 0, tic = 0, reint = 0; const dir = window.URL.createObjectURL(ms)
    const mal = e => { if (fuera) return; cerrar(); o.falla(e) }
    function cerrar() { fuera = true; tanda++; clearInterval(tic); clearTimeout(reint); if (xhr) { xhr.onreadystatechange = xhr.onload = xhr.onerror = xhr.ontimeout = null; xhr.abort() } vid.removeEventListener('seeking', salto); try { window.URL.revokeObjectURL(dir) } catch (e) { /* ya no estaba */ } }
    /** Un pedazo del archivo. Si el servidor falla, espera un poco y repite (pocas veces). */
    function pide(p, n, f, va) {
      const de = tanda, otra = por => { if (fuera || de !== tanda) return; if ((va || 0) >= 4) { mal(por); return } reint = setTimeout(() => { if (!fuera && de === tanda) pide(p, n, f, (va || 0) + 1) }, 1000 * ((va || 0) + 1)) }
      const x = xhr = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.timeout = 60000; x.setRequestHeader('Range', 'bytes=' + p + '-' + (p + n - 1))
      x.onreadystatechange = () => { if (x.readyState === 2 && x.status === 200 && !fuera) { x.onload = x.onerror = null; x.abort(); mal('sin rango') } }
      x.onprogress = () => { if (!fuera) o.avanza() }
      x.onload = () => { if (fuera || de !== tanda) return; if (x.status !== 206) { otra('servidor ' + x.status); return } total = total || +((x.getResponseHeader('Content-Range') || '').split('/')[1]) || 0; const b = new Uint8Array(x.response); if (b.length < n && p + b.length < total) { otra('corto'); return } f(b) }
      x.onerror = x.ontimeout = () => otra('red'); x.send()
    }
    /** Busca el indice, este al principio o al final. */
    function indice(b, p, vueltas) {
      let a = 0; while (a + 16 <= b.length) { const c = caja(b, a, total - p); if (c[1] < 8) { mal('indice'); return } if (c[0] === 'moov') { const s = p + a; if (c[1] > 6e7) mal('indice'); else if (a + c[1] <= b.length) listo(b.subarray(a, a + c[1])); else pide(s, c[1], listo); return } a += c[1] }
      if (p + a + 16 > total || vueltas > 12) { mal('indice'); return } pide(p + a, Math.min(65536, total - p - a), q => indice(q, p + a, vueltas + 1))
    }
    const sbs = []
    function listo(b) {
      try { m = leer(b, x => window.MediaSource.isTypeSupported(x)) } catch (e) { m = null } if (!m) { mal('formato'); return }
      if (ms.readyState !== 'open') { mal('cerrado'); return }
      try { m.l.forEach(t => { const s = ms.addSourceBuffer(t.mime); s.cola = []; s.addEventListener('updateend', () => sigue(s)); s.addEventListener('error', () => mal('envase')); sbs.push(s) }); ms.duration = m.dur; m.l.forEach((t, j) => mete(sbs[j], inicio(m, t))) } catch (e) { mal(e.name); return }
      ubica(pos > 10000 && pos / 1000 < m.dur - 30 ? pos / 1000 : 0); vid.addEventListener('seeking', salto); tic = setInterval(bombea, 400); bombea()
    }
    function mete(s, x) { s.cola.push(x); sigue(s) }
    function sigue(s) {
      if (fuera || s.updating || !s.cola.length) return; const x = s.cola[0]
      try { if (x.quita) { s.cola.shift(); if (x.quita[1] > x.quita[0]) s.remove(x.quita[0], x.quita[1]); else sigue(s) } else { s.appendBuffer(x); s.cola.shift() } } catch (e) { if (e.name !== 'QuotaExceededError') mal(e.name); else if (vid.currentTime > 6 && s.buffered.length && s.buffered.start(0) < vid.currentTime - 5) try { s.remove(0, vid.currentTime - 4) } catch (f) { mal(f.name) } }
    }
    const hasta = s => { const t = vid.currentTime, b = s.buffered; for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.5 && t < b.end(i)) return b.end(i); return t }
    let punto = 0, nuevo = true; function ubica(s) { punto = s; nuevo = true; k = clave(m.v, s); ka = m.a ? desde(m.a, (m.v.dts[k] + m.v.corre) / m.v.esc) : 0 }
    function salto() { const t = vid.currentTime; if (!m || Math.abs(t - punto) < 1 && serie < 3 || sbs.every(s => hasta(s) > t + 0.5)) return; tanda++; if (xhr) xhr.abort(); clearTimeout(reint); ocupado = false; sbs.forEach(s => { s.cola = s.cola.filter(x => x.length && serieDe(x) === 0); mete(s, { quita: [0, m.dur + 10] }) }); ubica(t); bombea() }
    const serieDe = x => tipo(x, 4) === 'ftyp' ? 0 : 1
    function bombea() {
      if (fuera || ocupado || ms.readyState === 'closed') return; sbs.forEach(sigue); if (sbs.some(s => s.cola.length || s.updating)) return
      const t = vid.currentTime; if (k >= m.v.n && (!m.a || ka >= m.a.n)) { if (ms.readyState === 'open') try { ms.endOfStream() } catch (e) { /* ya termino */ } return }
      if (Math.min.apply(null, sbs.map(hasta)) - t > LEJOS) return
      sbs.forEach(s => { if (t > 30 && s.buffered.length && s.buffered.start(0) < t - 20) mete(s, { quita: [0, t - 10] }) })
      const v = m.v, a = m.a, k0 = k, a0 = ka; let k1 = k0; if (k0 < v.n) { k1++; while (k1 < v.n && (v.clave && !v.clave[k1] || v.dts[k1] - v.dts[k0] < (nuevo ? TROZO : LARGO) * v.esc)) k1++ } const a1 = !a ? 0 : k1 >= v.n ? a.n : Math.max(a0, desde(a, (v.dts[k1] + v.corre) / v.esc))
      const zona = (t, i, z) => { let p = Infinity, q = 0; for (; i < z; i++) { if (t.sitio[i] < p) p = t.sitio[i]; if (t.sitio[i] + t.tam[i] > q) q = t.sitio[i] + t.tam[i] } return [p, q] }
      const zs = []; if (k1 > k0) zs.push(zona(v, k0, k1)); if (a && a1 > a0) zs.push(zona(a, a0, a1))
      if (zs.length > 1) { const p = Math.min(zs[0][0], zs[1][0]), q = Math.max(zs[0][1], zs[1][1]); if (q - p < 1.3 * (zs[0][1] - zs[0][0] + zs[1][1] - zs[1][0]) + 1e6) zs.splice(0, 2, [p, q]) }
      if (zs.some(z => z[1] - z[0] > 8e7)) { mal('desordenado'); return }
      ocupado = true; const de = tanda, hay = []
      const baja = () => {
        if (hay.length < zs.length) { const z = zs[hay.length]; pide(z[0], z[1] - z[0], b => { hay.push(b); baja() }); return }
        if (fuera || de !== tanda) return
        const toma = (p, n) => { for (let i = 0; i < zs.length; i++) if (p >= zs[i][0] && p + n <= zs[i][1]) return hay[i].subarray(p - zs[i][0], p - zs[i][0] + n); throw new Error('hueco') }
        try { if (k1 > k0) mete(sbs[0], trozo(v, k0, k1, ++serie, toma)); if (a && a1 > a0) mete(sbs[1], trozo(a, a0, a1, ++serie, toma)) } catch (e) { mal(e.name); return }
        k = k1; ka = a1; nuevo = false; ocupado = false; bombea()
      }
      baja()
    }
    ms.addEventListener('sourceopen', () => { if (!fuera && !m && !serie) { serie = 0; pide(0, 65536, b => { if (tipo(b, 4) !== 'ftyp') mal('no es mp4'); else indice(b, 0, 0) }) } }); vid.src = dir
    return cerrar
  }
  return { leer, inicio, trozo, desde, clave, abrir }
})()

// Motor de video con una sola cara: AVPlay en la TV; <video> (con hls.js si hace falta) en el navegador de pruebas.
var Motor = (function () {
  const nativo = !!(window.webapis && window.webapis.avplay), av = nativo ? window.webapis.avplay : null, vid = document.getElementById('vid')
  const nada = () => {}, probar = f => { try { return f() } catch (e) { return undefined } } // va primero: la TV la usa apenas arranca
  let vez = 0, cb = {}, hls = null, dur = 0, ahora = 0
  const idioma = (x, n) => { const l = String(x || '').toLowerCase(); if (!l || l === 'und' || l === 'unknown') return 'Pista ' + n; if (/^(es|spa)/.test(l)) return 'Español'; if (/^en/.test(l)) return 'Inglés'; if (/^(pt|por)/.test(l)) return 'Portugués'; if (/^fr/.test(l)) return 'Francés'; if (/^(ja|jpn)/.test(l)) return 'Japonés'; if (/^(ko|kor)/.test(l)) return 'Coreano'; if (/^it/.test(l)) return 'Italiano'; if (/^(de|ger|deu)/.test(l)) return 'Alemán'; return l.toUpperCase() }
  const esEs = l => /^(es|spa)/i.test(l || '')
  // Volumen de 0 a 1 para apagar de a poco. La TV solo deja mover su propio volumen: se guarda el que habia y se repone al terminar.
  let volBase = null, volPuesto = 0, volMano = false
  const volTv = f => probar(() => {
    const a = window.tizen.tvaudiocontrol, guardado = v => { if (v === null) localStorage.removeItem('volTv'); else localStorage.setItem('volTv', v) }
    if (f >= 1) { if (volBase !== null && !volMano) a.setVolume(volBase); volBase = null; volMano = false; guardado(null); return }
    if (volMano) return
    if (volBase === null) { volBase = a.getVolume(); guardado(volBase) } else if (a.getVolume() !== volPuesto) { volMano = true; guardado(null); return } // alguien movio el volumen: manda el control
    volPuesto = Math.round(volBase * f); a.setVolume(volPuesto)
  })
  if (nativo) probar(() => { const v = localStorage.getItem('volTv'); if (v !== null) { window.tizen.tvaudiocontrol.setVolume(+v); localStorage.removeItem('volTv') } }) // se cerro a medio bajar
  const estado = () => { try { return av.getState() } catch (e) { return 'NONE' } }

  const N = {
    abrir(url, pos, o) {
      const v = ++vez, vigente = f => function () { if (v === vez) f.apply(null, arguments) }
      cb = o; dur = 0; ahora = pos || 0
      probar(() => { if (estado() !== 'NONE' && estado() !== 'IDLE') av.stop() }); probar(() => av.close())
      try {
        av.open(url)
        probar(() => av.setStreamingProperty('USER_AGENT', 'IPTV-Claude/1.5'))
        av.setListener({
          onbufferingstart: vigente(() => cb.carga(true)), onbufferingprogress: vigente(p => { if (cb.avanza) cb.avanza(+p || 0) }), onbufferingcomplete: vigente(() => cb.carga(false)),
          oncurrentplaytime: vigente(t => { ahora = t; cb.tiempo(t) }), onstreamcompleted: vigente(() => cb.fin()), onerror: vigente(e => cb.falla(String(e))), onevent: nada, ondrmevent: nada,
          onsubtitlechange: vigente((d, t) => cb.subtitulo(t, +d || 0))
        })
        av.setDisplayRect(0, 0, 1920, 1080); probar(() => av.setDisplayMethod('PSP_DISPLAY_METHOD_LETTER_BOX'))
        av.prepareAsync(vigente(() => {
          dur = probar(() => av.getDuration()) || 0
          const parte = vigente(() => { try { av.play(); cb.listo() } catch (e) { cb.falla(e.name) } })
          if (pos > 10000 && dur > 0 && pos < dur - 30000) { try { av.seekTo(pos, parte, parte) } catch (e) { parte() } } else parte()
        }), vigente(e => cb.falla((e && e.name) || 'prepare')))
      } catch (e) { setTimeout(vigente(() => cb.falla(e.name)), 0) }
    },
    cerrar() { vez++; probar(() => av.stop()); probar(() => av.close()) },
    pausa() { probar(() => av.pause()) }, seguir() { probar(() => av.play()) }, pausado: () => estado() === 'PAUSED',
    ir(ms) { ahora = ms; try { av.seekTo(ms, nada, nada) } catch (e) { /* en vivo no se puede */ } },
    dur: () => dur, pos: () => ahora, /** Por donde va de verdad, segun la TV. */ real: () => +probar(() => av.getCurrentTime()) || ahora, estado: estado,
    alto() { const s = probar(() => av.getCurrentStreamInfo()) || []; for (const x of s) if (x.type === 'VIDEO') { const i = probar(() => JSON.parse(x.extra_info)) || {}; return +(i.Height || i.height) || 0 } return 0 },
    pistas(tipo) { const r = []; for (const x of probar(() => av.getTotalTrackInfo()) || []) if (x.type === tipo) { const i = probar(() => JSON.parse(x.extra_info)) || {}, l = i.language || i.track_lang; r.push({ id: x.index, es: esEs(l), l: String(l || ''), n: idioma(l, r.length + 1) }) } const sel = (probar(() => av.getCurrentStreamInfo()) || []).filter(x => x.type === tipo)[0]; r.forEach(x => { x.sel = !!sel && sel.index === x.id }); return r },
    /** Lo que la TV dice del video, tal cual (para el informe cuando no hay imagen). */
    ficha() { return (probar(() => av.getCurrentStreamInfo()) || []).map(x => x.type + (x.type === 'VIDEO' ? String(x.extra_info) : '')).join(' ') },
    /** La TV dice que hay audio pero ningun video en curso: suena y no se ve. */
    sinVideo() { const s = probar(() => av.getCurrentStreamInfo()); return !!(s && s.length) && s.some(x => x.type === 'AUDIO') && !s.some(x => x.type === 'VIDEO') },
    elegir(tipo, id) { probar(() => av.setSelectTrack(tipo, id)) },
    volumen: volTv,
    fondo(oculto) { probar(() => { if (oculto) av.suspend(); else av.restore() }) }
  }

  // El navegador de una TV abre HLS por si mismo y asi no depende de los permisos (CORS) del servidor; hls.js queda de segundo intento.
  const enTv = /Tizen|Web0S|SMART-TV/i.test(navigator.userAgent) && !!vid.canPlayType('application/vnd.apple.mpegurl')
  let suelta = null // cierra el MP4 vuelto a envolver
  const W = {
    env: {}, // copias que piden el envase nuevo
    bloqueada: u => location.protocol === 'https:' && /^http:/i.test(u),
    abrir(url, pos, o) {
      const v = ++vez, vigente = f => () => { if (v === vez) f() }; cb = o; W.soltar()
      // En la TV, si un MP4 falla directo (o no muestra imagen) se prueba una vez mas vuelto a envolver, desde donde iba.
      const malo = por => { if (nativo && !W.env[url] && window.MediaSource && /\.(mp4|m4v|mov)(\?|$)/i.test(url)) { W.env[url] = por; W.abrir(url, vid.currentTime * 1000 || pos, o) } else cb.falla(por) }
      const esHls = /\.m3u8|\/play\//i.test(url)
      if (W.bloqueada(url)) { setTimeout(vigente(() => cb.falla('http')), 0); return }
      vid.onwaiting = vigente(() => cb.carga(true)); vid.onplaying = vigente(() => { cb.carga(false) }); let ini = -1; vid.ontimeupdate = vigente(() => { if (ini < 0) ini = vid.currentTime; if (nativo && vid.currentTime - ini > 3 && !vid.videoWidth) { ini = Infinity; malo('sin imagen'); return } cb.tiempo(vid.currentTime * 1000) }); vid.onended = vigente(() => cb.fin()); vid.onerror = vigente(() => { if (esHls && enTv && !hls && window.Hls) conHls(); else malo('video ' + ((vid.error || {}).code || '')) })
      let baja = 0; vid.onprogress = vigente(() => { if (cb.avanza) cb.avanza(++baja) }) // mientras baje algo, se le da tiempo
      vid.onloadedmetadata = vigente(() => { if (pos > 10000 && pos < W.dur() - 30000) vid.currentTime = pos / 1000; vid.play().catch(nada); cb.listo() })
      const conHls = () => { hls = new window.Hls(); hls.on('hlsError', (e, d) => { if (v === vez && d.fatal) cb.falla(d.details) }); hls.loadSource(url); hls.attachMedia(vid) }
      if (esHls && window.Hls && !enTv) { conHls(); return }
      if (nativo) vid.style.background = 'transparent'
      if (!W.env[url]) { vid.src = url; return }
      const err = por => { if (v !== vez) return; delete W.env[url]; cb.falla('envase ' + por) }; vid.onerror = vigente(() => err('video ' + ((vid.error || {}).code || '')))
      suelta = Envase.abrir(vid, url, pos, { avanza: vigente(() => { if (cb.avanza) cb.avanza(++baja) }), falla: err })
    },
    soltar() { if (suelta) { suelta(); suelta = null } if (hls) { hls.destroy(); hls = null } vid.onerror = vid.onended = null; vid.removeAttribute('src'); vid.load() },
    cerrar() { vez++; W.soltar() }, pausa() { vid.pause() }, seguir() { vid.play().catch(nada) }, pausado: () => vid.paused, ir(ms) { vid.currentTime = ms / 1000 },
    dur: () => isFinite(vid.duration) ? vid.duration * 1000 : 0, pos: () => vid.currentTime * 1000, real: () => vid.currentTime * 1000, estado: () => 'web' + vid.readyState, alto: () => vid.videoHeight, pistas: () => [], ficha: () => (suelta ? 'envase' : 'directo') + ' cuadros ' + vid.webkitDecodedFrameCount, sinVideo: () => false, elegir: nada, volumen(f) { vid.volume = Math.max(0, Math.min(1, f)) }, fondo(o) { if (o) vid.pause(); else vid.play().catch(nada) }
  }
  // Dentro de la TV, <video> es el segundo reproductor: para archivos que AVPlay toca sin mostrar imagen.
  function doble() {
    let act = N; const m = {}
    Object.keys(N).forEach(k => { m[k] = function () { return act[k].apply(act, arguments) } })
    m.abrir = (url, pos, o) => {
      const q = o.web ? W : N; if (q !== act) { act.cerrar(); act = q } const e = document.documentElement.classList; if (e.contains('viendo')) { e.toggle('nativo', q === N); e.toggle('navegador', q === W) }
      act.abrir(url, pos, o)
    }
    m.volumen = volTv; m.web = () => act === W
    return m
  }
  if (!nativo) { const s = document.createElement('script'); s.src = '../vendor/hls.min.js'; document.head.appendChild(s) }
  N.bloqueada = () => false
  const m = nativo ? doble() : W; m.nativo = nativo
  return m
})()
