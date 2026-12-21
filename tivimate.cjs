// Lista M3U ordenada para TiviMate: grupos limpios y en orden, canales premium primero y guia EPG.
// Las reglas de clasificacion (BLOQUE COPIADO) son las mismas que usa la pagina (index.html); si se cambian alli, volver a copiarlas.
'use strict'
const fs = require('node:fs')
const ANIO = new Date().getFullYear()
// ---- BLOQUE COPIADO DE index.html ----
var norm=function(t){return String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')};
// Piezas que viven en listas de peliculas pero no lo son: detras de camaras, entrevistas, reportajes, clases, videos de bienestar.
var RE_NO_PELI=/\b(making of|the making of|detras de camaras|detrás de cámaras|behind the scenes|entrevista a|seguimiento al|tutorial|clase magistral|relaja tu mente|sermon|sermón|prédica|predica)\b/i;
function typeOf(x){
 var g=String(x.g||''),t=String(x.t||''),vivoFmt=(x.f==='hls'||x.f==='ts');
 var episodio=/s\d{1,2}\s*e\d{1,3}/i.test(t)||/\bcap(\.|itulo|ítulo)?\s*\d+\b/i.test(t)||/\b(?!24x7\b)\d{1,2}x\d{1,2}\b/i.test(t)||/\b(episodio|episode|capitulo|capítulo|temporada|season)\s*\d+[a-z]?\b/i.test(t)||/\bt\d{1,2}\s*e\d{1,3}\b/i.test(t),anio=(x.y>0)||/\((19|20)\d{2}\)/.test(t);
 var doc=/documental/i.test(g)||RE_NO_PELI.test(t)||(x.r==='Norteamérica'&&x.p==='NASA')||GEN_RE.documentales.test(norm(t+' '+g));
 if(episodio)return 'series';
 if(/^\s*\d{1,4}\s*[-–—]\s+\S/.test(t)&&!/\((19|20)\d{2}\)/.test(t))return 'vivo';
 if(/^series?\b|^serie\b/i.test(g)){if(vivoFmt)return 'vivo';if(anio&&/\b(480|720|1080)p\b|latino|castellano|dual|pel[ií]cula|\bhd\b/i.test(t))return 'peliculas';return 'series'}
 if(doc)return 'documentales';
 // Solo peliculas reales (archivo a demanda o con año). Un canal de cine 24 h es un canal: va a En vivo > Cine.
 if(/movie|pel[ií]cula|cine|film/i.test(g))return (!vivoFmt||anio)?'peliculas':'vivo';
 if(vivoFmt)return 'vivo';
 if(x.f==='mp4'||x.f==='webm'||x.f==='mov')return anio?'peliculas':'vivo';
 return 'vivo';
}
var GEN_RE={
 deportes:/\b(deporte|deportes|sport|sports|futbol|football|soccer|espn|dazn|eurosport|nba|nfl|ufc|wwe|tenis|tennis|golf|motor|racing|formula|boxeo|lucha|beisbol|baseball|win sports|tyc|gol tv|goltv|fox sports|tnt sports|bein|sportv|caliente tv|liga)\b/,
 infantil:/\b(infantil|kids|kid|ninos|nino|cartoon|cartoons|disney|nick|nickelodeon|boomerang|baby|junior|anime|toon|pocoyo|clan|dibujos|peque|tooncast|cartoonito|dreamworks|paka paka|zoo moo|duck tv|babytv)\b/,
 noticias:/\b(noticia|noticias|news|cnn|24h|24 horas|ntn24|telesur|dw|euronews|al jazeera|bbc world|france 24|tn|c5n|a24|canal 24|informacion|informativo)\b/,
 musica:/\b(music|musica|mtv|vevo|radio|hits|reggaeton|salsa|pop|rock|fm|cumbia|tropical|videos|clip|concert|karaoke|stingray|vallenato|bachata)\b/,
 novelas:/\b(novela|novelas|telenovela|telenovelas|tlnovelas|estrellas|romance|melodrama)\b/,
 religion:/\b(dios|cristian[oa]s?|catolic[oa]s?|iglesia|biblia|evangel\w*|ewtn|gospel|cristo|jesus|vaticano|religios[oa]s?|alabanza|adoracion|tbn|enlace|yeshua|rosario)\b/,
 cocina:/\b(cocina|cook|cooking|food|gourmet|receta|recetas|chef|sabor|sabores|lifestyle|estilo de vida|hogar|decoracion|moda|fashion|salud|belleza|turismo|bienestar)\b/,
 documentales:/\b(documental|documentales|documentary|discovery|history|historia|nat geo|national geographic|animal planet|nasa|science|ciencia|naturaleza|nature|viajes|travel|investigation|smithsonian|curiosity)\b/
};
function generoDe(x){
 if(x._g!==undefined)return x._g;
 var gn=norm(x.g),t=norm(x.t+' '+x.g),r='otro',ks=['deportes','infantil','noticias','musica','documentales','novelas','religion','cocina'];
 if(typeOf(x)==='vivo'){
  if(/movie|pelicula|cine|film/.test(gn)){x._g='cine';return 'cine'}
  if(/^series?$|^serie$/.test(gn)){x._g='series';return 'series'}
 }
 for(var i=0;i<ks.length;i++){if(GEN_RE[ks[i]].test(t)){r=ks[i];break}}
 x._g=r;return r;
}
var RE_NO247=/\[\s*(not|no)\s*24\s*\/\s*7\s*\]/ig,RE_247=/(^|[^0-9a-z])24\s*[\/x-]\s*7([^0-9]|$)/i;
var RE_TEMA247=/\b(simpson|simpsons|bob esponja|spongebob|south park|padre de familia|family guy|chespirito|chavo|chapulin|mr\.? bean|dragon ?ball|naruto|pokemon|rick and morty|futurama|american dad|big bang|friends|seinfeld|csi|ncis|law & order|top gear|baywatch|bonanza|columbo|macgyver|star trek|doctor who|bluey|peppa|paw patrol|pocoyo|masha|tom y jerry|tom & jerry|looney|scooby|garfield|pitufos|mazinger|caballeros del zodiaco|anime|xtrema|stand up|phineas y ferb|ben 10|teen titans|jovenes titanes|steven universe|hora de aventura|adventure time|gumball|johnny bravo|vaca y pollito|las chicas superpoderosas|powerpuff|pantera rosa|pink panther|hanna barbera|popeye|betty boop|correcaminos|capitan tsubasa|supercampeones|yu-gi-oh|digimon|sailor moon|one piece|bleach|fairy tail|hunter x hunter|death note|shingeki|cobra kai|el chapulin|los polivoces|la familia peluche|cheers|frasier|how i met your mother|the office|parks and recreation|brooklyn nine-nine|la nanny|full house|salvados por la campana|a-team|el equipo a|knight rider|el auto fantastico|kojak|starsky|miami vice|magnum|walker texas ranger|dinastia|los ricos tambien lloran|patito feo|violetta|casi angeles|cine de terror|cine de accion|cine de oro|cine clasico|cine mexicano|cine western|cine argentino|kung fu|bruce lee|jackie chan|true crime|crimenes reales|cazadores de fantasmas|ghost hunters|alienigenas ancestrales|ancient aliens|storage wars|pawn stars|breaking bad|game of thrones|the walking dead|stranger things|prison break|dr house|scrubs|mentes criminales|criminal minds|the mentalist|monk|la casa de papel|money heist|cocomelon|baby shark|blippi|mickey mouse|winnie|hello kitty|my little pony|barney|plaza sesamo|mythbusters|cazadores de mitos|como lo hacen|megaconstrucciones|encantador de perros|fireplace|chimenea|lofi|lo-fi|acuario|aquarium|webcam|relax|meditacion|yoga)\b/;
function es247(x){
 if(x._247!==undefined)return x._247;
 var t=String(x.t||'').replace(RE_NO247,' '),r=false;
 if(typeOf(x)==='vivo')r=RE_247.test(t)||RE_TEMA247.test(norm(t+' '+(x.g||'')));
 x._247=r;return r;
}
var PAISES_ES=['Chile','Argentina','México','Colombia','Perú','Venezuela','Ecuador','Bolivia','Paraguay','Uruguay','Costa Rica','Panamá','Guatemala','Honduras','El Salvador','Nicaragua','República Dominicana','Puerto Rico','Cuba','España'];
function rangoIdioma(x){
 if(x._r!==undefined)return x._r;var r,reg=x.r,p=x.p;
 if(p==='Brasil'||p==='Portugal')r=6;
 else if(reg==='Chile'||p==='Chile')r=0;
 else if(reg==='Latinoamérica'||(PAISES_ES.indexOf(p)>=0&&p!=='España'))r=1;
 else if(reg==='España'||reg==='Español'||p==='España')r=2;
 else if(/(latino|latina|espanol|castellano|doblad|spanish|\blat\b)/.test(norm(x.t+' '+x.g)))r=3;
 else r=5;
 x._r=r;return r;
}
function anioItem(x){
 if(x._a!==undefined)return x._a;var a=x.y>0&&x.y<=new Date().getFullYear()+1?x.y:0;
 if(!a){var m=String(x.t||'').match(/\((19|20)\d{2}\)/);if(m)a=+m[0].slice(1,5)}
 x._a=a;return a;
}
var RE_PREMIUM1=/\b(hbo|cinemax|paramount|warner|amc|star channel|star life|cinecanal|studio universal|sony movies|sony channel|tnt|space|golden|canal hollywood|fox movies|fx|universal|de pelicula|cine premiere|tcm|mgm|lionsgate|starz|showtime|epix|filmin|film&arts)\b/;
var RE_PREMIUM2=/\b(filmex|cine latino|cine mexicano|cine argentino|cine clasico|cine de oro|atrescine|cinelife|cinear|runtime|wow peliculas|rakuten|pluto tv|next hd)\b/;
function premiumCine(x){
 if(x._pc!==undefined)return x._pc;
 var t=norm(x.t),p=0;
 if(RE_PREMIUM1.test(t)&&!/\b(sports?|deportes|series|kids|junior)\b/.test(t))p=100;else if(RE_PREMIUM1.test(t))p=60;else if(RE_PREMIUM2.test(t))p=40;
 var r=rangoIdioma(x);if(r<=3)p+=(4-r)*4;
 else if(/\b(latin|latam|latino|latina|latinoamerica|espanol|spanish|castellano)\b/.test(t))p+=10;
 if(/\b(fhd|1080|uhd|4k)\b/.test(t))p+=6;else if(/\b720\b|\bhd\b/.test(t))p+=3;
 if(/not 24\/7|no 24\/7/.test(t))p-=30;
 if(/geo-?blocked/.test(t))p-=20;
 x._pc=p;return p;
}
function serieDeRuta(u){var m=/archive\.org\/download\/([^\/]+)\//i.exec(String(u||''));if(!m)return '';var n=m[1].replace(/[-_]+/g,' ').replace(/\b(19|20)\d{2}\b/g,' ').replace(/\b(latino|castellano|espanol|hd|dvdrip|bdrip)\b/ig,' ').replace(/\s+/g,' ').trim();return n?n.charAt(0).toUpperCase()+n.slice(1):''}
function analizaEpisodio0(x){
 var t=String(x.t||'').replace(/\.(mp4|mkv|avi|m4v|webm|mov)$/i,''),m,temp=0,cap=0,ini=-1,fin=-1;
 if((m=/\bs(\d{1,2})\s*[-_. ]?e(\d{1,4})\b/i.exec(t))){temp=+m[1];cap=+m[2];ini=m.index;fin=m.index+m[0].length}
 else if((m=/\b(?!24x7\b)(\d{1,2})x(\d{1,3})\b/i.exec(t))){temp=+m[1];cap=+m[2];ini=m.index;fin=m.index+m[0].length}
 else if((m=/\b(?:temporada|temp\.?|season)\s*(\d{1,2})\s*[-,. ]*(?:cap[ií]tulo|cap\.?|episodio|ep\.?|episode)\s*(\d{1,4})\b/i.exec(t))){temp=+m[1];cap=+m[2];ini=m.index;fin=m.index+m[0].length}
 else if((m=/\b(?:cap[ií]tulo|cap\.?|episodio|ep\.?|episode)\s*0*(\d{1,4})\b/i.exec(t))){temp=1;cap=+m[1];ini=m.index;fin=m.index+m[0].length}
 else return null;
 var serie=t.slice(0,ini),resto=t.slice(fin);
 serie=serie.replace(/\s*[-–:|·]\s*(?:episodio|episode|cap[ií]tulo)?\s*$/i,'').replace(/\b(?:episodio|episode|cap[ií]tulo)\s*$/i,'');
 serie=serie.replace(/\((?:19|20)\d{2}\)/g,' ').replace(/\[[^\]]*\]|\((?:\d{3,4}p|hd|fhd|sd)[^)]*\)/ig,' ').replace(/\b(?:latino|castellano|subtitulado|sub|dual|1080p|720p|480p|hd)\b/ig,' ');
 serie=serie.replace(/[-–:|·,.\s]+$/,'').replace(/^[-–:|·,.\s]+/,'').replace(/\s+/g,' ').trim();
 serie=serie.replace(/\s+T\d{1,2}$/i,'').replace(/[_\s]+$/,'');if(serie.length<2)serie=serieDeRuta(x.u);if(!serie)return null;
 var tit=resto.replace(/^[\s\-–:|·.]+/,'').replace(/\((?:19|20)\d{2}\)/g,'').replace(/\b(?:latino|1080p|720p|480p)\b/ig,'').replace(/\s+/g,' ').trim();
 return {serie:serie,temp:temp,cap:cap,tit:tit};
}
function epDe(x){if(x._ep!==undefined)return x._ep;x._ep=analizaEpisodio0(x);return x._ep}
// ---- FIN DEL BLOQUE COPIADO ----

