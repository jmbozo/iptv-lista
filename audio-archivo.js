'use strict'
// Solo se inspecciona el índice. Los parches conservan tamaños y offsets de búsqueda.
const AudioArchivo = (() => {
  const texto = new TextDecoder()
  function numero(b, i, n) {
    if (n < 1 || n > 8 || i+n > b.length) throw Error('Índice incompleto')
    let v=0
    for(let k=0;k<n;k++) v=v*256+b[i+k]
    return v
  }
  function ebml(b, ini, fin) {
    function ancho(i) {
      const n=Math.clz32(b[i])-23
      if(n>8) throw Error('Longitud EBML inválida')
      return n
    }
    const nodos=[]
    for(let i=ini;i<fin;) {
      const n=ancho(i), id=numero(b,i,n), j=i+n, m=ancho(j)
      const largo=(b[j] & (255>>m))*256**(m-1)+(m>1?numero(b,j+1,m-1):0), pos=j+m
      if(id===0x18538067 && !ini) return ebml(b,pos,Math.min(fin,pos+largo))
      if(id===0x1f43b675 || pos+largo>fin) break
      nodos.push({id,i,pos,fin:pos+largo})
      if(id===0x1654ae6b) break
      i=pos+largo
    }
    return nodos
  }
  function mkv(b) {
    const tracks=ebml(b,0,b.length).find(x=>x.id===0x1654ae6b)
    if(!tracks) return []
    const hijos=ebml(b,tracks.pos,tracks.fin), audios=[]
    for(const tr of hijos.filter(x=>x.id===0xae)) {
      const campos=ebml(b,tr.pos,tr.fin)
      const campo=id=>campos.find(x=>x.id===id)
      const integer=id=>{const x=campo(id);return x && numero(b,x.pos,x.fin-x.pos)}
      const cadena=id=>{const x=campo(id);return x ? texto.decode(b.subarray(x.pos,x.fin)).replace(/\0/g,'').slice(0,70):''}
      if(integer(0x83)!==2) continue
      audios.push({lang:cadena(0x22b59d)||cadena(0x22b59c),name:cadena(0x536e),codec:cadena(0x86),
        // Mantener el número de cada pista para que los bloques sigan siendo
        // localizables al adelantar. Las demás se tratan como metadatos.
        activa:integer(0x88)!==0,
        activar:campo(0x88)?[{pos:campo(0x88).fin-1,valor:1}]:[],
        cambios:[{pos:campo(0x83).fin-1,valor:0x21}]})
    }
    const crc=hijos.filter(x=>x.id===0xbf).map(x=>({pos:x.i,valor:0xec}))
    return conParches(audios,crc)
  }
  function conParches(pistas,extra) {
    if(pistas.length>32)return []
    return pistas.map(({lang,name,codec,activa,activar=[]},i)=>({lang,name,codec,activa,
      parches:extra.concat(activar,pistas.flatMap((p,j)=>i===j?[]:p.cambios))}))
  }
  function cajas(b,ini,fin) {
    const lista=[]
    for(let i=ini;i+8<=fin;) {
      const tipo=texto.decode(b.subarray(i+4,i+8))
      let n=numero(b,i,4), pos=i+8
      if(n===1){n=numero(b,i+8,8);pos+=8}
      if(n===0)n=fin-i
      if(n<pos-i || !Number.isSafeInteger(n))break
      lista.push({i,pos,fin:i+n,tipo})
      i+=n
    }
    return lista
  }
  function mp4(b,offset=0) {
    const moov=cajas(b,0,b.length).find(c=>c.tipo==='moov')
    if(!moov || moov.fin>b.length)return []
    const hijo=(c,tipo)=>c&&cajas(b,c.pos,c.fin).find(x=>x.tipo===tipo)
    const audios=[]
    for(const tr of cajas(b,moov.pos,moov.fin).filter(c=>c.tipo==='trak')){
      const mdia=hijo(tr,'mdia'), h=hijo(mdia,'hdlr'), m=hijo(mdia,'mdhd')
      if(!h || !m || texto.decode(b.subarray(h.pos+8,h.pos+12))!=='soun')continue
      const packed=numero(b,m.pos+(b[m.pos]===1?32:20),2)
      const lang=[10,5,0].map(n=>String.fromCharCode(96+((packed>>n)&31))).join('')
      const tk=hijo(tr,'tkhd')
      audios.push({lang,activar:tk?[{pos:offset+tk.pos+3,valor:b[tk.pos+3]|1}]:[],activa:!!(tk && (b[tk.pos+3]&1)),cambios:
        Array.from('free',(letra,i)=>({pos:offset+tr.i+4+i,valor:letra.charCodeAt(0)}))})
    }
    return conParches(audios,[])
  }
  async function inspeccionar(url,signal) {
    const limite=4*1024*1024
    async function leer(inicio,n) {
      const r=await fetch(url,{headers:{Range:'bytes='+inicio+'-'+(inicio+n-1)},credentials:'omit',signal})
      const rango=/^bytes (\d+)-(\d+)\/(\d+)$/i.exec(r.headers.get('content-range')||'')
      if(r.status!==206 || !rango || +rango[1]!==inicio || +rango[2]>=inicio+n){
        await r.body?.cancel()
        throw Error('No se pudo leer el índice')
      }
      const b=new Uint8Array(+rango[2]-inicio+1)
      const reader=r.body.getReader()
      let escritos=0
      while(true){
        const {done,value}=await reader.read()
        if(done)break
        if(escritos+value.length>b.length){await reader.cancel();throw Error('Rango excesivo')}
        b.set(value,escritos)
        escritos+=value.length
      }
      if(escritos!==b.length)throw Error('Rango incompleto')
      return {b,total:+rango[3]}
    }
    const {b,total}=await leer(0,65536)
    if(numero(b,0,4)===0x1a45dfa3)return mkv(b)
    let inicio=0,bloque=b
    for(let i=0;i<4 && inicio<total;i++){
      const lista=cajas(bloque,0,bloque.length)
      const moov=lista.find(c=>c.tipo==='moov')
      if(moov){
        const tam=moov.fin-moov.i
        if(tam>limite)return []
        if(moov.fin<=bloque.length)return mp4(bloque,inicio)
        const pos=inicio+moov.i
        return mp4((await leer(pos,tam)).b,pos)
      }
      if(!lista.length)break
      inicio+=lista[lista.length-1].fin
      if(inicio>=total)break
      bloque=(await leer(inicio,65536)).b
    }
    return []
  }
  return {mkv,mp4,inspeccionar}
})()
if(typeof module!=='undefined')module.exports=AudioArchivo

