'use strict'
const assert=require('node:assert/strict')
const audio=require('./audio-archivo.js')
const unir=(...partes)=>Buffer.concat(partes)
function ebml(id,b) {
  return unir(Buffer.from(id,'hex'),Buffer.from([128+b.length]),b)
}
function pista(idioma,activa){
  return ebml('ae',unir(ebml('83',Buffer.from([2])),ebml('22b59c',Buffer.from(idioma)),ebml('88',Buffer.from([activa]))))
}
const mkv=unir(ebml('1a45dfa3',Buffer.alloc(0)),ebml('18538067',ebml('1654ae6b',unir(pista('spa',1),pista('eng',0)))))
function modificar(b,pista){
  const copia=Buffer.from(b)
  for(const {pos,valor} of pista.parches)copia[pos]=valor
  return copia
}
const m=audio.mkv(mkv)
assert.deepEqual(m.map(p=>p.lang),['spa','eng'])
assert.deepEqual(audio.mkv(modificar(mkv,m[1])).map(p=>[p.lang,p.activa]),[['eng',true]])
function caja(id,...datos) {
  const b=unir(Buffer.alloc(4),Buffer.from(id),...datos)
  b.writeUInt32BE(b.length)
  return b
}
function track(idioma){
  const md=Buffer.alloc(24)
  md.writeUInt16BE([...idioma].reduce((v,c)=>32*v+c.charCodeAt(0)-96,0),20)
  return caja('trak',caja('tkhd',Buffer.alloc(4)),caja('mdia',caja('mdhd',md),caja('hdlr',Buffer.alloc(8),Buffer.from('soun'))))
}
const moov=caja('moov',track('spa'),track('eng'))
const mdat=caja('mdat',Buffer.alloc(70000))
async function probar(){
  const original=global.fetch
  try {
    for(const archivo of [unir(moov,mdat),unir(mdat,moov)]){
      global.fetch=async (url,opt)=>{
        const [i,fin]=opt.headers.Range.match(/\d+/g).map(Number)
        const j=Math.min(fin,archivo.length-1)
        return new Response(archivo.subarray(i,j+1),{status:206,headers:{'Content-Range':'bytes '+i+'-'+j+'/'+archivo.length}})
      }
      const pistas=await audio.inspeccionar('https://example.invalid/demo.mp4')
      assert.deepEqual(pistas.map(p=>p.lang),['spa','eng'])
      const copia=modificar(archivo,pistas[1])
      assert.deepEqual(audio.mp4(copia).map(p=>[p.lang,p.activa]),[['eng',true]])
      assert.equal(copia.length,archivo.length)
    }
    global.fetch=async()=>new Response('sin rangos')
    await assert.rejects(audio.inspeccionar('https://example.invalid/demo.mp4'))
  }finally{global.fetch=original}
  console.log('OK: MKV y MP4, pistas, offsets, índice al final y servidor sin rangos')
}
probar().catch(e=>{console.error(e);process.exitCode=1})
