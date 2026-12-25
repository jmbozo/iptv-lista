// Modo TV: navegacion con control remoto (flechas, OK, Atras, teclas multimedia) por cercania en pantalla.
(function () {
  'use strict'
  var KEY = 'iptv-tv', root = document.documentElement
  var qs = new URLSearchParams(location.search)
  if (qs.has('tv')) { try { localStorage.setItem(KEY, qs.get('tv') === '0' ? '0' : '1') } catch (e) {} }
  var guardado = null
  try { guardado = localStorage.getItem(KEY) } catch (e) {}
  var esTele = /Android.*(TV|AFT|BRAVIA|SHIELD)|SMART-?TV|Tizen|Web0S|WebOS|NetCast|HbbTV|CrKey|AppleTV|Hisense|VIDAA/i.test(navigator.userAgent)
  var activo = guardado === '1' || (guardado === null && esTele)
  function poner(v) { activo = v; root.classList.toggle('tv', v); try { localStorage.setItem(KEY, v ? '1' : '0') } catch (e) {} ; etiqueta() }
  root.classList.toggle('tv', activo)

  // Boton en el menu •••
  var btn
  function etiqueta() { if (btn) btn.textContent = activo ? 'Salir del modo TV' : 'Modo TV' }
  document.addEventListener('DOMContentLoaded', function () {
    var caja = document.getElementById('opciones')
    if (caja) {
      btn = document.createElement('button'); btn.type = 'button'; btn.id = 'modoTv'
      btn.addEventListener('click', function () { poner(!activo); if (activo) enfocarInicio() })
      caja.insertBefore(btn, caja.firstChild.nextSibling); etiqueta()
    }
    var ay = document.createElement('div'); ay.id = 'tvAyuda'
    ay.innerHTML = '<span><b>◀ ▲ ▼ ▶</b> mover</span><span><b>OK</b> elegir</span><span><b>Atrás</b> volver</span>'
    document.body.appendChild(ay)
    if (activo) setTimeout(enfocarInicio, 600)
  })

  function visible(el) {
    if (!el || el.disabled || el.hidden) return false
    var r = el.getBoundingClientRect()
    if (r.width < 4 || r.height < 4) return false
    var s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none'
  }
  function candidatos() {
    var lista = document.querySelectorAll('button, a[href], input, select, video, [tabindex]:not([tabindex="-1"])')
    var out = []
    for (var i = 0; i < lista.length; i++) {
      var el = lista[i]
      if (el.closest('.hidden,[popover]:not(:popover-open)')) continue
      if (visible(el)) out.push(el)
    }
    return out
  }
  function centro(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
  // Elige el elemento mas cercano en la direccion pedida; lo que esta alineado gana.
  function vecino(actual, dir) {
    var a = actual.getBoundingClientRect(), ca = centro(a), mejor = null, mejorPt = Infinity, c = candidatos()
    for (var i = 0; i < c.length; i++) {
      var el = c[i]; if (el === actual || actual.contains(el) || el.contains(actual)) continue
      var r = el.getBoundingClientRect(), cr = centro(r), dx = cr.x - ca.x, dy = cr.y - ca.y, prim, sec
      if (dir === 'ArrowRight') { if (r.left < a.right - 2 && dx <= 0) continue; if (dx <= 0) continue; prim = Math.max(0, r.left - a.right); sec = Math.abs(dy) }
      else if (dir === 'ArrowLeft') { if (dx >= 0) continue; prim = Math.max(0, a.left - r.right); sec = Math.abs(dy) }
      else if (dir === 'ArrowDown') { if (dy <= 0) continue; prim = Math.max(0, r.top - a.bottom); sec = Math.abs(dx) }
      else { if (dy >= 0) continue; prim = Math.max(0, a.top - r.bottom); sec = Math.abs(dx) }
      var pt = prim + sec * 2.2
      if (pt < mejorPt) { mejorPt = pt; mejor = el }
    }
    return mejor
  }
  function ir(el) {
    el.focus({ preventScroll: true })
    try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }) } catch (e) { el.scrollIntoView() }
  }
  function enfocarInicio() {
    var t = document.querySelector('.tab[aria-selected="true"]') || document.querySelector('.card') || document.querySelector('button')
    if (t && visible(t)) t.focus({ preventScroll: true })
  }
  function playerAbierto() { var p = document.getElementById('player'); return p && !p.classList.contains('hidden') }
  function esTexto(el) { return el && (el.tagName === 'INPUT' && /^(text|search|url|email|password|tel|number)$/i.test(el.type || 'text') || el.tagName === 'TEXTAREA') }

  function atras() {
    var pop = document.querySelector('[popover]:popover-open')
    if (pop) { try { pop.hidePopover() } catch (e) {} ; return true }
    if (playerAbierto()) { var c = document.getElementById('cerrar'); if (c) { c.click(); setTimeout(enfocarInicio, 150); return true } }
    var v = document.querySelector('.volver-serie'); if (v) { v.click(); return true }
    if (window.iptvLimpiarCat && window.iptvLimpiarCat()) { setTimeout(enfocarInicio, 150); return true }
    return false
  }

  // La app Android llama a esto con el boton Atras del control: devuelve true si la pagina lo uso.
  window.iptvAtras = function () { return atras() }

  // Controles de Samsung (Tizen) y LG (webOS): llegan con codigo de tecla y sin nombre. Se traducen a los nombres estandar.
  var TV_CODIGOS = { 10009: 'GoBack', 461: 'GoBack', 415: 'MediaPlay', 19: 'MediaPause', 10252: 'MediaPlayPause', 413: 'MediaStop', 417: 'MediaFastForward', 412: 'MediaRewind', 427: 'ChannelUp', 428: 'ChannelDown' }
  function nombreTecla(e) {
    var c = TV_CODIGOS[e.keyCode]
    if (c && !/^(Arrow|Enter)/.test(e.key || '')) return c
    if (esTele && (e.keyCode === 33 || e.keyCode === 34) && /Tizen|Web0S|WebOS/i.test(navigator.userAgent)) return e.keyCode === 33 ? 'ChannelUp' : 'ChannelDown'
    return e.key
  }
  document.addEventListener('keydown', function (e) {
    if (!activo || e.altKey || e.ctrlKey || e.metaKey) return
    var k = nombreTecla(e), el = document.activeElement, video = document.getElementById('video')
    // Atras
    if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || e.keyCode === 4 || (k === 'Backspace' && !esTexto(el))) {
      if (atras()) e.preventDefault(); return
    }
    // Teclas multimedia y de canal
    if (playerAbierto()) {
      if (k === 'MediaPlayPause' || k === 'MediaPlay' || k === 'MediaPause') { e.preventDefault(); if (video.paused) video.play(); else video.pause(); return }
      if ((k === 'MediaFastForward' || k === 'MediaRewind') && isFinite(video.duration) && video.duration > 0) { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime + (k === 'MediaFastForward' ? 30 : -30)); return }
      if (k === 'MediaStop') { if (atras()) e.preventDefault(); return }
      if (k === 'MediaTrackNext' || k === 'ChannelUp') { var n = document.getElementById('next'); if (n) { e.preventDefault(); n.click() } return }
      if (k === 'MediaTrackPrevious' || k === 'ChannelDown') { var p = document.getElementById('prev'); if (p) { e.preventDefault(); p.click() } return }
      if (el === video || el === document.body) {
        if ((k === 'ArrowLeft' || k === 'ArrowRight') && isFinite(video.duration) && video.duration > 0) { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime + (k === 'ArrowRight' ? 10 : -10)); return }
        if (k === 'Enter' || k === ' ') { e.preventDefault(); if (video.paused) video.play(); else video.pause(); return }
      }
    }
    if (k !== 'ArrowUp' && k !== 'ArrowDown' && k !== 'ArrowLeft' && k !== 'ArrowRight') return
    // En un campo de texto, izquierda/derecha mueven el cursor
    if (esTexto(el) && (k === 'ArrowLeft' || k === 'ArrowRight')) return
    // En una lista desplegable, arriba/abajo cambian la opcion
    if (el && el.tagName === 'SELECT' && (k === 'ArrowUp' || k === 'ArrowDown')) return
    e.preventDefault()
    if (!el || el === document.body || !visible(el)) { enfocarInicio(); return }
    var sig = vecino(el, k)
    if (sig) ir(sig)
  }, true)

  // Si el elemento enfocado desaparece (cambio de pestana, abrir una serie), se enfoca lo primero util.
  var ultimaSerie = ''
  document.addEventListener('click', function (e) { var c = e.target.closest && e.target.closest('[data-serie]'); if (c) ultimaSerie = c.dataset.serie }, true)
  function recuperar() {
    if (!activo) return
    var el = document.activeElement
    if (el && el !== document.body && document.contains(el) && visible(el)) return
    var t = document.querySelector('.volver-serie') && document.querySelector('.ep.on, .ep') || (ultimaSerie && document.querySelector('[data-serie="' + ultimaSerie + '"]')) || document.querySelector('.card') || document.querySelector('.tab[aria-selected="true"]')
    if (playerAbierto()) t = document.getElementById('video')
    if (t) t.focus({ preventScroll: true })
  }
  document.addEventListener('DOMContentLoaded', function () {
    var g = document.getElementById('grid'), p = document.getElementById('player')
    if (g) new MutationObserver(function () { setTimeout(recuperar, 60) }).observe(g, { childList: true })
    if (p) new MutationObserver(function () { setTimeout(function () { if (activo && playerAbierto()) document.getElementById('video').focus({ preventScroll: true }); else recuperar() }, 80) }).observe(p, { attributes: true, attributeFilter: ['class'] })
  })
})()
