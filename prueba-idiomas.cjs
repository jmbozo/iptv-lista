const fs = require('node:fs')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const html = fs.readFileSync(__dirname + '/index.html','utf8')
const fragment = html.slice(html.indexOf('function selectorAudio('), html.indexOf('var audioUI='))
const selectorAudio = vm.runInNewContext('('+fragment.trim()+')', {document:{createElement:()=>({})}})
const video = new EventTarget()
const menu = Object.assign(new EventTarget(),{
  opciones:[],replaceChildren(){this.opciones=[]}, appendChild(op){this.opciones.push(op.textContent)}
})
const caja = {classList:{toggle(k,v){assert.equal(k,'hidden');caja.oculta=v}}}
const ui = selectorAudio(video,caja,menu,assert.fail)
const h = Object.assign(new EventEmitter(), {audioTrack:0,audioTracks:[]})
const events = {AUDIO_TRACKS_UPDATED:'tracks',AUDIO_TRACK_SWITCHED:'switched',MANIFEST_PARSED:'manifest'}
ui.conectar(h,events)
assert(!caja.oculta && menu.disabled)
assert.deepEqual(menu.opciones,['Buscando pistas…'])
video.readyState=1
video.dispatchEvent(new Event('loadedmetadata'))
assert.deepEqual(menu.opciones,['Sin pistas alternativas'])
h.audioTracks = [{lang:'es',name:'Latino'}]
h.emit('manifest')
assert(!caja.oculta && menu.disabled)
assert.deepEqual(menu.opciones,['Español · Latino · única pista'])
h.audioTracks.push({lang:'en',name:'Original'})
h.emit('tracks')
assert(!caja.oculta && !menu.disabled)
assert.deepEqual(menu.opciones,['Español · Latino','Inglés · Original'])
menu.selectedIndex=1
menu.dispatchEvent(new Event('change'))
assert.equal(h.audioTrack,1)
h.audioTrack=0
h.emit('switched')
assert.equal(menu.selectedIndex,0)
video.audioTracks = Object.assign(new EventTarget(),{length:2,0:{language:'es',enabled:true},1:{language:'es',enabled:false}})
ui.conectar()
assert.equal(h.listenerCount('tracks'),0)
assert.deepEqual(menu.opciones,['Español (1)','Español (2)'])
menu.selectedIndex=1
menu.dispatchEvent(new Event('change'))
assert(!video.audioTracks[0].enabled && video.audioTracks[1].enabled)
video.audioTracks.length=1
video.audioTracks.dispatchEvent(new Event('removetrack'))
assert(!caja.oculta && menu.disabled)
ui.limpiar()
video.audioTracks.length=2
video.audioTracks.dispatchEvent(new Event('addtrack'))
assert(caja.oculta)
h.audioTracks=[{lang:'en'},{lang:'es-419'}]
h.audioTrack=0
ui.conectar(h,events)
assert.equal(h.audioTrack,1)
menu.selectedIndex=0
menu.dispatchEvent(new Event('change'))
h.emit('tracks')
assert.equal(h.audioTrack,0)
delete video.audioTracks
ui.conectar()
assert(!caja.oculta && menu.disabled)
assert.deepEqual(menu.opciones,['Sin selector en este navegador'])
console.log('OK: HLS, audio nativo, cambios de fuente y pistas únicas')
