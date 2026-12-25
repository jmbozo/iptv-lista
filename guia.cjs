// Guia "ahora / despues" para las apps: cruza los canales del catalogo con las guias XMLTV de epg/ y deja solo las proximas horas.
// guia.json: { v, t, c: { "<enlace del canal>": "<id>" }, p: { "<id>": [[inicioMin, finMin, "titulo"], ...] } } (minutos desde 1970).
// Va por enlace y no por numero de canal, asi sirve tambien cuando la app usa el catalogo estable.
'use strict'
const PAIS = { cl: 'Chile', ar: 'Argentina', mx: 'México', co: 'Colombia', pe: 'Perú', es: 'España', us: 'Estados Unidos', uy: 'Uruguay', py: 'Paraguay', bo: 'Bolivia', ec: 'Ecuador', ve: 'Venezuela', do: 'República Dominicana', cr: 'Costa Rica', pa: 'Panamá', gt: 'Guatemala', hn: 'Honduras', sv: 'El Salvador', ni: 'Nicaragua', cu: 'Cuba', pr: 'Puerto Rico', it: 'Italia', fr: 'Francia', de: 'Alemania', br: 'Brasil', pt: 'Portugal', uk: 'Reino Unido' }
const HTML = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const texto = s => String(s || '').replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, h, n) => d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : HTML[n] || m).replace(/\s+/g, ' ').trim()

// Nombre comparable: sin pais, calidad, opcion ni adornos ("CHV Noticias ✪ | CL (1080p)" = "chvnoticias").
function clave(s) {
  const k = String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/^\s*(?:cl|chile)\s*[|:\-]\s*/, '').replace(/\s*[|:\-]\s*(?:cl|chile)\s*$/, '').replace(/\.cl\s*$/, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\b(?:hd|fhd|sd|uhd|4k|op|opc|\d{3,4}p|en vivo|senal \d+)\b/g, ' ').replace(/^\s*canal\s+(?=[a-z])/, '').replace(/[^a-z0-9+&!]+/g, '')
  return k.length < 3 || /^(?:canal|tv|tele)?\d+$/.test(k) ? '' : k // "Canal 5" existe en muchos paises: no se adivina
}
function minuto(s) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*([+-])?(\d\d)?(\d\d)?/.exec(String(s || '')); if (!m) return 0
  const z = m[7] ? (m[7] === '-' ? 1 : -1) * (+m[8] * 60 + +m[9]) : 0
  return Math.floor(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) / 60000) + z
}

// Relleno de las guias: bloques de medio dia o textos que no dicen nada.
const vacio = (s, e, n) => e - s > 360 || /^(?:canal no disponible|programa a determinar|sin (?:informaci[oó]n|programaci[oó]n)|programaci[oó]n|no (?:information|data)|to be announced|tba|paid programming|infomerciales?)\b/i.test(n)

function leer(xml) {
  const canales = [], prog = new Map()
  for (const m of xml.matchAll(/<channel\s+id="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g)) canales.push({ id: texto(m[1]), nombres: [...m[2].matchAll(/<display-name[^>]*>([^<]*)/g)].map(x => texto(x[1])) })
  for (const m of xml.matchAll(/<programme\s+([^>]*)>([\s\S]*?)<\/programme>/g)) {
    const a = n => (new RegExp('\\b' + n + '="([^"]*)"').exec(m[1]) || [])[1], t = /<title[^>]*>([^<]*)/.exec(m[2])
    const s = minuto(a('start')), e = minuto(a('stop')), c = texto(a('channel')), n = t && texto(t[1])
    if (!s || e <= s || !n || vacio(s, e, n)) continue
    if (!prog.has(c)) prog.set(c, []); prog.get(c).push([s, e, n.slice(0, 90)])
  }
  return { canales, prog }
}

// datos: items del catalogo corto. guias: [{ xml, pais }] (pais fijo, o '' si va en el id: "RTL.de@SD"). No modifica los items.
function cruzar(items, guias, ahora = Date.now(), horas = 18) {
  const min = Math.floor(ahora / 60000), indice = new Map(), salida = {}, porEnlace = {}
  guias.forEach((g, n) => {
    const { canales, prog } = leer(g.xml)
    for (const c of canales) {
      const pais = g.pais || PAIS[(/\.([a-z]{2})(?:@|$)/.exec(c.id) || [])[1]] || ''
      const l = (prog.get(c.id) || []).filter(p => p[1] > min && p[0] < min + horas * 60).sort((a, b) => a[0] - b[0])
      if (!pais || !l.some(p => p[0] <= min + 60)) continue // sin programa cerca de ahora no sirve
      for (const nom of c.nombres) { const k = clave(nom); if (k && !indice.has(pais + '|' + k)) indice.set(pais + '|' + k, { id: n + '|' + c.id, l }) }
    }
  })
  let canales = 0
  for (const x of items) {
    if (x.tp) continue
    const k = clave(x.t); if (!k) continue
    const h = indice.get((x.p || '') + '|' + k) || (!x.p || x.p === 'Internacional' ? indice.get('Chile|' + k) : null)
    if (h) { porEnlace[x.u] = h.id; salida[h.id] = h.l; canales++ }
  }
  return { guia: { v: 1, t: ahora, c: porEnlace, p: salida }, canales }
}

function escribir(items, dir) {
  const fs = require('fs'), z = require('zlib'), guias = []
  for (const [f, pais] of [['chile', 'Chile'], ['mundo', '']]) try { guias.push({ xml: z.gunzipSync(fs.readFileSync(dir + '/epg/' + f + '.xml.gz')).toString('utf8'), pais }) } catch {}
  const r = cruzar(items, guias)
  fs.writeFileSync(dir + '/guia.json', JSON.stringify(r.guia))
  return r.canales
}
module.exports = { clave, minuto, leer, cruzar, escribir }
