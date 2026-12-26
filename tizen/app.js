'use strict'
// Vistas y control remoto. Cada vista es una pila de filas; el foco se mueve por datos, no buscando cercania en la pantalla,
// y solo existen en la pagina las filas cercanas (una TV de 2018 no aguanta miles de carteles a la vez).
;(function () {
  const $ = id => document.getElementById(id), IZQ = 37, ARR = 38, DER = 39, ABA = 40, OK = 13
  const ATRAS = { 10009: 1, 8: 1, 27: 1, 461: 1 }
  const TRAZOS = {
    buscar: 'M15.5,14h-0.8l-0.3-0.3C15.4,12.6 16,11.1 16,9.5 16,5.9 13.1,3 9.5,3S3,5.9 3,9.5 5.9,16 9.5,16c1.6,0 3.1-0.6 4.2-1.6l0.3,0.3v0.8l5,5 1.5-1.5zM9.5,14C7,14 5,12 5,9.5S7,5 9.5,5 14,7 14,9.5 12,14 9.5,14z',
    inicio: 'M10,20v-6h4v6h5v-8h3L12,3 2,12h3v8z', vivo: 'M21,6h-7.6l3.3-3.3L16,2l-4,4L8,2l-0.7,0.7L10.6,6H3C1.9,6 1,6.9 1,8v12c0,1.1 0.9,2 2,2h18c1.1,0 2-0.9 2-2V8C23,6.9 22.1,6 21,6zM21,20H3V8h18V20z',
    pelis: 'M18,4l2,4h-3l-2-4h-2l2,4h-3l-2-4H8l2,4H7L5,4H4C2.9,4 2,4.9 2,6v12c0,1.1 0.9,2 2,2h16c1.1,0 2-0.9 2-2V4z', series: 'M4,6H2v14c0,1.1 0.9,2 2,2h14v-2H4zM20,2H8C6.9,2 6,2.9 6,4v12c0,1.1 0.9,2 2,2h12c1.1,0 2-0.9 2-2V4C22,2.9 21.1,2 20,2zM12,14.5v-9l6,4.5z',
    podcasts: 'M14,12c0,0.7-0.4,1.4-1,1.7V22h-2v-8.3c-0.6-0.3-1-1-1-1.7 0-1.1 0.9-2 2-2S14,10.9 14,12zM12,6c-3.3,0-6,2.7-6,6 0,1.7 0.8,3.3 1.9,4.4l1.4-1.4C8.5,14.3 8,13.2 8,12c0-2.2 1.8-4 4-4s4,1.8 4,4c0,1.2-0.5,2.3-1.4,3l1.4,1.4C17.3,15.3 18,13.7 18,12 18,8.7 15.3,6 12,6zM12,2C6.5,2 2,6.5 2,12c0,2.9 1.2,5.4 3.1,7.2l1.4-1.4C5,16.4 4,14.3 4,12c0-4.4 3.6-8 8-8s8,3.6 8,8c0,2.3-1,4.4-2.5,5.8l1.4,1.4C20.8,17.4 22,14.9 22,12 22,6.5 17.5,2 12,2z', ade: 'M12,5V1l5,5-5,5V7c-3.3,0-6,2.7-6,6s2.7,6 6,6 6-2.7 6-6h2c0,4.4-3.6,8-8,8s-8-3.6-8-8S7.6,5 12,5z',
    fuente: 'M7,7h10v3l4-4-4-4v3H5v6h2zM17,17H7v-3l-4,4 4,4v-3h12v-6h-2z', lista: 'M17,3H7C5.9,3 5,3.9 5,5v16l7-3 7,3V5C19,3.9 18.1,3 17,3z', play: 'M8,5v14l11-7z', pausa: 'M6,19h4V5H6zM14,5v14h4V5z', mas: 'M19,13h-6v6h-2v-6H5v-2h6V5h2v6h6z', listo: 'M9,16.2L4.8,12l-1.4,1.4L9,19 21,7l-1.4-1.4z',
    otra: 'M12,5V1L7,6l5,5V7c3.3,0 6,2.7 6,6s-2.7,6-6,6-6-2.7-6-6H4c0,4.4 3.6,8 8,8s8-3.6 8-8S16.4,5 12,5z', opc: 'M3,17v2h6v-2zM3,5v2h10V5zM13,21v-2h8v-2h-8v-2h-2v6zM7,9v2H3v2h4v2h2V9zM21,13v-2H11v2zM15,9h2V7h4V5h-4V3h-2z', sig: 'M6,18l8.5-6L6,6zM16,6v12h2V6z', luna: 'M12,3a9,9 0 1 0 9,9c0-0.46-0.04-0.92-0.1-1.36a5.4,5.4 0 1 1-7.54-7.54C12.92,3.04 12.46,3 12,3z'
  }
  const ico = (n, z) => '<svg class="svg" width="' + (z || 44) + '" height="' + (z || 44) + '" viewBox="0 0 24 24"><path d="' + TRAZOS[n] + '"/></svg>'
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const html = h => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild }

  // ---- foco ----
  let conFoco = null
  function foco(el) { if (conFoco === el) return; if (conFoco) conFoco.classList.remove('foco'); conFoco = el; if (el) el.classList.add('foco') }

  /** Pila vertical de filas. fila: { alto, n, j, crear() -> elemento con .pista e .it, ok(j), largo(j), grupo, arriba } */
  function Pila(caja, alto, izq) {
    const rollo = document.createElement('div'); rollo.className = 'rollo'; caja.appendChild(rollo)
    let filas = [], off = [], i = 0, vivas = {}, y = 0, activa = false
    const P = {
      poner(fs, en) { filas = fs; off = []; let s = 0; for (const f of fs) { off.push(s); s += f.alto; f.j = f.j || 0 } off.push(s); rollo.innerHTML = ''; vivas = {}; i = Math.max(0, Math.min(en || 0, fs.length - 1)); while (i < fs.length - 1 && !fs[i].n) i++; P.colocar(); if (activa) P.enfocar() },
      colocar() {
        const f = filas[i]; if (!f) return
        y = i === 0 || off[i] + f.alto <= alto - 40 && off[i] < alto * 0.5 && !f.arriba ? 0 : Math.max(0, Math.min(off[i] - (f.margen === undefined ? 96 : f.margen), off[filas.length] - alto + 60))
        const t = 'translate3d(0,' + -y + 'px,0)'; if (rollo.style.transform !== t) rollo.style.transform = t
        for (let k = 0; k < filas.length; k++) {
          const cerca = off[k] + filas[k].alto > y - 500 && off[k] < y + alto + 700
          if (cerca && !vivas[k]) { const e = filas[k].crear(); e.classList.add('fila'); e.style.top = off[k] + 'px'; rollo.appendChild(e); vivas[k] = e; P.deslizar(k) } else if (!cerca && vivas[k] && k !== i) { rollo.removeChild(vivas[k]); delete vivas[k] }
        }
      },
      its: k => vivas[k] ? vivas[k].querySelectorAll('.it') : [],
      /** Corre la fila para que lo enfocado quede a la vista y carga solo las imagenes cercanas. */
      deslizar(k) {
        const e = vivas[k], f = filas[k], its = P.its(k), p = e.querySelector('.pista'), it = its[f.j]
        if (p && it && !f.fija) { const vis = (f.ancho || 1920) - izq - 64, x = Math.max(0, Math.min(it.offsetLeft - p.offsetLeft - (f.j ? 120 : 0), p.scrollWidth - vis)); p.style.transform = 'translate3d(' + -x + 'px,0,0)' }
        for (let j = 0; j < its.length && j < f.j + 10; j++) cargar(its[j])
      },
      enfocar() { activa = true; const it = P.its(i)[filas[i] ? filas[i].j : 0]; if (it) { foco(it); if (filas[i].alEnfocar) filas[i].alEnfocar(filas[i].j) } },
      soltar() { activa = false },
      mover(t) {
        const f = filas[i]; if (!f) return false
        if (t === IZQ || t === DER) { const j = f.j + (t === DER ? 1 : -1); if (j < 0 || j >= f.n) return f.borde ? f.borde(t) : false; f.j = j; P.deslizar(i); P.enfocar(); return true }
        let k = i + (t === ABA ? 1 : -1); while (filas[k] && !filas[k].n) k += t === ABA ? 1 : -1
        if (!filas[k]) { if (t === ARR && y > 0) { y = 0; rollo.style.transform = 'translate3d(0,0,0)' } return false }
        if (f.grupo && f.grupo === filas[k].grupo) filas[k].j = Math.min(f.j, filas[k].n - 1)
        i = k; P.colocar(); P.deslizar(i); P.enfocar(); return true
      },
      /** Puntero: pone el foco en ese elemento sin mover la pantalla. */
      apuntar(el) { for (const k in vivas) if (vivas[k].contains(el)) { const j = Array.prototype.indexOf.call(P.its(k), el); if (j < 0) return false; i = +k; filas[i].j = j; P.enfocar(); return true } return false },
      ok() { const f = filas[i]; if (f && f.n) f.ok(f.j) }, largo() { const f = filas[i]; if (f && f.largo) f.largo(f.j) },
      donde: () => i, filas: () => filas, viva: k => vivas[k], repintar(k) { if (!vivas[k]) return; const e = filas[k].crear(); e.classList.add('fila'); e.style.top = off[k] + 'px'; rollo.replaceChild(e, vivas[k]); vivas[k] = e; P.deslizar(k); if (activa && k === i) P.enfocar() }
    }
    return P
  }

  // ---- piezas ----
  function cargar(el) { const m = el.querySelector('img[data-u]'); if (!m) return; const u = m.getAttribute('data-u'); m.removeAttribute('data-u'); m.onload = () => m.classList.add('ya'); m.onerror = () => { const g = m.getAttribute('data-g'); if (g) { m.removeAttribute('data-g'); m.src = g } else if (m.parentNode) m.parentNode.removeChild(m) }; m.src = u }
  function dibujo(t, corto) { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; const x = corto ? t.split(/[^A-Za-zÀ-ÿ0-9]+/).filter(Boolean).slice(0, 3).map(p => p[0].toUpperCase()).join('') : t; return '<div class="dib' + (corto ? '' : ' d' + h % 4) + '"><span>' + esc(x) + '</span></div>' }
  const barra = p => '<div class="av"><i style="width:' + Math.round(p * 100) + '%"></i></div>'
  function img(c, logo) { if (!D.conImg(c.l)) return ''; const u = D.chica(c.l); return '<img data-u="' + esc(u) + '"' + (u !== c.l ? ' data-g="' + esc(c.l) + '"' : '') + (logo ? ' class="logo"' : '') + '>' }
  /** modo: '' solo cartel; 'nombre' titulo y año; 'avance' lo que falta. Los canales siempre llevan nombre y programa. */
  function tarjeta(c, poster, modo) {
    if (D.pod(c) || D.cap(c)) { const p = D.cap(c) ? c.pod : c, a = D.cap(c) ? D.avance(c) : 0; return '<div class="it tj cuadro"><div class="cj">' + dibujo(p.t) + img(p) + (a > 0 ? barra(a) : '') + '</div>' + (modo === 'solo' ? '' : modo === 'avance' ? '<div class="nom">' + esc(p.t) + '</div><div class="sub">' + (a > 0 ? D.quedan(c, a) : 'Sin empezar') + '</div>' : '<div class="nom">' + esc(p.t) + '</div><div class="sub">' + esc(p.p) + '</div>') + '</div>' }
    const v = D.vod(c), n = D.nombre(c)
    if (!poster) { const g = D.ahora(c); return '<div class="it tj canal"><div class="cj">' + dibujo(n, true) + img(c) + (g ? barra(g.av) : '') + '</div><div class="nom">' + esc(n) + '</div><div class="sub">' + esc(g ? g.t : c.p || '') + '</div></div>' }
    const a = v ? D.avance(c.sn && modo !== 'avance' ? D.sigue(D.episodios(c.sn)) : c) : 0
    return '<div class="it tj poster ' + (modo || '') + '"><div class="cj">' + dibujo(n) + img(c, !v) + (v && c.ca ? '<div class="nota">★ ' + D.nota(c) + '</div>' : '') + (a > 0 && a < 0.95 ? barra(a) : '') + '</div>' +
      (modo === 'nombre' ? '<div class="nom">' + esc(n) + '</div><div class="sub">' + (D.anio(c) || (v ? (c.sn ? 'Serie' : 'Película') : esc(c.p))) + '</div>' : modo === 'avance' ? '<div class="sub">' + esc(D.falta(c)) + '</div>' : modo === 'novedad' ? '<div class="sub">' + esc(c.nov) + '</div>' : '') + '</div>'
  }
  const datos = (c, l) => '<div class="dat">' + (c.ca ? '<em>★ ' + D.nota(c) + '</em>' : '') + esc(l.concat(c.su ? 'subtitulada' : '').filter(Boolean).join(', ')) + '</div>'
  /** Solo el principal (o lo que sin texto no se entiende) lleva su nombre a la vista; el resto es un icono y muestra su nombre debajo al enfocarlo. */
  const boton = (t, i, pri, con) => '<div class="it bt' + (pri ? ' pri' : con ? '' : ' solo') + '">' + ico(i, pri || con ? 34 : 38) + (pri || con ? t : '<span>' + t + '</span>') + '</div>'
  const portada = c => { const f = D.fondo(c), l = D.conImg(c.l) ? c.l : ''; return (f ? '' : '<div class="port propio"></div>') + '<div class="port' + (f ? '' : ' cartel') + '" style="background-image:url(\'' + esc((f || l).replace(/'/g, '%27')) + '\')"></div>' }
  const ANCHO_PUESTO = [0, 90, 122, 122, 128, 122, 126, 118, 126, 126, 222]

  function filaTitulos(f) {
    const total = !f.fuente ? 0 : f.puesto || f.modo === 'novedad' ? f.fuente.length : D.colapsar(f.fuente, 3000).length, mas = total > f.items.length, n = f.items.length + (mas ? 1 : 0)
    return {
      alto: f.cuadro ? (f.puesto ? 350 : 420) : f.poster ? (f.modo === 'avance' || f.modo === 'novedad' ? 484 : 440) : 372, n: n, j: 0, margen: 72, t: f.t,
      crear() {
        return html('<div><h2>' + esc(f.t) + '</h2><div class="pista">' + f.items.map((c, k) => f.puesto ? '<div class="puesto" style="display:inline-block;margin-right:20px;padding-left:' + ANCHO_PUESTO[k + 1] + 'px"><b>' + (k + 1) + '</b>' + tarjeta(c, true, f.cuadro ? 'solo' : '') + '</div>' : tarjeta(c, f.poster, f.modo)).join('') +
          (mas ? '<div class="it tj todo ' + (f.cuadro ? 'cuadro' : f.poster ? 'poster' : 'canal') + '"><div class="cj"><span>Ver todo<br>' + total + '</span></div></div>' : '') + '</div></div>')
      },
      ok(j) { if (j >= f.items.length) categoria(f); else abrir(f.items[j], f.fuente || f.items, f.modo === 'avance') }, largo(j) { if (f.items[j]) guardarEnLista(f.items[j]) }
    }
  }
  function filasGrilla(l, cols, abre) {
    const ps = l.filter(D.pod); if (ps.length && ps.length < l.length) return filasGrilla(l.filter(c => !D.pod(c)), cols, abre).concat(filasGrilla(ps, cols, abre))
    const cuadro = ps.length > 0, poster = cuadro || l.some(D.vod), r = []; cols = cols || (poster ? 7 : 5)
    for (let k = 0; k < l.length; k += cols) { const g = l.slice(k, k + cols); r.push({ alto: cuadro ? 350 : poster ? 460 : 300, n: g.length, grupo: 'g', margen: poster ? 160 : 160, fija: true, crear: () => html('<div><div class="pista">' + g.map(c => tarjeta(c, poster, 'nombre')).join('') + '</div></div>'), ok: j => (abre || abrir)(g[j], l), largo: j => guardarEnLista(g[j]) }) }
    return r
  }
  const texto = (t, clase, alto) => ({ alto: alto, n: 0, crear: () => html('<div><div class="' + clase + '">' + esc(t) + '</div></div>') })

  // ---- avisos y hoja de opciones ----
  let tAviso; function aviso(t) { $('aviso').textContent = t; $('aviso').classList.remove('oculta'); clearTimeout(tAviso); tAviso = setTimeout(() => $('aviso').classList.add('oculta'), 2600) }
  function guardarEnLista(c) { const f = D.alternarFav(c); aviso(f ? 'Agregado a Mi lista' : 'Quitado de Mi lista'); return f }
  function hoja(titulo, ops, sel, al) {
    const el = $('hoja'), antes = conFoco; let j = Math.max(0, sel)
    el.innerHTML = '<div><h2>' + esc(titulo) + '</h2><div class="ops">' + ops.map((o, k) => '<div class="op' + (k === sel ? ' sel' : '') + '">' + (k === sel ? ico('listo') : '') + esc(o) + '</div>').join('') + '</div></div>'
    el.classList.remove('oculta'); const os = el.querySelectorAll('.op'), caja = el.querySelector('.ops')
    const ver = () => { foco(os[j]); caja.scrollTop = Math.max(0, os[j].offsetTop - 352) }; ver()
    const cerrar = () => { el.classList.add('oculta'); vistas.pop(); foco(antes) }
    const cual = e => { const o = e.target.closest('.op'); return o ? Array.prototype.indexOf.call(os, o) : -1 }
    vistas.push({ apuntar(e) { const k = cual(e); if (k >= 0) { j = k; foco(os[j]) } }, tocar(e) { const k = cual(e); if (k >= 0) { cerrar(); al(k) } else if (e.target === el) cerrar() }, tecla(t) { if (t === ARR || t === ABA) { j = Math.max(0, Math.min(ops.length - 1, j + (t === ABA ? 1 : -1))); ver() } else if (t === OK) { cerrar(); al(j) } }, atras: cerrar })
  }

  // ---- menu lateral ----
  const MENU = [['buscar', 'Buscar'], ['inicio', 'Inicio'], ['vivo', 'En vivo'], ['pelis', 'Películas'], ['series', 'Series'], ['podcasts', 'Podcasts'], ['lista', 'Mi lista']]
  let seccion = 'inicio', enRiel = false, r = 1
  function pintarRiel() { $('riel').innerHTML = MENU.map(m => '<div class="' + (m[0] === seccion ? 'sel' : '') + '">' + ico(m[0], 48) + '<span>' + m[1] + '</span></div>').join('') }
  function alRiel(si) { enRiel = si; $('riel').classList.toggle('abierto', si); if (si) { if (pila) pila.soltar(); r = MENU.findIndex(m => m[0] === seccion); foco($('riel').children[r]) } else if (seccion === 'buscar') Busca.enfocar(); else if (pila) pila.enfocar() }

  // ---- vista principal ----
  let pila = null, hero = [], hi = 0, tecla = Date.now(), firma = '', enCat = null
  const lugares = {}
  // Se recuerda por nombre de fila: al terminar un video puede aparecer Continuar viendo y correr todo un puesto.
  const lugar = () => { const f = pila.filas()[pila.donde()]; return f ? { t: f.t, j: f.j, i: pila.donde() } : null }
  function volverA(v, l) { if (!l) return 0; if (l.t === undefined) return Math.min(l.i, v.length - 1); for (let k = 0; k < v.length; k++) if (v[k].t === l.t) { v[k].j = Math.min(l.j, Math.max(0, v[k].n - 1)); return k } return 0 }
  function filaHero() {
    const F = {
      alto: 604, n: 2, j: 0, crear() {
        const c = hero[hi]
        return html('<div style="height:604px">' + portada(c) + '<div class="tx" style="padding-top:150px"><h1>' + esc(D.nombre(c)) + '</h1>' + datos(c, [D.anio(c), D.genero(c)]) + '<div class="bts">' + boton('Ver', 'play', true) + boton('Mi lista', D.esFav(c) ? 'listo' : 'mas') + '</div><div class="pts">' + (hero.length > 1 ? hero.map((x, k) => '<i class="' + (k === hi ? 'on' : '') + '"></i>').join('') : '') + '</div></div></div>')
      },
      ok(j) { const c = hero[hi]; if (j === 0) reproducir(c.sn ? D.sigue(D.episodios(c.sn)) : c); else { guardarEnLista(c); pila.repintar(0) } },
      borde(t) { if (hero.length < 2 || t === IZQ && hi === 0) return false; hi = (hi + (t === DER ? 1 : hero.length - 1)) % hero.length; F.j = t === DER ? 0 : 1; pila.repintar(0); return true }
    }
    return F
  }
  // La portada cambia sola solo si nadie toca el control: asi OK nunca abre otro titulo.
  setInterval(() => { if (hero.length > 1 && pila && pila.viva(0) && !enCat && vistas.length === 1 && !document.hidden && Date.now() - tecla > 8000) { hi = (hi + 1) % hero.length; pila.filas()[0].j = 0; pila.repintar(0) } }, 8000)

  function mostrar(s, guardarLugar) {
    if (guardarLugar !== false && pila && !enCat) lugares[seccion] = lugar()
    seccion = s; enCat = null; firma = D.firma(); pintarRiel(); if (enRiel) foco($('riel').children[r])
    const caja = $('contenido'); caja.innerHTML = ''; pila = null; caja.className = s !== 'buscar' && (!D.hay() || s === 'lista' && !D.miLista().length) ? 'carga' : ''
    if (s === 'buscar') { Busca.abrir(caja); return }
    pila = Pila(caja, 1080, 176); hero = []; hi = 0
    if (!D.hay()) { pila.poner([texto(sinRed ? 'No hay catálogo todavía. Revisa que la TV tenga internet; lo intento de nuevo cada minuto.' : 'Descargando el catálogo…', 'msj', 400)].map(f => { f.crear = (c => () => { const e = c(); e.style.paddingTop = '460px'; return e })(f.crear); return f })); return }
    if (s === 'lista') { const l = D.miLista(); pila.poner([{ alto: 128, n: 0, crear: () => html('<div style="padding-top:56px"><h2>Mi lista</h2></div>') }].concat(l.length ? filasGrilla(l) : [texto('Aquí va lo que guardes. Abre un título y elige Mi lista, o mantén pulsado OK sobre su cartel.', 'msj', 300)])) }
    else {
      const fs = D.filas(s); if (s !== 'vivo' && s !== 'podcasts') hero = D.destacados(fs)
      const v = [hero.length ? filaHero() : { alto: 64, n: 0, crear: () => html('<div></div>') }].concat(fs.map(filaTitulos)); if (!fs.length) v.push(texto('Descargando los podcasts…', 'msj', 200)); pila.poner(v, guardarLugar === false ? volverA(v, lugares[s]) : 0)
    }
    if (!enRiel) pila.enfocar()
  }
  function categoria(f) {
    lugares[seccion] = lugar(); enCat = f; const l = f.puesto || f.modo === 'novedad' ? f.fuente : D.colapsar(f.fuente, 3000)
    $('contenido').innerHTML = ''; pila = Pila($('contenido'), 1080, 176)
    pila.poner([{ alto: 128, n: 0, crear: () => html('<div style="padding-top:56px"><h2>' + esc(f.t) + '</h2></div>') }].concat(filasGrilla(l))); pila.enfocar()
  }
  function irA(s) { mostrar(s); alRiel(false); if (!conFoco || !document.body.contains(conFoco) || (pila && !pila.filas().some(f => f.n))) alRiel(true) }
  /** El mismo menu lateral, abierto encima de una ficha. Elegir una seccion cierra la ficha; Volver o derecha regresa a ella. */
  function menuEnFicha(ficha, pf) {
    const k = $('riel').children, fuera = () => { vistas.pop(); $('riel').classList.remove('abierto') }, cual = e => { const m = e.target.closest('#riel > div'); return m ? Array.prototype.indexOf.call(k, m) : -1 }
    const M = {
      tecla(t) { if (t === DER) M.atras(); else if (t === ARR || t === ABA) { r = Math.max(0, Math.min(MENU.length - 1, r + (t === ABA ? 1 : -1))); foco(k[r]) } else if (t === OK) { const s = MENU[r][0]; fuera(); ficha.atras(); irA(s) } },
      apuntar(e) { const j = cual(e); if (j < 0) return false; r = j; foco(k[r]); return true }, tocar(e) { if (M.apuntar(e)) M.tecla(OK); else M.atras() },
      atras() { fuera(); pf().enfocar() }, volver() { foco(k[r]) }
    }
    r = MENU.findIndex(m => m[0] === seccion); $('riel').classList.add('abierto'); vistas.push(M); foco(k[r]); return M
  }
  const Principal = {
    tecla(t) {
      if (enRiel) { if (t === DER) alRiel(false); else if (t === ARR || t === ABA) { r = Math.max(0, Math.min(MENU.length - 1, r + (t === ABA ? 1 : -1))); foco($('riel').children[r]) } else if (t === OK) irA(MENU[r][0]); return }
      if (seccion === 'buscar') { if (!Busca.tecla(t) && t === IZQ) alRiel(true); return }
      if (t === OK) pila.ok(); else if (!pila.mover(t) && t === IZQ) alRiel(true)
    },
    apuntar(e) {
      const m = e.target.closest('#riel > div'), el = e.target.closest('.it,.tc')
      if (m) { if (!enRiel) alRiel(true); r = Array.prototype.indexOf.call($('riel').children, m); foco(m); return true }
      if (!el) return false
      if (enRiel) alRiel(false)
      return seccion === 'buscar' ? Busca.apuntar(el) : !!pila && pila.apuntar(el)
    },
    tocar(e) { if (Principal.apuntar(e)) Principal.tecla(OK); else if (enRiel) alRiel(false) },
    largo() { if (!enRiel && pila) { pila.largo(); if (seccion === 'lista') { mostrar('lista', false); if (!D.miLista().length) alRiel(true) } } },
    atras() { if (enCat) { mostrar(seccion, false); return } if (enRiel) { if (seccion === 'inicio') salir(); else { mostrar('inicio'); alRiel(false) } return } if (seccion !== 'inicio') { alRiel(true); return } if (pila && pila.donde() > 0) { lugares.inicio = null; mostrar('inicio', false); return } alRiel(true) },
    volver() { if (firma !== D.firma() && seccion !== 'buscar' && !enCat) mostrar(seccion, (lugares[seccion] = lugar(), false)); else if (seccion === 'buscar') Busca.enfocar(); else pila.enfocar() }
  }
  function salir() { hoja('¿Salir de Órbita?', ['Seguir viendo', 'Salir'], -1, j => { if (j === 1) try { window.tizen.application.getCurrentApplication().exit() } catch (e) { aviso('En la TV, aquí se cierra la app') } }) }

  // ---- busqueda: teclado propio a la izquierda, resultados a la derecha ----
  const Busca = (function () {
    const TEC = ['abcdef', 'ghijkl', 'mnñopq', 'rstuvw', 'xyz012', '345678'].map(x => x.split('')).concat([['9', '0', ':', '-', '.', "'"]].map(() => ['9', '-', '.', ':', '&', "'"]), [['Espacio', 'Borrar']])
    let q = '', y = 0, x = 0, en = 't', halla = null, t0
    const caja = () => { const e = $('caja'); e.className = q ? '' : 'vacia'; e.innerHTML = (q ? esc(q) : 'Canal, serie, podcast…') + (q ? '<i></i>' : '') }
    const tecEl = () => $('teclas').querySelectorAll('.rt')[y].children[x]
    function resultados() {
      const l = q.trim().length >= 2 ? D.buscar(q) : D.mejores('pelis').slice(0, 30), h = q.trim().length < 2 ? 'Mejor calificadas' : l.length ? 'Resultados' : ''
      $('halla').innerHTML = ''; halla = Pila($('halla'), 1080, 176)
      halla.poner([{ alto: 128, n: 0, crear: () => html('<div style="padding-top:56px"><h2>' + h + '</h2></div>') }].concat(l.length ? filasGrilla(l, l.some(c => D.vod(c) || D.pod(c)) ? 4 : 3) : [texto('No encontramos «' + q.trim() + '». Prueba con otra palabra del título.', 'msj', 300)]))
    }
    const pon = k => { if (k === 'Borrar') q = q.slice(0, -1); else if (q.length < 30) q += k === 'Espacio' ? ' ' : k; caja(); clearTimeout(t0); t0 = setTimeout(resultados, 350) }
    return {
      abrir(c) { en = 't'; c.innerHTML = '<div id="halla"></div><div id="teclas"><div id="caja"></div>' + TEC.map(f => '<div class="rt">' + f.map(k => '<div class="tc' + (k.length > 1 ? ' dos' : '') + '">' + esc(k) + '</div>').join('') + '</div>').join('') + '</div>'; caja(); resultados(); if (!enRiel) this.enfocar() },
      enfocar() { if (en === 'r' && halla && halla.filas().some(f => f.n)) halla.enfocar(); else { en = 't'; if (halla) halla.soltar(); foco(tecEl()) } },
      escribir: pon,
      apuntar(el) {
        if (el.className.indexOf('tc') !== 0) { if (!halla || !halla.apuntar(el)) return false; en = 'r'; return true }
        const rt = el.parentNode; y = Array.prototype.indexOf.call($('teclas').querySelectorAll('.rt'), rt); x = Array.prototype.indexOf.call(rt.children, el); en = 't'; if (halla) halla.soltar(); foco(el); return true
      },
      tecla(t) {
        if (en === 'r') { if (t === OK) halla.ok(); else if (!halla.mover(t) && t === IZQ) { en = 't'; this.enfocar() } return true }
        if (t === OK) { pon(TEC[y][x]); return true }
        if (t === IZQ) { if (!x) return false; x-- } else if (t === DER) { if (x === TEC[y].length - 1) { if (halla.filas().some(f => f.n)) { en = 'r'; this.enfocar() } return true } x++ }
        else { const n = Math.max(0, Math.min(TEC.length - 1, y + (t === ABA ? 1 : -1))); if (n !== y) { if (TEC[n].length === 2 && TEC[y].length > 2) x = x < 3 ? 0 : 1; else if (TEC[y].length === 2 && TEC[n].length > 2) x = x * 3; y = n } }
        foco(tecEl()); return true
      }
    }
  })()

  // ---- ficha ----
  function abrir(c, lista, directo) {
    if (D.pod(c)) { FichaPod.abrir(c); return }
    if (D.cap(c)) { reproducir(c); D.capsDe(c.pod).then(l => { if (l.some(e => e.u === c.u)) { c.lista = l.map(e => e.u === c.u ? c : e); l.forEach(e => { e.lista = c.lista }); Rep.refrescar(c) } }).catch(() => {}); return } if (!D.vod(c) || directo) { reproducir(c, lista); return } Ficha.abrir(c) }
  const Ficha = (function () {
    let c = null, p = null, temp = 1, sin = ''
    const obj = () => c.sn ? D.sigue(D.episodios(c.sn)) : c
    function cabeza() {
      const o = obj(), a = D.avance(o), sigue = a > 0 && a < 0.95, eps = c.sn ? D.episodios(c.sn).length : 0, txt = (c.sn ? (sigue ? 'Continuar T' : 'Ver T') + (o.st || 1) + ' E' + (o.se || 0) : sigue ? 'Continuar' : 'Ver')
      const bs = [[txt, 'play', true, () => reproducir(o)]]; if (sigue) bs.push(['Desde el inicio', 'otra', false, () => reproducir(o, null, true)]); bs.push(['Mi lista', D.esFav(c) ? 'listo' : 'mas', false, () => { guardarEnLista(c); p.repintar(0) }])
      return { alto: 700, n: bs.length, j: 0, crear: () => html('<div style="height:700px">' + portada(c) + '<div class="tx" style="padding-top:' + (sin ? 96 : 200) + 'px"><h1>' + esc(D.nombre(c)) + '</h1>' + datos(c, [D.anio(c), D.genero(c), eps ? eps + (eps === 1 ? ' capítulo' : ' capítulos') : sigue ? D.quedan(o, a).toLowerCase() : '']) + (sin ? '<div class="sin">' + esc(sin) + '</div>' : '') + '<div class="bts">' + bs.map(b => boton(b[0], b[1], b[2])).join('') + '</div></div></div>'), ok: j => bs[j][3]() }
    }
    function armar(en, js) {
      const fs = [cabeza()]
      if (c.sn) {
        const eps = D.episodios(c.sn), ts = []; for (const e of eps) if (ts.indexOf(e.st || 1) < 0) ts.push(e.st || 1)
        if (ts.length > 1) fs.push({ alto: 104, n: ts.length, j: Math.max(0, ts.indexOf(temp)), t: 'temp', crear: () => html('<div><div class="pista">' + ts.map(t => '<div class="it ch' + (t === temp ? ' sel' : '') + '">Temporada ' + t + '</div>').join('') + '</div></div>'), ok(j) { temp = ts[j]; armar(p.donde(), j) } })
        const l = eps.filter(e => (e.st || 1) === temp), o = obj()
        fs.push({ alto: 240, n: l.length, j: Math.max(0, l.indexOf(o)), t: 'caps', crear: () => html('<div><h2>Capítulos</h2><div class="pista">' + l.map(e => { const a = D.avance(e); return '<div class="it cap' + (a >= 0.95 ? ' visto' : '') + '">Capítulo ' + (e.se || 0) + '<small>' + (a >= 0.95 ? 'Visto' : a > 0 ? D.quedan(e, a) : e === o ? 'Sigue este' : 'Sin ver') + '</small>' + (a > 0 && a < 0.95 ? barra(a) : '') + '</div>' }).join('') + '</div></div>'), ok: j => reproducir(l[j]) })
      }
      const s = D.similares(c); if (s.length) fs.push(filaTitulos({ t: c.sn ? 'Series similares' : 'Películas similares', items: s, poster: true }))
      if (sin || c.ca || D.esCartel(c.l)) fs.push(texto((sin ? 'Sinopsis: Wikipedia. ' : '') + 'Cartel y calificación: TMDB. Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.', 'nota-pie', 100))
      if (js !== undefined && fs[en]) fs[en].j = js
      $('ficha').innerHTML = ''; p = Pila($('ficha'), 1080, 176); p.poner(fs, en || 0); p.enfocar()
    }
    function poner(x) { c = x; sin = ''; temp = c.sn ? obj().st || 1 : 1; armar(0); D.sinopsis(c).then(s => { if (c === x && s && !sin) { sin = s; if (p.donde() === 0 && vistas[vistas.length - 1] === V) armar(0, p.filas()[0].j); else p.repintarLuego = true } }) }
    const V = {
      tecla(t) { if (t === OK) p.ok(); else if (!p.mover(t) && t === IZQ) menuEnFicha(V, () => p) }, largo() { p.largo() },
      apuntar(e) { if (e.target.closest('#riel > div')) return menuEnFicha(V, () => p).apuntar(e); const el = e.target.closest('.it'); return !!el && p.apuntar(el) }, tocar(e) { if (e.target.closest('#riel > div')) menuEnFicha(V, () => p).tocar(e); else if (V.apuntar(e)) p.ok() },
      /** Siempre vuelve a donde empezo, aunque se hayan abierto varios similares seguidos. */
      atras() { c = null; $('ficha').classList.add('oculta'); $('ficha').innerHTML = ''; vistas.pop(); vistas[vistas.length - 1].volver() },
      volver() { temp = c.sn ? obj().st || 1 : 1; armar(0) }
    }
    return { abrir(x) { if (c && vistas[vistas.length - 1] === V) { poner(x); return } if (pila) pila.soltar(); $('ficha').classList.remove('oculta'); vistas.push(V); poner(x) } }
  })()

  // ---- reproductor ----
  // ---- ficha de un podcast: de que trata y sus capitulos, uno por linea ----
  const FichaPod = (function () {
    let c = null, p = null, caps = null, falla = false
    const obj = () => { for (const e of D.escuchando()) if (e.pod.i === c.i) for (const x of caps) if (x.u === e.u) return x; for (const x of caps) if (D.avance(x) < 0.95) return x; return caps[0] }
    function cabeza() {
      const bs = [['Mi lista', D.esFav(c) ? 'listo' : 'mas', false, () => { guardarEnLista(c); armar(0, caps ? 1 : 0) }]]; if (caps) { const o = obj(); bs.unshift([D.avance(o) > 0 && D.avance(o) < 0.95 ? 'Seguir' : 'Escuchar', 'play', true, () => reproducir(o)]) }
      return { alto: 620, n: bs.length, j: 0, crear: () => html('<div style="height:620px"><div class="tapa" style="background-image:url(\'' + esc(c.l) + '\')"></div><div class="tx" style="padding-top:110px"><h1>' + esc(c.t) + '</h1><div class="dat">' + esc([c.p, c.tema, c.exp ? 'contenido explícito' : ''].filter(Boolean).join(', ')) + '</div>' + (c.x ? '<div class="sin">' + esc(c.x) + '</div>' : '') + '<div class="bts">' + bs.map(b => boton(b[0], b[1], b[2])).join('') + '</div></div></div>'), ok: j => bs[j][3]() }
    }
    function fila(e) {
      return { alto: 164, n: 1, j: 0, margen: 420, fija: true, crear() { const a = D.avance(e), ya = a >= 0.95; return html('<div><div class="it ep' + (ya ? ' visto' : '') + '"><b>' + esc(e.t) + '</b><small>' + esc([D.fecha(e.d), ya ? 'escuchado' : a > 0 ? D.quedan(e, a).toLowerCase() : D.largo(e.s)].filter(Boolean).join(', ')) + '</small>' + (a > 0 && !ya ? barra(a) : '') + '</div></div>') }, ok() { reproducir(e) } }
    }
    function armar(en, j) {
      const fs = [cabeza(), { alto: 72, n: 0, crear: () => html('<div><h2>' + (c.z === 's' ? 'Grabaciones' : c.z === 'm' ? 'Pistas' : 'Capítulos') + '</h2></div>') }]; if (caps) caps.forEach(e => fs.push(fila(e))); else fs.push(texto(falla ? 'No se pudieron cargar los capítulos. Vuelve a entrar en un momento.' : 'Cargando los capítulos…', 'msj', 120))
      fs[0].j = Math.min(en ? 0 : j || 0, fs[0].n - 1); $('ficha').innerHTML = ''; p = Pila($('ficha'), 1080, 176); p.poner(fs, en || 0); if (vistas[vistas.length - 1] === V) p.enfocar()
    }
    const V = {
      tecla(t) { if (t === OK) p.ok(); else if (!p.mover(t) && t === IZQ) menuEnFicha(V, () => p) }, apuntar(e) { if (e.target.closest('#riel > div')) return menuEnFicha(V, () => p).apuntar(e); const el = e.target.closest('.it'); return !!el && p.apuntar(el) },
      tocar(e) { if (e.target.closest('#riel > div')) menuEnFicha(V, () => p).tocar(e); else if (V.apuntar(e)) p.ok() },
      atras() { c = null; $('ficha').classList.add('oculta'); $('ficha').innerHTML = ''; vistas.pop(); vistas[vistas.length - 1].volver() }, volver() { armar(p.donde()) }
    }
    return { abrir(x) { if (pila) pila.soltar(); c = x; caps = null; falla = false; $('ficha').classList.remove('oculta'); vistas.push(V); armar(0); D.capsDe(x).then(l => { if (c === x) { caps = l; armar(0) } }).catch(() => { if (c === x) { falla = true; armar(0) } }) } }
  })()

  function reproducir(c, lista, inicio) { Rep.abrir(c, lista, inicio) }
  const Rep = (function () {
    // Una pelicula pesada o de un servidor lento puede tardar: se le da mas tiempo que a un canal, y solo se abandona si deja de avanzar.
    const VOD_ESPERA = 60, VOD_OTRA = 30, VOD_AVISO = 15, VOD_VUELTAS = 2, VOD_NEGRO = 25
    let otro = {}, tropiezos = {}, corre = false, tCorre, luego = 0, dicho = {}, pedidas = {}, agotado = false, lleva = 0, tLento, c, lista, fuentes, fi, vueltas, visible, zona, bj, bs, tOcultar, tEstanca, tOk, tReint, tSalto, tGuardar, destino = null, t0, empezo, sub, tSub, msj, subsOn, eligio, ultimo, seguras, apagaA = 0, elegido = 0, tApaga, tVela, dice = '', dormido = false
    const vivo = () => !D.vod(c), h = s => { s = Math.max(0, Math.floor(s / 1000)); const m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + D.dos(m % 60) : m) + ':' + D.dos(s % 60) }
    const cap = () => c.sn ? D.episodios(c.sn) : [], audio = () => D.cap(c), sigCap = () => { if (audio()) return D.sigueCap(c); const l = cap(), k = l.indexOf(c); return k >= 0 ? l[k + 1] : null }
    const decir = (t, ms) => { msj.textContent = t; msj.classList.toggle('oculta', !t); clearTimeout(decir.t); if (t && ms) decir.t = setTimeout(() => msj.classList.add('oculta'), ms) }
    // ---- para dormir ----
    const noche = () => audio() && !!c.pod.z, sinFin = () => audio() && c.pod.z === 's', MIN = [0, 15, 30, 45, 60]
    const cuando = () => apagaA ? 'Se apaga en ' + Math.max(1, Math.ceil((apagaA - Date.now()) / 6e4)) + ' min' : 'Apagar en'
    function apagar(min) { clearInterval(tApaga); elegido = min; apagaA = min ? Date.now() + min * 6e4 : 0; Motor.volumen(1); if (min) tApaga = setInterval(bajar, 1000); if (visible) pintar() }
    /** El ultimo minuto baja el volumen de a poco; al llegar a cero se detiene y la TV recupera su volumen. */
    function bajar() {
      const q = apagaA - Date.now(); if (q > 0) { if (q < 6e4 && !Motor.pausado()) Motor.volumen(q / 6e4); if (visible && audio() && cuando() !== dice && vistas[vistas.length - 1] === V) pintar(); return }
      clearInterval(tApaga); apagaA = 0; elegido = 0; dormido = true; guardar(); Motor.pausa(); proteger(false); setTimeout(() => { Motor.volumen(1); if (c && visible) pintar() }, 600)
    }
    function velar() { clearTimeout(tVela); if (c && noche()) tVela = setTimeout(() => { if (vistas[vistas.length - 1] !== V) velar(); else if (c) $('negro').className = 'on' }, 20000) }
    function aclarar() { velar(); const n = $('negro'); if (!n || n.className !== 'on') return false; n.className = ''; return true }
    const gira = si => $('gira').classList.toggle('oculta', !si)
    function parar() { if (c && !vivo() && !corre && t0 && !agotado && Date.now() - t0 > 15000) avisarFallo('salio'); clearInterval(tCorre); t0 = 0; [tOcultar, tEstanca, tOk, tReint, tSalto, tSub, tLento].forEach(clearTimeout); agotado = false; clearInterval(tGuardar); destino = null }
    function guardar() { if (!vivo() && corre && Motor.dur() > 0) D.guardar(c, Motor.pos(), Motor.dur()) }
    const proteger = si => { try { const a = window.webapis.appcommon; a.setScreenSaver(si ? a.AppCommonScreenSaverState.SCREEN_SAVER_OFF : a.AppCommonScreenSaverState.SCREEN_SAVER_ON) } catch (e) { /* navegador */ } }

    function poner(x, desde) {
      otro = {}; tropiezos = {}; dormido = false; parar(); dicho = {}; pedidas = {}; c = x; const ya = vivo() || audio() ? '' : D.copia(x.u); fuentes = ya && !Motor.bloqueada(ya) ? [ya, x.u] : [x.u]; seguras = !Motor.bloqueada(x.u); fi = 0; vueltas = 0; eligio = false; D.verReciente(x); decir(''); sub.textContent = ''; $('disco').className = audio() ? '' : 'oculta'; $('disco').innerHTML = audio() ? '<div style="background-image:url(\'' + esc(c.pod.l.replace('400x400', '600x600')) + '\')"></div>' : ''
      D.respaldosDe(x).then(l => { if (c === x) { for (const u of l) if (fuentes.indexOf(u) < 0) fuentes.push(u); if (visible) pintar(); if (!seguras) { const k = fuentes.findIndex(u => !Motor.bloqueada(u)); if (k >= 0) { fi = k; cargarFuente(D.avance(x) < 0.95 ? D.pos(x) : 0) } else soloApp() } } })
      if (seguras) cargarFuente(desde ? 0 : D.avance(x) < 0.95 ? D.pos(x) : 0); mostrarCtl(); velar()
      tGuardar = setInterval(guardar, 10000)
    }
    function soloApp() { gira(false); decir('Este título no abre desde un navegador. Necesita la app instalada en la TV.') }
    function vigilar(seg) { clearTimeout(tEstanca); tEstanca = setTimeout(() => { if (Motor.pausado()) vigilar(seg); else otraFuente(empezo ? 'negro' : 'espera') }, (seg || (vivo() ? D.reglas().estancado + (empezo ? 0 : 15) : fi + 1 < fuentes.length ? VOD_OTRA : VOD_ESPERA)) * 1000) }
    /** Cuenta al nucleo que esta pelicula no se vio, una vez por enlace: por que, en que estado quedo la TV y en que minuto iba. */
    function avisarFallo(por) { const u = fuentes[fi]; if (vivo() || dicho[u]) return; dicho[u] = 1; D.reportar(u, 'estanca', Date.now() - t0, c, por + ' ' + Motor.estado() + ' min ' + Math.round(Motor.pos() / 6e4) + ' de ' + Math.round(Motor.dur() / 6e4)) }
    /** La TV dice que reproduce antes de tener imagen: recien cuando el tiempo avanza se quita la portada. */
    function esperarImagen(u) {
      clearInterval(tCorre); const base = Motor.real(); vigilar(VOD_NEGRO)
      tCorre = setInterval(() => { if (Math.abs(Motor.real() - base) < 300 || Motor.pausado()) return; clearInterval(tCorre); arranco(u) }, 400)
    }
    function arranco(u) {
      corre = true; gira(false); tapar(false); yaCarga(); const ms = Date.now() - t0; tOk = setTimeout(() => { vueltas = 0; if (!vivo() && !audio()) D.sirvio(c.u, u); D.reportar(u, 'ok', ms, c, vivo() ? '' : (segundo(u) ? 'web ' : 'avplay ') + Motor.alto() + 'p' + (!Motor.web || Motor.alto() && !Motor.web() ? '' : ' ' + Motor.ficha())) }, segundo(u) ? 10000 : 30000); setTimeout(pistasEs, 1500)
      if (Motor.web && !vivo() && !audio()) setTimeout(() => { if (!corre || fuentes[fi] !== u || Motor.web()) return; const al = Motor.alto(); if (al) D.daAlto(true); else if (otro[u] === undefined && !Motor.pausado() && (Motor.sinVideo() || D.daAlto())) noSeVe() }, 5000) // se oye y no se ve (sin video o 0 lineas en una TV que si las dice): cambia sola
      if (luego) { const p = luego; luego = 0; if (p < Motor.dur() - 30000) Motor.ir(p) }
      if (visible) pintar()
    } // AVPlay a veces se queda cargando sin avisar
    /** Mientras no hay imagen se ve la portada, no una pantalla negra. */
    function tapar(si) { const e = $('tapa'); if (!e) return; if (!si || audio()) { e.className = 'oculta'; return } if (e.className) { e.innerHTML = D.vod(c) ? portada(c) : '<div class="port propio"></div>'; e.className = '' } }
    /** Busqueda urgente: el nucleo prueba otras copias de esta pelicula. Si sigue sin imagen cuando llega una buena, cambia sola; si ya partio, queda de reserva. */
    function pedirOtra() {
      const u = fuentes[fi], x = c; if (vivo() || audio() || pedidas[u]) return; pedidas[u] = 1
      D.otraCopia(u).then(l => {
        if (c !== x) return
        const n = l.filter(q => fuentes.indexOf(q) < 0); if (n.length) fuentes.splice.apply(fuentes, [fi + 1, 0].concat(n))
        const esperando = !$('gira').classList.contains('oculta') && fuentes[fi] === u
        if (n.length && (esperando || agotado)) { clearTimeout(tReint); vueltas = 0; otraFuente('lento'); decir('Encontré otra copia. Cambio ahora…', 4000) }
        else if (esperando && !n.length && fi + 1 >= fuentes.length) decir('El servidor va lento. Sigo cargando…')
        if (visible) pintar()
      })
    }
    function avisarLento() { clearTimeout(tLento); if (!vivo()) tLento = setTimeout(() => { if (!vueltas && !audio() && fi + 1 < fuentes.length) { otraFuente('lento'); decir('Va lento. Cambio a otra copia…', 4000); return } avisoLento(); pedirOtra() }, VOD_AVISO * 1000) }
    function avisoLento() { decir(fi + 1 < fuentes.length ? 'Va lento. Si no parte, pruebo otra fuente sola…' : audio() || pedidas[fuentes[fi]] ? 'El servidor va lento ahora. Sigo cargando…' : 'El servidor va lento. Sigo cargando y busco otra copia…') }
    function yaCarga() { clearTimeout(tLento); clearTimeout(tEstanca); if (!vivo()) decir('') }
    /** Que reproductor usa cada copia: 1 = el segundo (<video>). Lo marca el nucleo (dr) o quien mira, si no ve la imagen. */
    const segundo = u => Motor.web && !vivo() && !audio() && (otro[u] === undefined ? D.sinImagen(u) || !!c.dr && u === c.u : otro[u])
    /** Suena pero no se ve: la misma copia con el otro reproductor, desde donde iba. La TV lo recuerda. */
    function noSeVe() { const u = fuentes[fi], p = luego || Motor.pos(), w = !segundo(u); D.reportar(u, 'estanca', Date.now() - t0, c, 'sin imagen ' + (w ? 'avplay' : 'web')); otro[u] = w; dicho = {}; D.sinImagen(u, w); guardar(); clearTimeout(tReint); cargarFuente(p); decir('Cambio de reproductor…', 4000) }
    function cargarFuente(pos, directo) {
      // directo: si se quedo en negro al partir por la mitad, el segundo intento parte del principio y salta cuando ya hay imagen.
      luego = directo && pos > 10000 ? pos : 0; corre = false; clearInterval(tCorre); agotado = false; lleva = 0; tapar(true); avisarLento(); empezo = false; t0 = Date.now(); clearTimeout(tOk); gira(true); vigilar(); subsOn = false; sub.textContent = ''; const u = fuentes[fi]
      Motor.abrir(u, luego ? 0 : pos, {
        web: segundo(u),
        listo() { if (dormido) Motor.pausa() /* se apago justo mientras cargaba */; empezo = true; if (vivo() || audio()) arranco(u); else if (dormido) corre = true; else esperarImagen(u) },
        carga(si) { gira(si); lleva = 0; if (si) { vigilar(); avisarLento() } else if (corre) yaCarga(); else if (empezo) vigilar(VOD_NEGRO) },
        avanza(p) { if (!vivo() && p > lleva) { lleva = p; vigilar() } }, tiempo() { if (visible && destino === null) reloj() },
        fin() { if (vivo()) { otraFuente(); return } if (sinFin()) { cargarFuente(0); return } D.terminado(c); empezo = false; const s = sigCap(); if (s) { poner(s, D.avance(s) >= 0.95); if (!D.cap(s)) decir('Capítulo ' + s.se, 4000) } else cerrar() },
        falla(e) { otraFuente('error ' + e) }, subtitulo(t, d) { if (!subsOn) return; sub.innerHTML = esc(String(t).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).replace(/\n/g, '<br>'); clearTimeout(tSub); tSub = setTimeout(() => { sub.textContent = '' }, d || 5000) }
      })
    }
    function otraFuente(por) {
      avisarFallo(corre ? 'corte' : por || 'cambio'); const negro = !corre; clearInterval(tCorre); clearTimeout(tOk); clearTimeout(tEstanca); clearTimeout(tLento); const pos = luego || (empezo && !vivo() ? Motor.pos() : D.pos(c)); luego = 0; guardar(); const u = fuentes[fi], w = segundo(u); Motor.cerrar(); empezo = false; if (!vivo()) D.fallo(c.u, u)
      if (w && negro && (tropiezos[u] = (tropiezos[u] || 0) + 1) > 1) { otro[u] = false; cargarFuente(pos); decir('Pruebo con el otro reproductor…', 4000); return }
      if (fi + 1 < fuentes.length) { fi++; decir('Probando otra fuente', 3000); cargarFuente(pos); return }
      if (fuentes.every(Motor.bloqueada)) { soloApp(); return }
      const R = D.reglas(); if (vivo() && vueltas < R.intentos) { const s = R.esperas[Math.min(vueltas++, R.esperas.length - 1)]; fi = 0; gira(false); decir('Sin señal. Reintento en ' + s + ' segundos'); tReint = setTimeout(() => { decir(''); cargarFuente(0) }, s * 1000); return }
      if (!vivo() && vueltas < VOD_VUELTAS) { pedirOtra(); vueltas++; fi = 0; tapar(true); gira(true); decir('Se cortó la carga. Lo intento de nuevo…'); tReint = setTimeout(() => cargarFuente(pos, negro), 3000); return }
      if (!vivo()) agotado = true
      gira(false); decir(vivo() ? 'Este canal no tiene señal ahora. Cambia de canal con las flechas arriba y abajo.' : 'Este título no responde ahora. Pulsa OK para intentarlo de nuevo o Volver para elegir otro.')
    }
    /** Si el audio no viene en español y hay subtitulos en español, los pone; si hay audio en español, lo elige. */
    function pistasEs() {
      if (eligio || !empezo) return
      const a = Motor.pistas('AUDIO'), s = Motor.pistas('TEXT'), ae = a.filter(x => x.es)[0], se = s.filter(x => x.es)[0], q = D.pref('texto')
      if (ae && !ae.sel && a.length > 1 && D.pref('audio') !== 'otro') Motor.elegir('AUDIO', ae.id)
      if (se && (q === 'on' || q === null && !ae && a.some(x => x.l && !/^und/i.test(x.l)))) { Motor.elegir('TEXT', se.id); subsOn = true }
    }

    // controles
    function botones() {
      const l = []; if (!vivo()) l.push([Motor.pausado() ? 'Seguir' : 'Pausa', Motor.pausado() ? 'play' : 'pausa', pausa]); if (sigCap()) l.push([D.suelto(c) ? 'Siguiente' : 'Siguiente capítulo', 'sig', () => { guardar(); poner(sigCap()) }])
      if (audio()) { const x = [dice = cuando(), 'luna', () => hoja('Apagar en', ['No apagar', '15 minutos', '30 minutos', '45 minutos', '1 hora'], MIN.indexOf(elegido), j => apagar(MIN[j])), true]; if (noche()) l.splice(1, 0, x); else l.push(x) }
      if (sinFin()) { /* un sonido no se adelanta */ } else if (audio()) l.unshift(l.shift(), ['15 s', 'otra', () => saltar(-15), true], ['30 s', 'ade', () => saltar(30), true]); else l.push(['Audio y subtítulos', 'opc', pistas]); if (fuentes.length > 1 || Motor.web && !vivo() && !audio()) l.push(['Fuente ' + (fi + 1) + ' de ' + fuentes.length, 'fuente', elegirFuente]); l.push(['Mi lista', D.esFav(c) ? 'listo' : 'mas', () => { guardarEnLista(c); pintar() }]); return l
    }
    function pintar() {
      bs = botones(); bj = Math.min(bj, bs.length - 1); const g = vivo() ? D.ahora(c) : null, s = vivo() ? D.despues(c, 1)[0] : null, al = Motor.alto(), q = al ? al + 'p' : ''
      const d = audio() ? sinFin() ? ['Se repite sin fin'] : [c.pod.t, D.fecha(c.d)] : vivo() ? [g ? g.t : 'En vivo', g ? D.hora(g.ini) + ' a ' + D.hora(g.fin) : c.p, s ? 'después, ' + s[2] : ''] : [c.sn ? 'Temporada ' + (c.st || 1) + ', capítulo ' + (c.se || 0) : D.anio(c), c.sn ? '' : D.genero(c), q]
      $('ctl').innerHTML = '<h1>' + esc(D.nombre(c)) + '</h1><div class="dat">' + esc(d.filter(Boolean).join(', ')) + '</div><div id="barra"' + (sinFin() ? ' style="display:none"' : '') + '><i></i>' + (vivo() ? '' : '<b></b>') + '</div><div id="tiempos"' + (sinFin() ? ' style="display:none"' : '') + '><span></span><span></span></div><div class="bts" style="margin-top:24px">' + bs.map(b => boton(b[0], b[1], false, b[3])).join('') + '</div>'
      reloj(); enfocar()
    }
    function reloj() {
      const b = $('barra'); if (!b) return; const t = $('tiempos').children
      if (vivo()) { const g = D.ahora(c); b.style.visibility = g ? '' : 'hidden'; if (g) b.firstChild.style.width = g.av * 100 + '%'; return }
      const d = Motor.dur(), p = destino === null ? Motor.pos() : destino, w = d ? Math.min(100, p / d * 100) : 0; b.firstChild.style.width = w + '%'; b.lastChild.style.left = w + '%'; t[0].textContent = h(p); t[1].textContent = d ? h(d) : ''
    }
    function enfocar() { if (vistas[vistas.length - 1] !== V) return; foco(!visible ? null : zona === 'barra' ? $('barra') : $('ctl').querySelectorAll('.bt')[bj]) }
    function mostrarCtl(z) { visible = true; if (z) zona = z; $('ctl').classList.remove('oculta'); $('rep').classList.add('conctl'); pintar(); demorar() }
    function demorar() { clearTimeout(tOcultar); tOcultar = setTimeout(() => { if (vistas[vistas.length - 1] !== V || !vivo() && Motor.pausado()) demorar(); else ocultar() }, 5000) }
    function ocultar() { if (audio()) return; visible = false; $('ctl').classList.add('oculta'); $('rep').classList.remove('conctl'); foco(null) }
    function pausa() { if (Motor.pausado()) { dormido = false; Motor.seguir(); proteger(true) } else { Motor.pausa(); guardar() } setTimeout(() => { if (c) mostrarCtl() }, 120) }
    /** Cada toque suma; el video salta una sola vez, al soltar. Mantener pulsado avanza cada vez mas rapido. */
    function saltar(s) {
      const d = Motor.dur(); if (vivo() || !d) return; const n = Date.now(); saltar.n = n - (ultimo || 0) < 400 ? (saltar.n || 0) + 1 : 0; ultimo = n
      destino = Math.max(0, Math.min(d - 5000, (destino === null ? Motor.pos() : destino) + s * 1000 * (saltar.n > 20 ? 12 : saltar.n > 8 ? 4 : 1)))
      if (audio()) { reloj(); demorar() } else if (!visible || zona !== 'barra') mostrarCtl('barra'); else { reloj(); demorar() }
      clearTimeout(tSalto); tSalto = setTimeout(() => { const x = destino; Motor.ir(x); setTimeout(() => { destino = null }, 400) }, 600)
    }
    function zapear(p) { const l = lista && lista.length > 1 ? lista : D.deCat(D.categoria(c), 'vivo'), k = l.indexOf(c); if (l.length > 1) poner(l[(k + p + l.length) % l.length]) }
    function elegirFuente() { const nv = Motor.web && !vivo() && !audio(); hoja('Fuente', fuentes.map((u, k) => 'Fuente ' + (k + 1)).concat(nv ? ['Se oye, pero no se ve'] : []), fi, j => { if (j === fuentes.length) { noSeVe(); return } const p = vivo() ? 0 : luego || Motor.pos(); guardar(); clearTimeout(tReint); fi = j; decir(''); cargarFuente(p) }) }
    function pistas() {
      const a = Motor.pistas('AUDIO'), s = Motor.pistas('TEXT')
      if (a.length < 2 && !s.length) { aviso('Este video trae un solo audio y no tiene subtítulos'); return }
      const ops = a.length > 1 ? a.map(x => 'Audio: ' + x.n) : [], na = ops.length; if (s.length) { ops.push('Sin subtítulos'); s.forEach(x => ops.push('Subtítulos: ' + x.n)) }
      hoja('Audio y subtítulos', ops, a.length > 1 ? a.findIndex(x => x.sel) : -1, j => {
        eligio = true
        if (j < na) { Motor.elegir('AUDIO', a[j].id); D.pref('audio', a[j].es ? 'es' : 'otro') } else if (j === na) { subsOn = false; sub.textContent = ''; D.pref('texto', 'off') } else { Motor.elegir('TEXT', s[j - na - 1].id); subsOn = true; D.pref('texto', 'on') }
      })
    }
    function cerrar() { guardar(); parar(); clearInterval(tApaga); clearTimeout(tVela); apagaA = elegido = 0; setTimeout(() => Motor.volumen(1), 300); Motor.cerrar(); c = null; proteger(false); document.documentElement.classList.remove('viendo', 'nativo', 'navegador'); $('rep').classList.add('oculta'); $('rep').innerHTML = ''; vistas.pop(); vistas[vistas.length - 1].volver() }
    const V = {
      tecla(t) {
        if (aclarar()) return // el primer boton solo enciende la pantalla
        if (agotado && t === OK) { vueltas = 0; fi = 0; decir(''); cargarFuente(D.pos(c)); return }
        if (!visible) { if (vivo() && (t === ARR || t === ABA)) zapear(t === ARR ? 1 : -1); else if (!vivo() && (t === IZQ || t === DER)) saltar(t === DER ? 10 : -10); else mostrarCtl(vivo() ? 'botones' : t === OK ? 'botones' : 'barra'); return }
        demorar()
        if (zona === 'barra') { if (t === IZQ || t === DER) saltar(t === DER ? 10 : -10); else if (t === ABA) { zona = 'botones'; enfocar() } else if (t === OK) pausa(); else ocultar(); return }
        if (t === IZQ || t === DER) { bj = Math.max(0, Math.min(bs.length - 1, bj + (t === DER ? 1 : -1))); enfocar() } else if (t === OK) bs[bj][2](); else if (t === ARR && !vivo() && !sinFin()) { zona = 'barra'; enfocar() } else ocultar()
      },
      media(n) { aclarar(); if (n === 'ChannelUp') { if (vivo()) zapear(1) } else if (n === 'ChannelDown') { if (vivo()) zapear(-1) } else if (n === 'MediaStop') cerrar(); else if (sinFin() && /Fast|Rewind/.test(n)) return; else if (n === 'MediaFastForward') saltar(30); else if (n === 'MediaRewind') saltar(-30); else if (!vivo() && (n === 'MediaPlayPause' || n === 'MediaPlay' && Motor.pausado() || n === 'MediaPause' && !Motor.pausado())) pausa() },
      atras() { if (aclarar()) return; if (visible && empezo && !audio()) ocultar(); else cerrar() }, sinRueda: true,
      apuntar(e) { aclarar(); if (!visible) { mostrarCtl('botones'); return } demorar(); const b = e.target.closest('.bt'); if (b) { zona = 'botones'; bj = Array.prototype.indexOf.call($('ctl').querySelectorAll('.bt'), b); enfocar() } },
      tocar(e) {
        if (aclarar()) return
        if (!visible) { mostrarCtl('botones'); return }
        const b = e.target.closest('.bt'), q = $('barra').getBoundingClientRect(), d = Motor.dur()
        if (b) { V.apuntar(e); bs[bj][2]() } else if (!vivo() && d && Math.abs(e.clientY - q.top) < 24 && e.clientX >= q.left && e.clientX <= q.right) { destino = 0; saltar.n = 0; ultimo = 0; saltar((e.clientX - q.left) / q.width * d / 1000) } else if (!e.target.closest('#ctl')) ocultar()
      },
      fondo(o) { if (o) guardar(); Motor.fondo(o); if (!o && vivo()) { clearTimeout(tReint); cargarFuente(0) } }
    }
    return {
      refrescar(x) { if (c === x && visible) pintar() },
      abrir(x, l, desde) {
        lista = l && l.length && !D.vod(x) ? l.filter(y => !D.vod(y)) : null; if (pila) pila.soltar()
        $('rep').innerHTML = '<div id="tapa" class="oculta"></div><div id="disco" class="oculta"></div><div id="subt"></div><div id="gira"></div><div id="ctl" class="oculta"></div><div id="rmsj" class="oculta"></div><div id="negro"></div>'; $('rep').classList.remove('oculta'); sub = $('subt'); msj = $('rmsj')
        document.documentElement.classList.add('viendo', Motor.nativo ? 'nativo' : 'navegador'); vistas.push(V); zona = 'botones'; bj = 0; proteger(true); poner(x, desde)
      }
    }
  })()

  // ---- control remoto ----
  const vistas = [Principal], arriba = () => vistas[vistas.length - 1]
  const MEDIA = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'ChannelUp', 'ChannelDown'], porCodigo = { 10252: 'MediaPlayPause', 415: 'MediaPlay', 19: 'MediaPause', 413: 'MediaStop', 417: 'MediaFastForward', 412: 'MediaRewind', 427: 'ChannelUp', 428: 'ChannelDown' }
  try { MEDIA.forEach(k => { try { window.tizen.tvinputdevice.registerKey(k) } catch (e) { /* ese control no la tiene */ } }) } catch (e) { /* navegador */ }
  let okDesde = 0, okLargo = false, tMovio = 0, tToque = 0, tEspera = 0, px = -1, py = -1, tMando
  document.addEventListener('keydown', e => {
    const t = e.keyCode, v = arriba(); tecla = Date.now()
    if (v === Principal && seccion === 'buscar' && !enRiel && e.key && e.key.length === 1 && /[a-zñ0-9 .:&'-]/i.test(e.key)) { e.preventDefault(); Busca.escribir(e.key.toLowerCase()); return } // teclado USB o Bluetooth
    if (v === Principal && seccion === 'buscar' && !enRiel && t === 8) { e.preventDefault(); Busca.escribir('Borrar'); return }
    if (ATRAS[t]) { e.preventDefault(); if (!e.repeat) v.atras(); return }
    if (porCodigo[t]) { e.preventDefault(); if (v.media) v.media(porCodigo[t]); return }
    if (t === OK) { e.preventDefault(); if (!okDesde) { okDesde = Date.now(); okLargo = false } else if (!okLargo && Date.now() - okDesde > 700 && v.largo) { okLargo = true; v.largo() } return } // OK actua al soltar, para distinguir la pulsacion larga
    if (t >= IZQ && t <= ABA) { e.preventDefault(); if (Date.now() - tMovio > 300) v.tecla(t) } // en el navegador de la TV las flechas mueven el puntero
  })
  // Con puntero a la vista, OK llega como clic y a veces ademas como tecla: se espera un instante para no abrir dos veces.
  document.addEventListener('keyup', e => {
    if (e.keyCode !== OK) return
    const corto = okDesde && !okLargo; okDesde = 0; if (!corto || Date.now() - tToque < 400) return
    if ($('mando').classList.contains('oculta')) arriba().tecla(OK); else { clearTimeout(tEspera); tEspera = setTimeout(() => arriba().tecla(OK), 250) }
  })

  // ---- puntero: navegador de la TV o mouse ----
  $('mando').innerHTML = [['atras', 'M20,11H7.8l5.6-5.6L12,4l-8,8 8,8 1.4-1.4L7.8,13H20z'], [IZQ, 'M15.4,7.4L14,6l-6,6 6,6 1.4-1.4L10.8,12z'], [DER, 'M8.6,16.6L10,18l6-6-6-6-1.4,1.4L13.2,12z'], [ARR, 'M7.4,15.4L12,10.8l4.6,4.6L18,14l-6-6-6,6z'], [ABA, 'M7.4,8.6L12,13.2l4.6-4.6L18,10l-6,6-6-6z']].map(b => '<div data-t="' + b[0] + '"><svg class="svg" width="48" height="48" viewBox="0 0 24 24"><path d="' + b[1] + '"/></svg></div>').join('')
  const verMando = () => { $('mando').classList.remove('oculta'); clearTimeout(tMando); tMando = setTimeout(() => { if (arriba().sinRueda) $('mando').classList.add('oculta'); else verMando() }, 6000) } // solo estorban sobre el video
  document.addEventListener('mousemove', e => {
    if (e.clientX === px && e.clientY === py) return // el navegador avisa tambien cuando se mueve la pagina y no el puntero
    const primera = px < 0; px = e.clientX; py = e.clientY; if (primera) return
    tMovio = tecla = Date.now(); verMando(); if (!e.target.closest('#mando') && arriba().apuntar) arriba().apuntar(e)
  })
  document.addEventListener('click', e => {
    e.preventDefault(); tToque = tecla = Date.now(); clearTimeout(tEspera); verMando()
    const b = e.target.closest('#mando div'), v = arriba()
    if (b) { const t = b.getAttribute('data-t'); if (t === 'atras') v.atras(); else v.tecla(+t) } else if (v.tocar) v.tocar(e)
  })
  let tRueda = 0
  document.addEventListener('wheel', e => { if (arriba().sinRueda || Date.now() - tRueda < 140 || !e.deltaY) return; tRueda = tecla = Date.now(); arriba().tecla(e.deltaY > 0 ? ABA : ARR) })
  if (!Motor.nativo) {
    document.documentElement.classList.add('web')
    const ajustar = () => { const w = window.innerWidth, a = window.innerHeight, k = Math.min(w / 1920, a / 1080); document.body.style.transform = 'translate(' + Math.round((w - 1920 * k) / 2) + 'px,' + Math.round((a - 1080 * k) / 2) + 'px) scale(' + k + ')' }
    window.addEventListener('resize', ajustar); ajustar()
  }
  document.addEventListener('visibilitychange', () => { okDesde = 0; if (document.hidden) D.buscarPronto(); const v = arriba(); if (v.fondo) v.fondo(document.hidden); else if (!document.hidden) sincronizar() })

  // ---- arranque ----
  let sinRed = false, tSync
  function sincronizar() {
    clearTimeout(tSync)
    D.sincronizar().then(cambio => { sinRed = false; D.reportarAbre(); D.enviar(); if (cambio && vistas.length === 1 && !enCat && seccion !== 'buscar') mostrar(seccion, (pila && (lugares[seccion] = lugar()), false)); return D.cargarGuia() }).catch(() => { if (!D.hay()) { sinRed = true; mostrar(seccion) } }).then(() => { tSync = setTimeout(sincronizar, (D.hay() ? D.cadaMin() : 1) * 6e4) })
  }
  if (window.Arranque) $('riel').setAttribute('data-v', window.Arranque.version) // que version esta abierta, abajo en la esquina
  pintarRiel(); D.cargarLocal().then(() => { mostrar('inicio'); if (window.Arranque) window.Arranque.listo(); D.reportarAbre(); sincronizar() })
})()
