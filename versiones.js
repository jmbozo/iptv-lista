'use strict'
// El navegador y el generador deben reconocer las mismas ediciones.
const Versiones = (() => {
  const limpiar = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  const etiquetas = {
    lat:'Español latino', es:'Castellano', spa:'Español', en:'Inglés',
    pt:'Portugués', ja:'Japonés', fr:'Francés', sub:'Subtitulada', original:'Original',
    nd:'Idioma sin indicar'
  }
  const orden = Object.keys(etiquetas)
  const reglas = [
    ['sub', /^(?:(?:english|spanish|jpn|eng|espanol|latino) )?sub(?:s|titulad[ao]s?)?(?: (?:espanol|latino|esp|ingles))?$/],
    ['lat', /^(?:espanol |spanish )?(?:latino|latam|latinoamericano|lat|es 419|es mx)$/],
    ['es', /^(?:castellano|es es|espanol de espana)$/],
    ['spa', /^(?:espanol|spanish|spa|esp)$/],
    ['en', /^(?:ingles|english|eng|en us)$/],
    ['pt', /^(?:portugues|pt br)$/], ['ja', /^(?:japones|jpn)$/], ['fr', /^frances$/],
    ['original', /^(?:version original|v o|vo)$/]
  ]
  function idioma(s) {
    const marca = limpiar(s).replace(/[._-]+/g,' ').trim().replace(/^(?:audio|dob|doblad[ao] en|en) /,'').replace(/ dub$/,'')
    return reglas.find(([,re]) => re.test(marca))?.[0]
  }
  function analizar(x) {
    const origen = String(x.t || '').normalize('NFC').trim().replace(/\.(?:mp4|mkv|webm|mov|m4v)$/i,'')
    const cap = origen.match(/\b(?:s(\d{1,2})\s*e(\d{1,3})|(\d{1,2})x(\d{1,3})|t(\d{1,2})\s*e(\d{1,3}))\b/i)
    const serie = !!cap || /series?\b/i.test(x.g) || /\b(?:cap[ií]tulo|episodio|cap\.?)\s*\d+/i.test(origen)
    const anio = origen.match(/(?:^|[\s[(])((?:19|20)\d\d)(?=[\s)\]]|$)/)
    const y = Number(x.y) || Number(anio?.[1]) || 0
    if (!serie && !/^(mp4|mkv|webm|mov|m4v)$/i.test(x.f) &&
        !(/pel[ií]cula|movie|film|cine/i.test(x.g) && y)) return null
    let id = '', sub = false
    function marcar(valor) {
      const codigo = idioma(valor)
      if (codigo==='sub') sub=true
      else if (codigo && (!id || id==='spa')) id=codigo
      return codigo
    }
    let titulo = origen.replace(/\(([^()]*)\)|\[([^\]]*)\]/g,(m,a,b)=>marcar(a||b)?' ':m)
      .replace(/\b(?:1080p|720p|480p|360p|2160p|4k|hd|fhd|uhd)\b/gi,' ').trim()
    // Solo sufijos explícitos. No interpretar nombres como "Johnny English".
    const final = titulo.match(/(?:\s+|\s*[-|:]\s*)((?:audio |doblad[ao] en |en )?(?:espa[nñ]ol latino|latino|latam|castellano|ingl[eé]s|espa[nñ]ol|subtitulad[ao]|sub|version original|audio inglés))\s*$/i)
    if (final && marcar(final[1])) titulo=titulo.slice(0,final.index)
    if (!id && !sub && x.audio) marcar(x.audio)
    if (!id && !sub) {
      const g = limpiar(x.g)
      if (/\b(?:latino|latam)\b/.test(g)) id='lat'
      else if (/\bcastellano\b/.test(g)) id='es'
      else if (/\b(?:audio ingles|ingles|english)\b/.test(g)) id='en'
      else if (/\bsubtitulad[ao]s?\b/.test(g)) sub=true
    }
    if (!id) id = sub?'sub':'nd'
    const etiqueta=etiquetas[id]+(sub&&id!=='sub'?' · Subtitulada':'')
    titulo=titulo.replace(/\s+/g,' ').replace(/[\s|:–-]+$/,'').trim() || origen
    const episodio=cap?'S'+Number(cap[1]||cap[3]||cap[5])+'E'+Number(cap[2]||cap[4]||cap[6]):''
    let base=limpiar(titulo)
    if (cap) base=base.replace(limpiar(cap[0]),' ')
    if (y) base=base.replace(new RegExp('\\b'+y+'\\b'),' ')
    base=base.replace(/[^a-z0-9]+/g,' ').trim()
    // Un año distinto o una temporada desconocida impiden mezclar versiones.
    const clave=base && (serie?episodio:y) ? JSON.stringify([base,y,episodio]) : ''
    return {clave,id,etiqueta,titulo,prioridad:orden.indexOf(id)}
  }
  function respaldo(x) {
    const d=analizar(x)
    return d ? JSON.stringify([d.clave || limpiar(x.t), d.etiqueta, x.f]) : ''
  }
  function agrupar(datos) {
    const grupos=new Map(),salida=[]
    for(const x of datos){
      const d=analizar(x)
      if(!d?.clave){salida.push(x);continue}
      if(!grupos.has(d.clave)) grupos.set(d.clave,[])
      grupos.get(d.clave).push({x,d})
    }
    for(const grupo of grupos.values()){
      grupo.sort((a,b)=>a.d.prioridad-b.d.prioridad)
      const opciones=[...new Set(grupo.map(({d})=>d.etiqueta))]
      if(opciones.length<2){salida.push(...grupo.map(o=>o.x));continue}
      const versiones=opciones.map(etiqueta=>{
        const {x,d}=grupo.find(o=>o.d.etiqueta===etiqueta)
        return {...x,etiqueta,idAudio:d.id}
      })
      const idiomas=new Set(versiones.map(o=>o.idAudio).filter(c=>!['nd','sub','original'].includes(c)))
      if(idiomas.has('lat')||idiomas.has('es'))idiomas.delete('spa')
      salida.push({...versiones[0],t:grupo[0].d.titulo,versiones,multi:idiomas.size>1})
    }
    return salida
  }
  return {analizar,respaldo,agrupar}
})()
if(typeof module!=='undefined')module.exports=Versiones
