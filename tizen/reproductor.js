'use strict'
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
  const W = {
    bloqueada: u => location.protocol === 'https:' && /^http:/i.test(u),
    abrir(url, pos, o) {
      const v = ++vez, vigente = f => () => { if (v === vez) f() }; cb = o; W.soltar()
      const esHls = /\.m3u8|\/play\//i.test(url)
      if (W.bloqueada(url)) { setTimeout(vigente(() => cb.falla('http')), 0); return }
      vid.onwaiting = vigente(() => cb.carga(true)); vid.onplaying = vigente(() => { cb.carga(false) }); let ini = -1; vid.ontimeupdate = vigente(() => { if (ini < 0) ini = vid.currentTime; if (nativo && vid.currentTime - ini > 3 && (!vid.videoWidth || vid.webkitDecodedFrameCount === 0)) { ini = Infinity; cb.falla('sin imagen'); return } cb.tiempo(vid.currentTime * 1000) }); vid.onended = vigente(() => cb.fin()); vid.onerror = vigente(() => { if (esHls && enTv && !hls && window.Hls) conHls(); else cb.falla('video') })
      let baja = 0; vid.onprogress = vigente(() => { if (cb.avanza) cb.avanza(++baja) }) // mientras baje algo, se le da tiempo
      vid.onloadedmetadata = vigente(() => { if (pos > 10000 && pos < W.dur() - 30000) vid.currentTime = pos / 1000; vid.play().catch(nada); cb.listo() })
      const conHls = () => { hls = new window.Hls(); hls.on('hlsError', (e, d) => { if (v === vez && d.fatal) cb.falla(d.details) }); hls.loadSource(url); hls.attachMedia(vid) }
      if (esHls && window.Hls && !enTv) conHls(); else vid.src = url
    },
    soltar() { if (hls) { hls.destroy(); hls = null } vid.onerror = vid.onended = null; vid.removeAttribute('src'); vid.load() },
    cerrar() { vez++; W.soltar() }, pausa() { vid.pause() }, seguir() { vid.play().catch(nada) }, pausado: () => vid.paused, ir(ms) { vid.currentTime = ms / 1000 },
    dur: () => isFinite(vid.duration) ? vid.duration * 1000 : 0, pos: () => vid.currentTime * 1000, real: () => vid.currentTime * 1000, estado: () => 'web' + vid.readyState, alto: () => vid.videoHeight, pistas: () => [], ficha: () => '', sinVideo: () => false, elegir: nada, volumen(f) { vid.volume = Math.max(0, Math.min(1, f)) }, fondo(o) { if (o) vid.pause(); else vid.play().catch(nada) }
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
