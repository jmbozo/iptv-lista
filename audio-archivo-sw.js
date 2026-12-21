'use strict'
// Solo las peticiones de vídeo creadas por el selector. Sin caché ni URLs persistentes.
const prefijo=new URL('./audio-local/',self.location.href).href
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
  if(e.request.method==='GET' && e.request.destination==='video' && e.request.url.startsWith(prefijo)){
    e.respondWith(servir(e).catch(()=>Response.error()))
  }
})
async function servir(e){
  const cliente=await self.clients.get(e.clientId)
  if(!cliente || !cliente.url.startsWith(self.registration.scope))return Response.error()
  const canal=new MessageChannel()
  const datos=await new Promise(resolve=>{
    const reloj=setTimeout(()=>resolve(null),3000)
    canal.port1.onmessage=ev=>{clearTimeout(reloj);resolve(ev.data)}
    cliente.postMessage({tipo:'fuente-audio',id:e.request.url.slice(prefijo.length)},[canal.port2])
  })
  canal.port1.close()
  if(!datos || !/^https:\/\//.test(datos.url) && !datos.url.startsWith(self.registration.scope))return Response.error()
  const rango=e.request.headers.get('range')||'bytes=0-'
  const r=await fetch(datos.url,{headers:{Range:rango},credentials:'omit',signal:e.request.signal})
  const cr=r.headers.get('content-range'), m=/^bytes (\d+)-(\d+)\/(\d+)$/i.exec(cr)
  if(!m||r.status!==206){await r.body?.cancel();return Response.error()}
  let pos=Number(m[1])
  const parches=datos.parches.filter(p=>p.pos>=pos && p.pos<=Number(m[2]))
  const flujo=parches.length?r.body.pipeThrough(new TransformStream({
    transform(bytes,controller){
      for(const p of parches)if(p.pos>=pos&&p.pos<pos+bytes.length)bytes[p.pos-pos]=p.valor
      pos+=bytes.length
      controller.enqueue(bytes)
    }
  })):r.body
  return new Response(flujo,{status:206,headers:{
    'Content-Type':datos.tipo,'Content-Range':cr,'Content-Length':String(Number(m[2])-Number(m[1])+1),
    'Accept-Ranges':'bytes','Cache-Control':'no-store'
  }})
}
