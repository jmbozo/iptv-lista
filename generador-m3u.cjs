'use strict'
// Generador automatico de listas M3U/M3U8 (Node 26, sin dependencias).
// Fuentes: listas publicas fijas, busqueda en GitHub, Internet Archive, fuentes
// no verificadas (descubiertas o en generador-fuentes.txt) y enlaces directos.
// Todo enlace se valida antes de publicarse. No evita credenciales ni controles.
const fs = require('node:fs')
const path = require('node:path')

const HOUR = 3600000
const now = Date.now()
process.chdir(__dirname)

const FILES = {
  state: 'generador-estado.json',
  out: 'lista.m3u',
  prev: 'lista-anterior.m3u',
  report: 'generador-informe.json',
  extra: 'generador-fuentes.txt',
  secret: 'generador-secretos.json'
}
const MAX_VALIDAR = (() => {
  const a = process.argv.find(x => x.startsWith('--max='))
  const n = a ? parseInt(a.split('=')[1], 10) : 120
  return Number.isFinite(n) && n > 0 ? n : 120
})()
const CONCURRENCIA = 6
const MAX_FEEDS = 80
const MAX_ITEMS = 12000
const UA = 'GeneradorM3U/1.0 (Windows; Node ' + process.version + ')'

const FIXED_FEEDS = [
  { url: 'https://iptv-org.github.io/iptv/countries/cl.m3u', origen: 'iptv-org', grupo: 'TV', cap: 220, confianza: 2 },
  { url: 'https://broadcastatlas.com/official.m3u', origen: 'broadcastatlas', grupo: 'TV', cap: 160, confianza: 2 },
  { url: 'https://iptv-org.github.io/iptv/categories/movies.m3u', origen: 'iptv-org', grupo: 'Películas', cap: 80, confianza: 2 }
]
const QUERIES = [
  'm3u playlist in:name,description pushed:>2025-06-01',
  '"public domain" m3u movies in:name,description,readme',
  'iptv m3u8 playlist in:name,description pushed:>2025-06-01',
  'series m3u public domain in:name,description,readme',
  'free tv m3u latino in:name,description',
  'canales chile m3u in:name,description,readme'
]
const ARCHIVE_JOBS = [
  ['collection:feature_films AND language:(spa OR Spanish)', 'Cine en español'],
  ['collection:feature_films AND year:[2020 TO ' + new Date().getFullYear() + ']', 'Películas'],
  ['collection:classic_tv', 'Series'],
  ['collection:feature_films AND mediatype:movies', 'Películas'],
  ['collection:classic_tv AND language:(spa OR Spanish)', 'Series']
]

const clean = x => String(x ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)
const attr = x => clean(x).replace(/"/g, "'")
const key = x => clean(x).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]/g, '')
const episode = t => {
  const m = clean(t).match(/^(.+?)\s*[-._ ]*s(\d{1,2})e(\d{1,3})\b/i)
  return m ? { name: m[1].trim(), s: +m[2], e: +m[3] } : null
}
const extOf = u => {
  try {
    const m = new URL(u).pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/)
    return m ? m[1] : ''
  } catch { return '' }
}
const normUrl = u => { try { const x = new URL(u); x.hash = ''; return x.href } catch { return u } }

function save(file, data) {
  fs.writeFileSync(file + '.tmp', data)
  fs.renameSync(file + '.tmp', file)
}

async function pool(list, count, work) {
  const todo = list.slice()
  await Promise.all(Array.from({ length: Math.min(count, todo.length) }, async () => {
    while (todo.length) await work(todo.shift())
  }))
}

