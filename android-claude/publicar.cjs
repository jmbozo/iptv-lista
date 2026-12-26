'use strict'
// Publica una version de Orbita: sube el APK como version de GitHub y deja app-version.json, que el nucleo reparte a las apps.
// Uso, despues de compilar: node android-claude/publicar.cjs   (luego confirmar y subir app-version.json a main)
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process')
const g = fs.readFileSync(path.join(__dirname, 'app/build.gradle'), 'utf8'), codigo = +g.match(/versionCode (\d+)/)[1], nombre = g.match(/versionName '([^']+)'/)[1]
const salida = path.join(__dirname, 'app/build/outputs/apk/debug'), meta = JSON.parse(fs.readFileSync(path.join(salida, 'output-metadata.json'), 'utf8')).elements[0]
if (meta.versionCode !== codigo) throw new Error('El APK compilado es ' + meta.versionCode + ' y build.gradle dice ' + codigo + ': compilar primero')
const b = fs.readFileSync(path.join(salida, meta.outputFile)), apk = path.join(salida, 'Orbita.apk'), marca = 'orbita-' + nombre, repo = 'jmbozo/iptv-lista'
fs.writeFileSync(apk, b)
execFileSync('gh', ['release', 'create', marca, apk, '-R', repo, '--target', 'main', '--title', 'Órbita ' + nombre, '--notes', 'App de uso personal.'], { stdio: 'inherit' })
const fv = path.join(__dirname, '..', 'app-version.json'), previa = JSON.parse(fs.readFileSync(fv, 'utf8')) // conserva la version de Samsung
fs.writeFileSync(fv, JSON.stringify(Object.assign(previa, { android: { codigo, nombre, url: 'https://github.com/' + repo + '/releases/download/' + marca + '/Orbita.apk', sha256: crypto.createHash('sha256').update(b).digest('hex'), bytes: b.length } }), null, 1) + '\n')
console.log('Órbita ' + nombre + ' publicada')