// ---- Armado de la lista ----
const PAGES = 'https://jmbozo.github.io/iptv-lista/'
const EPG = [PAGES + 'epg/chile.xml.gz', PAGES + 'epg/mundo.xml.gz']
const GRUPOS_VIVO = [
  ['chile', '🇨🇱 Chile'], ['cine-premium', '⭐ Cine premium'], ['cine', '🎬 Cine'], ['noticias', '📰 Noticias'],
  ['deportes', '⚽ Deportes'], ['infantil', '🧸 Infantil'], ['novelas', '💘 Novelas'], ['247', '🔁 24/7 temáticos'],
  ['series', '🍿 Canales de series'], ['musica', '🎵 Música'], ['documentales', '📚 Documentales'],
  ['cocina', '🍳 Cocina y estilo de vida'], ['religion', '🙏 Religión'],
  ['otro-latam', '📡 Variedades · Latinoamérica'], ['otro-es', '📡 Variedades · España y español'], ['otro', '📡 Variedades · Internacional']
]
const limpia = s => String(s || '').replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim()
const CHILE_TOP = /^(tvn|canal 13|13c|t13|mega|chilevision|la red|24 horas|tv\+|ucv|telecanal|canal 9|tv senado|tvr)\b/
const penal = x => (/not 24\/7|no 24\/7/i.test(x.t) ? 30 : 0) + (/geo-?blocked/i.test(x.t) ? 20 : 0)

