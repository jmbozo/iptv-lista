const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync('index.html','utf8')
const events={},timers=[],intervals=[],reports=[],storage={}
const video={addEventListener:(k,f)=>events[k]=f,pause(){this.paused=true},removeAttribute(){},load(){},currentTime:0,readyState:3}
const x={u:'https://example.invalid/a',t:'Test',f:'ts'}
const c={$:()=>new EventTarget(),audioUI:{limpiar(){}},video,ultimo:x,actual:x,candidatos:[x.u],candIdx:0,pass:0,gen:0,hls:null,mp:null,cambiando:false,silenciadoAuto:false,
localStorage:{getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v},estado(){},reportar:(x,ok)=>reports.push(ok),espejoActual:()=>x.u,
typeOf:()=>'vivo',setTimeout:f=>timers.push(f),clearTimeout(){},setInterval:f=>intervals.push(f)}
vm.runInNewContext(html.slice(html.indexOf('var vig=null'),html.indexOf('function mover(delta)')),c)
let starts=0
c.arrancar=()=>{starts++;c.cambiando=false}
events.playing()
video.currentTime=3
events.timeupdate()
assert.equal(reports.length,0)
video.videoWidth=1280;video.videoHeight=720
events.timeupdate();events.timeupdate()
assert.deepEqual(reports,[true])
assert.equal(c.rutaGuardada(x.u),x.u)
c.siguienteCandidato()
assert.equal(c.rutaGuardada(x.u),null)
c.limpiar();c.actual=null
timers.forEach(f=>f())
assert.equal(starts,0)
c.actual=x;c.cambiando=false;c.candidatos.push('https://example.invalid/b')
video.paused=false;video.currentTime=0
events.playing();c.vigCambio=Date.now()-12000
intervals.forEach(f=>f())
assert.equal(starts,1)
assert.equal(c.candIdx,1)
assert.deepEqual(reports,[true,false])
console.log('OK: imagen, ruta, cierre y corte en segundo cero')