async function readLimited(res, max) {
  if (!res.body) return Buffer.alloc(0)
  const chunks = []
  let n = 0
  const reader = res.body.getReader()
  try {
    while (n < max) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(Buffer.from(value))
      n += value.length
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  return Buffer.concat(chunks).subarray(0, max)
}

async function request(url, { headers = {}, signal, redirects = 5 } = {}) {
  let u = new URL(url)
  for (let i = 0; i <= redirects; i++) {
    if (!/^https?:$/.test(u.protocol)) throw new Error('Protocolo no permitido')
    const r = await fetch(u.href, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': UA, accept: '*/*', ...headers }
    })
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location')
      if (r.body) await r.body.cancel().catch(() => {})
      if (!loc) throw new Error('Redireccion sin destino')
      u = new URL(loc, u.href)
      continue
    }
    return { r, url: u.href }
  }
  throw new Error('Demasiadas redirecciones')
}

function httpError(status) {
  const e = new Error('HTTP ' + status)
  e.status = status
  return e
}

async function getText(url, timeout = 15000, headers = {}) {
  const signal = AbortSignal.timeout(timeout)
  const { r } = await request(url, { signal, headers })
  if (!r.ok) {
    if (r.body) await r.body.cancel().catch(() => {})
    throw httpError(r.status)
  }
  const ct = (r.headers.get('content-type') || '').toLowerCase()
  if (ct.includes('text/html')) {
    await r.body.cancel().catch(() => {})
    throw new Error('Respuesta HTML')
  }
  const buf = await readLimited(r, 2500000)
  const txt = buf.toString('utf8')
  if (/^\s*<(!doctype|html)/i.test(txt)) throw new Error('Respuesta HTML')
  return txt
}

async function getJson(url, headers = {}, timeout = 18000) {
  return JSON.parse(await getText(url, timeout, { accept: 'application/vnd.github+json, application/json', ...headers }))
}

async function getBytes(url, range, timeout = 14000, max = 512) {
  const signal = AbortSignal.timeout(timeout)
  const headers = range ? { range } : {}
  const { r } = await request(url, { signal, headers })
  if (!r.ok && r.status !== 206) {
    if (r.body) await r.body.cancel().catch(() => {})
    throw httpError(r.status)
  }
  const ct = (r.headers.get('content-type') || '').toLowerCase()
  const body = await readLimited(r, max)
  return { status: r.status, body, ct }
}

function isHtml(body, ct) {
  if (ct.includes('text/html')) return true
  const s = body.subarray(0, 64).toString('utf8').trimStart().toLowerCase()
  return s.startsWith('<!doctype html') || s.startsWith('<html') || s.startsWith('<head') || s.startsWith('<?xml')
}

function firstUri(txt) {
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    return line
  }
  return null
}

function reasonOf(e) {
  if (e && (e.status === 401 || e.status === 403)) return 'requiere_credenciales'
  if (e && (e.status === 404 || e.status === 410)) return 'no_encontrado'
  if (e && e.status === 429) return 'limite'
  if (e && (e.name === 'TimeoutError' || /timeout|abort/i.test(e.message || ''))) return 'tiempo_agotado'
  if (/HTML/i.test(e && e.message || '')) return 'respuesta_html'
  if (/No es HLS|HLS sin|Sin firma|TS inv|EBML|formato/i.test(e && e.message || '')) return 'formato_invalido'
  return 'sin_respuesta'
}

async function validateHls(url, depth = 0) {
  if (depth > 2) throw new Error('HLS demasiado anidado')
  const txt = await getText(url, 15000, { accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*' })
  if (!/^#EXTM3U/.test(txt.trim())) throw new Error('No es HLS')
  if (/#EXT-X-STREAM-INF/i.test(txt)) {
    const variant = firstUri(txt)
    if (!variant) throw new Error('HLS master sin variantes')
    return validateHls(new URL(variant, url).href, depth + 1)
  }
  if (!/#EXT-X-(TARGETDURATION|MEDIA-SEQUENCE|INF|ENDLIST|MAP)/i.test(txt)) throw new Error('HLS sin segmentos')
  const seg = firstUri(txt)
  if (!seg) throw new Error('HLS sin segmento')
  const segUrl = new URL(seg, url).href
  const b = await getBytes(segUrl, 'bytes=0-187', 14000, 377)
  if (!b.body.length || isHtml(b.body, b.ct)) throw new Error('Segmento HTML o vacio')
  return 'hls'
}

async function validateDirect(url, ext) {
  const b = await getBytes(url, 'bytes=0-511', 14000, 512)
  if (b.body.length < 12 || isHtml(b.body, b.ct)) throw new Error('Respuesta HTML o corta')
  const body = b.body
  if (ext === 'ts' || body[0] === 0x47 || body[188] === 0x47) {
    if (body[0] === 0x47 || body[188] === 0x47) return 'ts'
    if (ext === 'ts') throw new Error('TS invalido')
  }
  if (ext === 'webm' || ext === 'mkv') {
    if (body[0] === 0x1a && body[1] === 0x45 && body[2] === 0xdf && body[3] === 0xa3) return ext
    throw new Error('EBML invalido')
  }
  if (body.toString('ascii', 4, 8) === 'ftyp') return 'mp4'
  throw new Error('Sin firma MP4')
}

async function validate(item) {
  const u = item.url
  if (!/^https?:\/\//i.test(u)) throw new Error('Protocolo invalido')
  const ext = extOf(u)
  if (ext === 'm3u8') return validateHls(u)
  const allowed = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ts', ''])
  if (!allowed.has(ext)) throw new Error('Formato no soportado .' + ext)
  return validateDirect(u, ext)
}

function parseM3U(text, baseUrl) {
  const items = []
  let pending = null
  let inspected = 0
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    inspected++
    if (inspected > 8000) break
    const line = raw.trim()
    if (!line) continue
    if (/^#EXTINF/i.test(line)) {
      const comma = line.indexOf(',')
      const head = comma >= 0 ? line.slice(0, comma) : line
      const title = comma >= 0 ? clean(line.slice(comma + 1)) : ''
      const attrs = {}
      const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g
      let m
      while ((m = re.exec(head))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''
      pending = { title, attrs, group: '' }
    } else if (/^#EXTGRP:/i.test(line)) {
      if (pending) pending.group = clean(line.slice(8))
    } else if (line.startsWith('#')) {
      continue
    } else {
      if (!pending) pending = { title: '', attrs: {}, group: '' }
      let url = line
      if (!/^https?:\/\//i.test(url)) {
        if (/^[a-zA-Z]:[\\/]/.test(url) || url.startsWith('/') || url.startsWith('\\\\')) url = path.normalize(url)
        else {
          try { url = new URL(url, baseUrl).href } catch { pending = null; continue }
          if (!/^https?:\/\//i.test(url)) { pending = null; continue }
        }
      }
      let title = pending.title || clean(pending.attrs['tvg-name'])
      if (!title) {
        try { title = clean(decodeURIComponent(new URL(url).pathname.split('/').pop() || '')) } catch { title = '' }
      }
      if (!title) title = url
      items.push({ url, title, attrs: pending.attrs, group: clean(pending.group || pending.attrs['group-title'] || '') })
      pending = null
    }
  }
  return items
}

function groupFor(it, feed) {
  let g = clean(it.group || '').split(';')[0].trim()
  if (g && !/^(undefined|unknown|none|other)$/i.test(g)) return g.slice(0, 60)
  if (episode(it.title)) return 'Series'
  if (feed.grupo) return feed.grupo
  if (/\.m3u8(\?|$)/i.test(it.url)) return 'TV'
  return 'General'
}

function makeItem(it, feed) {
  const a = it.attrs || {}
  const tvg = {
    id: clean(a['tvg-id'] || ''),
    name: clean(a['tvg-name'] || ''),
    logo: /^https?:\/\//i.test(a['tvg-logo'] || '') ? clean(a['tvg-logo']) : ''
  }
  return {
    title: clean(it.title) || tvg.name || 'Sin titulo',
    group: it.groupOverride || groupFor(it, feed),
    tvg,
    url: it.url,
    fuente: feed.url || feed.origen || 'personal',
    first: now,
    ok: 0,
    checked: 0,
    fails: 0,
    motivo: '',
    formato: ''
  }
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(FILES.state, 'utf8'))
    if (!s.items || Array.isArray(s.items)) s.items = {}
    if (!s.feeds || Array.isArray(s.feeds)) s.feeds = {}
    return s
  } catch {
    return { items: {}, feeds: {}, round: 0, total: 0, search: 0, queryIndex: 0, archiveIndex: 0 }
  }
}

function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  try {
    const j = JSON.parse(fs.readFileSync(FILES.secret, 'utf8'))
    return j.githubToken || ''
  } catch { return '' }
}

function addFeed(state, feed) {
  if (state.feeds[feed.url]) return false
  if (Object.keys(state.feeds).length >= MAX_FEEDS) return false
  state.feeds[feed.url] = {
    url: feed.url,
    origen: feed.origen || 'web',
    grupo: feed.grupo || '',
    cap: feed.cap || 60,
    confianza: feed.confianza ?? 0,
    first: now,
    last: 0,
    rondas: 0,
    agregados: 0,
    malas: 0,
    motivo: '',
    retirada: false
  }
  return true
}

async function discoverGitHub(state, errors) {
  if (state.search && now - state.search < 6 * HOUR) return { omitido: true }
  state.search = now
  const token = githubToken()
  const headers = token ? { authorization: 'Bearer ' + token } : {}
  const q = QUERIES[(state.queryIndex || 0) % QUERIES.length]
  state.queryIndex = ((state.queryIndex || 0) + 1) % QUERIES.length
  let added = 0
  let revisados = 0
  try {
    const api = 'https://api.github.com/search/repositories?q=' + encodeURIComponent(q) + '&sort=updated&order=desc&per_page=6'
    const data = await getJson(api, headers)
    const repos = Array.isArray(data.items) ? data.items.slice(0, 5) : []
    for (const repo of repos) {
      if (added >= 15) break
      revisados++
      try {
        const tree = await getJson('https://api.github.com/repos/' + repo.full_name + '/git/trees/' + encodeURIComponent(repo.default_branch || 'main') + '?recursive=1', headers)
        const files = (tree.tree || [])
          .filter(f => f.type === 'blob' && /\.m3u8?$/i.test(f.path) && !/(^|\/)(node_modules|\.git|test|tests)\//i.test(f.path) && (!f.size || f.size < 2000000))
          .slice(0, 3)
        for (const f of files) {
          const raw = 'https://raw.githubusercontent.com/' + repo.full_name + '/' + (repo.default_branch || 'main') + '/' + f.path.split('/').map(encodeURIComponent).join('/')
          let grupo = 'TV'
          const p = f.path.toLowerCase()
          if (/serie|series|tvshow/.test(p)) grupo = 'Series'
          else if (/movie|film|pelicula|cine|vod/.test(p)) grupo = 'Películas'
          else if (!/live|tv|channel|canal|iptv/.test(p) && /publicdomain|public.domain/.test((repo.name + ' ' + repo.description + ' ' + p).toLowerCase())) grupo = 'Películas'
          if (addFeed(state, { url: raw, origen: 'github:' + repo.full_name, grupo, cap: 60, confianza: 0 })) added++
        }
      } catch (e) {
        if (e && (e.status === 403 || e.status === 429)) { errors.push('GitHub limite en arbol de ' + repo.full_name); break }
        errors.push('GitHub arbol: ' + repo.full_name)
      }
    }
    state.github = { ok: true, consulta: q, repos: revisados, nuevos: added, fecha: now, token: !!token }
    return { ok: true, consulta: q, repos: revisados, nuevos: added }
  } catch (e) {
    const lim = e && (e.status === 403 || e.status === 429)
    state.github = { ok: false, consulta: q, error: lim ? 'limite_api' : clean(e.message), fecha: now, token: !!token }
    errors.push('GitHub busqueda: ' + (lim ? 'limite de API' : e.message))
    return { ok: false, error: lim ? 'limite_api' : clean(e.message) }
  }
}

function loadExtraFeeds(state) {
  let n = 0
  try {
    for (const raw of fs.readFileSync(FILES.extra, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      let grupo = 'Personal'
      let url = line
      if (line.includes('|')) { const p = line.split('|'); grupo = clean(p[0]) || 'Personal'; url = p.slice(1).join('|').trim() }
      if (!/^https?:\/\//i.test(url)) continue
      if (addFeed(state, { url, origen: 'personal', grupo, cap: 100, confianza: 1 })) n++
    }
  } catch {}
  return n
}

async function processFeed(feed, items) {
  feed.last = now
  feed.rondas = (feed.rondas || 0) + 1
  if (items && Object.keys(items).length >= MAX_ITEMS) { feed.error = 'tope de items'; return }
  let txt
  try {
    txt = await getText(feed.url, 18000, { accept: 'text/plain, application/x-mpegURL, */*' })
  } catch (e) {
    feed.motivo = reasonOf(e)
    feed.error = clean(e.message)
    return
  }
  const first = txt.trimStart().split(/\r?\n/, 1)[0] || ''
  if (!/^#EXTM3U/i.test(first)) {
    feed.motivo = 'sin_cabecera'
    feed.error = 'Sin cabecera #EXTM3U'
    return
  }
  let parsed
  try { parsed = parseM3U(txt, feed.url) } catch { feed.error = 'Error de parseo'; return }
  feed.error = ''
  feed.motivo = ''
  const cap = feed.cap || 60
  let added = 0
  for (const it of parsed) {
    if (added >= cap) break
    if (!/^https?:\/\//i.test(it.url) || items[it.url]) continue
    if (items && Object.keys(items).length >= MAX_ITEMS) break
    items[it.url] = makeItem(it, feed)
    added++
  }
  feed.agregados = (feed.agregados || 0) + added
}

function archiveTitle(d, meta, id, group) {
  let t = clean(d.title).replaceAll('_', ' ')
  const m = id.match(/^([a-z0-9_]+)_Ep(\d+)_(.*)$/i)
  if (m && group === 'Series') t = (m[1] + ' - Ep' + m[2] + ' ' + m[3]).replaceAll('_', ' ')
  else if (/^s\d+e\d+/i.test(t) && /beverly.?hillbillies/i.test(JSON.stringify(meta.metadata || {}).toLowerCase())) t = 'The Beverly Hillbillies - ' + t
  return clean(t)
}

async function ingestArchive(state, items, errors) {
  const job = ARCHIVE_JOBS[(state.archiveIndex || 0) % ARCHIVE_JOBS.length]
  state.archiveIndex = ((state.archiveIndex || 0) + 1) % ARCHIVE_JOBS.length
  const [query, group] = job
  const search = 'https://archive.org/advancedsearch.php?' + new URLSearchParams({
    q: query + ' AND mediatype:movies AND licenseurl:(*creativecommons.org*) AND format:"MPEG4"',
    'fl[]': 'identifier,title,licenseurl',
    'sort[]': 'addeddate desc',
    rows: '6',
    page: String(1 + ((state.round || 0) % 3)),
    output: 'json'
  })
  let docs
  try {
    const data = await getJson(search)
    docs = (data.response && data.response.docs) || []
  } catch (e) {
    errors.push('Archive busqueda: ' + e.message)
    return 0
  }
  let added = 0
  for (const d of docs.slice(0, 5)) {
    if (!d.identifier || !/^[\w.-]+$/.test(d.identifier)) continue
    if (!/^https?:\/\/creativecommons\.org\/(licenses|publicdomain)\//.test(d.licenseurl || '')) continue
    const root = 'https://archive.org/download/' + d.identifier + '/'
    if (Object.keys(items).some(u => u.startsWith(root))) continue
    try {
      const meta = await getJson('https://archive.org/metadata/' + d.identifier)
      const files = (meta.files || []).filter(f => /\.mp4$/i.test(f.name) && !f.private && +f.size > 5000000)
      const file = files.sort((a, b) => (+b.size) - (+a.size))[0]
      if (!file) continue
      const url = root + file.name.split('/').map(encodeURIComponent).join('/')
      if (items[url]) continue
      const title = archiveTitle(d, meta, d.identifier, group) || d.identifier
      const item = makeItem({ url, title, attrs: {}, group: '', groupOverride: group }, { url: 'https://archive.org', origen: 'archive', grupo: group })
      item.group = group
      items[url] = item
      added++
    } catch (e) {
      errors.push('Archive metadatos: ' + d.identifier)
    }
  }
  return added
}

function publish(live, state, report) {
  const sorted = live.slice().sort((a, b) => a.group.localeCompare(b.group, 'es') || b.first - a.first || a.title.localeCompare(b.title, 'es', { numeric: true }))
  const lines = ['#EXTM3U']
  for (const x of sorted) {
    const attrs = []
    if (x.tvg && x.tvg.id) attrs.push('tvg-id="' + attr(x.tvg.id) + '"')
    if (x.tvg && x.tvg.name) attrs.push('tvg-name="' + attr(x.tvg.name) + '"')
    if (x.tvg && x.tvg.logo) attrs.push('tvg-logo="' + attr(x.tvg.logo) + '"')
    attrs.push('group-title="' + attr(x.group || 'General') + '"')
    const title = attr(x.title || 'Sin titulo')
    lines.push('#EXTINF:-1 ' + attrs.join(' ') + ',' + title)
    lines.push(x.url)
  }
  const content = lines.join('\r\n') + '\r\n'
  const ok = live.length > 0 && live.length >= 0.6 * (state.total || 0)
  if (ok) {
    if (fs.existsSync(FILES.out)) save(FILES.prev, fs.readFileSync(FILES.out))
    save(FILES.out, content)
    state.total = live.length
  }
  report.publicacion = ok ? 'actualizada' : 'conservada'
  return ok
}

async function run() {
  const t0 = Date.now()
  const state = loadState()
  const items = state.items
  const errors = []
  const startRound = now

  for (const f of FIXED_FEEDS) addFeed(state, { ...f, origen: f.origen, confianza: 2 })
  const personales = loadExtraFeeds(state)
  const github = await discoverGitHub(state, errors)
  const archiveAdded = await ingestArchive(state, items, errors)

  const activeFeeds = Object.values(state.feeds).filter(f => !f.retirada)
  activeFeeds.sort((a, b) => (a.last || 0) - (b.last || 0))
  const feedsRonda = activeFeeds.slice(0, 10)
  await pool(feedsRonda, 3, async f => { await processFeed(f, items) })

  let due = Object.values(items)
    .filter(x => (x.fails || 0) < 8)
    .filter(x => {
      if (!x.checked) return true
      if (x.fails) return now - x.checked >= Math.min(24, Math.pow(2, x.fails - 1)) * HOUR
      if (x.ok) return now - x.checked >= 6 * HOUR
      return true
    })
    .sort((a, b) => (a.checked || 0) - (b.checked || 0))
    .slice(0, MAX_VALIDAR)

  const roundReasons = {}
  let checked = 0
  await pool(due, CONCURRENCIA, async it => {
    it.checked = now
    checked++
    try {
      it.formato = await validate(it)
      it.ok = now
      it.fails = 0
      it.motivo = ''
    } catch (e) {
      it.fails = (it.fails || 0) + 1
      it.motivo = reasonOf(e)
      roundReasons[it.motivo] = (roundReasons[it.motivo] || 0) + 1
    }
  })

  // Reputacion por fuente: retirar fuentes nuevas que rinden muy poco.
  for (const f of Object.values(state.feeds)) {
    if (f.retirada) continue
    if (f.confianza >= 2) continue
    const own = Object.values(items).filter(x => x.fuente === f.url && x.checked > 0)
    f.probados = own.length
    f.validos = own.filter(x => x.ok > 0).length
    if (f.probados >= 15) {
      if (f.validos / f.probados < 0.15) f.malas = (f.malas || 0) + 1
      else f.malas = 0
      if ((f.malas || 0) >= 2) f.retirada = true
    }
  }

  const live = []
  const seen = new Set()
  for (const x of Object.values(items)) {
    if (!x.ok || (x.fails || 0) >= 3 || now - x.ok > 72 * HOUR) continue
    const k = normUrl(x.url)
    if (seen.has(k)) continue
    seen.add(k)
    live.push(x)
  }

  state.round = (state.round || 0) + 1
  const report = {
    fecha: new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' }),
    ronda: state.round,
    duracionSeg: Math.round((Date.now() - t0) / 1000),
    fuentes: {
      total: Object.keys(state.feeds).length,
      activas: Object.values(state.feeds).filter(f => !f.retirada).length,
      procesadas: feedsRonda.length,
      personales,
      retiradas: Object.values(state.feeds).filter(f => f.retirada).map(f => f.origen)
    },
    github,
    candidatos: Object.keys(items).length,
    pendientes: Object.values(items).filter(x => !x.checked).length,
    comprobados: checked,
    validos: live.length,
    nuevos: live.filter(x => x.first >= startRound).length,
    archivadosNuevos: archiveAdded,
    porGrupo: Object.fromEntries([...new Set(live.map(x => x.group))].map(g => [g, live.filter(x => x.group === g).length])),
    formatos: Object.fromEntries([...new Set(live.map(x => x.formato))].map(f => [f, live.filter(x => x.formato === f).length])),
    rechazosRonda: roundReasons,
    errores: errors.slice(0, 40)
  }

  const ok = publish(live, state, report)
  save(FILES.state, JSON.stringify(state))
  save(FILES.report, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ronda: report.ronda, candidatos: report.candidatos, comprobados: report.comprobados, validos: report.validos, publicacion: report.publicacion, porGrupo: report.porGrupo, rechazos: report.rechazosRonda }).slice(0, 700))
  if (!ok) console.error('Aviso: lista conservada por baja de validos')
}

run().catch(e => {
  console.error('Error fatal: ' + e.message)
  try { save(FILES.report, JSON.stringify({ fecha: new Date().toISOString(), error: e.message }, null, 2)) } catch {}
  process.exitCode = 1
})