function grupoVivo(x) {
  const t = typeOf(x)
  if (t === 'documentales') return 'documentales'
  const g = generoDe(x)
  if (x.p === 'Chile' || x.r === 'Chile') return 'chile'
  if (g === 'cine') return premiumCine(x) >= 100 ? 'cine-premium' : 'cine'
  if (es247(x) && g !== 'noticias' && g !== 'deportes') return '247'
  if (g === 'otro') { const r = rangoIdioma(x); return r <= 1 ? 'otro-latam' : r <= 3 ? 'otro-es' : 'otro' }
  return g
}
function grupoPelicula(x) {
  let y = anioItem(x)
  if (y > ANIO + 1) y = 0 // anio mal escrito en el titulo
  if (!y) return { nombre: '🎞 Películas · sin año', clave: -1 }
  if (y >= ANIO - 4) return { nombre: '🎞 Películas ' + y, clave: y }
  if (y >= 2010) return { nombre: '🎞 Películas 2010-' + Math.min(2019, ANIO - 5), clave: 2010 }
  if (y >= 2000) return { nombre: '🎞 Películas 2000-2009', clave: 2000 }
  return { nombre: '🎞 Películas clásicas (antes de 2000)', clave: 1 }
}

// catalogo: arreglo de catalogo.json; listaTexto: lista.m3u (para recuperar el tvg-id de la guia por URL).
function generar(catalogo, listaTexto) {
  const ids = {}
  const lineas = String(listaTexto || '').split(/\r?\n/)
  for (let i = 0; i < lineas.length; i++) {
    const m = /^#EXTINF[^\n]*tvg-id="([^"]+)"/.exec(lineas[i])
    if (!m) continue
    let j = i + 1
    while (j < lineas.length && lineas[j].startsWith('#')) j++
    if (lineas[j]) ids[lineas[j].trim()] = m[1]
  }
  const grupos = new Map() // nombre -> { orden, items }
  const meter = (nombre, orden, x, titulo, pt) => {
    if (!grupos.has(nombre)) grupos.set(nombre, { orden, items: [] })
    grupos.get(nombre).items.push({ x, titulo, pt, i: grupos.get(nombre).items.length })
  }
  const nombreVivo = {}; GRUPOS_VIVO.forEach((g, i) => { nombreVivo[g[0]] = [g[1], i] })
  const porSerie = {}
  catalogo.forEach(x => {
    if (!x || !x.u || !x.t) return
    const t = typeOf(x)
    if (t === 'vivo' || t === 'documentales') {
      const k = grupoVivo(x), [nom, ord] = nombreVivo[k] || nombreVivo.otro
      const bonus = k === 'cine-premium' || k === 'cine' ? premiumCine(x) : k === 'chile' ? (CHILE_TOP.test(norm(x.t)) ? 200 : 0) : 0
      meter(nom, ord, x, x.t, bonus * 1000 - rangoIdioma(x) * 100 - penal(x))
    } else if (t === 'peliculas') {
      const g = grupoPelicula(x)
      meter(g.nombre, 100 + (3000 - g.clave) / 10, x, x.t, (x.n || 0) / 1e9 - rangoIdioma(x) * 100)
    } else if (t === 'series') {
      const a = epDe(x)
      if (a) {
        const nom = '📺 ' + a.serie.slice(0, 42)
        const sl = String(a.temp).padStart(2, '0'), cp = String(a.cap).padStart(2, '0')
        const titulo = a.serie + ' S' + sl + 'E' + cp + (a.tit ? ' - ' + a.tit : '')
        meter(nom, 5000, x, titulo, -(a.temp * 10000 + a.cap))
        porSerie[nom] = 1
      } else meter('📺 Series (otros)', 6000, x, x.t, -rangoIdioma(x) * 100)
    }
  })
  const orden = [...grupos.entries()].sort((a, b) => a[1].orden - b[1].orden || a[0].localeCompare(b[0], 'es'))
  const out = ['#EXTM3U url-tvg="' + EPG.join(',') + '" x-tvg-url="' + EPG.join(',') + '"']
  let total = 0
  const resumen = []
  for (const [nombre, g] of orden) {
    g.items.sort((a, b) => b.pt - a.pt || a.i - b.i)
    resumen.push(nombre + ': ' + g.items.length)
    for (const it of g.items) {
      const x = it.x, id = ids[x.u]
      out.push('#EXTINF:-1' + (id ? ' tvg-id="' + limpia(id) + '"' : '') + (x.l ? ' tvg-logo="' + limpia(x.l) + '"' : '') + ' group-title="' + limpia(nombre) + '",' + limpia(it.titulo))
      out.push(x.u)
      total++
    }
  }
  return { texto: out.join('\n') + '\n', total, grupos: orden.length, resumen, conGuia: Object.keys(ids).length }
}

function main(dir) {
  dir = dir || __dirname
  const cat = JSON.parse(fs.readFileSync(dir + '/catalogo.json', 'utf8'))
  const lista = fs.existsSync(dir + '/lista.m3u') ? fs.readFileSync(dir + '/lista.m3u', 'utf8') : ''
  const r = generar(cat, lista)
  fs.writeFileSync(dir + '/lista-tivimate.m3u', r.texto)
  return r
}

module.exports = { generar, main, grupoVivo, grupoPelicula }
if (require.main === module) { const r = main(); console.log('lista-tivimate.m3u:', r.total, 'canales,', r.grupos, 'grupos'); console.log(r.resumen.join('\n')) }