// El trabajador solo recibe la ruta mientras esta pestaña reproduce la pista seleccionada.
if(typeof window!=='undefined'){
  let actual=null
  const servicio=navigator.serviceWorker
  servicio?.addEventListener('message',e=>{
    if(e.data?.tipo!=='fuente-audio'||!e.ports[0])return
    e.ports[0].postMessage(actual && e.data.id===actual.id?actual:null)
  })
  AudioArchivo.abrir=async function(rutas,signal){
    if(!servicio)throw Error('Sin soporte de streaming')
    let pistas=[],url
    for(const ruta of new Set(rutas)){
      if(signal.aborted)return null
      try{
        pistas=await AudioArchivo.inspeccionar(ruta,signal)
        url=ruta
        break
      }catch{/* Otra ruta configurada para el mismo archivo puede admitir rangos. */}
    }
    if(pistas.length<2||signal.aborted)return null
    const reg=await servicio.register('./audio-archivo-sw.js',{scope:'./'})
    await servicio.ready
    if(!servicio.controller){
      await new Promise(resolve=>{
        const timer=setTimeout(fin,3000)
        function fin(){clearTimeout(timer);servicio.removeEventListener('controllerchange',fin);resolve()}
        servicio.addEventListener('controllerchange',fin)
        if(servicio.controller)fin()
      })
    }
    if(!servicio.controller || servicio.controller.scriptURL!==reg.active?.scriptURL || signal.aborted)return null
    const tipo=pistas[0].codec?'video/x-matroska':'video/mp4'
    let seleccion
    signal.addEventListener('abort',()=>{if(actual===seleccion)actual=null},{once:true})
    return {pistas,seleccionar(i){
      if(signal.aborted||!pistas[i])throw Error('Pista no disponible')
      seleccion=actual={id:crypto.randomUUID(),url,parches:pistas[i].parches,tipo}
      return new URL('audio-local/'+actual.id,reg.scope).href
    }}
  }
}
