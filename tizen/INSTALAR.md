# Instalar la app en una TV Samsung (desde una Mac en la misma red)

Guia para el Claude que corre en la Mac. Uso personal de Juan. Responder en español, corto, conclusion primero.
La app ya esta hecha y probada en navegador; nunca se ha visto en una TV real. Falta firmarla e instalarla.

## Reglas
- Tiene que ser una sesion local de Claude Code en la Mac (una sesion en la nube no alcanza la TV).
- Pedir permiso a Juan antes de descargar o instalar cada cosa, diciendo nombre, origen y tamaño, y antes de aceptar licencias o crear certificados.
- Las contraseñas y el inicio de sesion de Samsung los escribe Juan, siempre.
- Solo descargas oficiales: download.tizen.org y developer.samsung.com. No subir al repositorio certificados, claves, IP ni el identificador (DUID) de la TV.

## 1. Encontrar la TV (no instala nada)
- Red de la Mac: `ipconfig getifaddr en0` (o en1). La TV debe estar encendida y en ese mismo wifi.
- Pedir a Juan la IP de la TV (Ajustes > General > Red > Estado de red > Config. IP) o buscar en la red equipos con el puerto 8001 abierto.
- `curl -s http://IP_TV:8001/api/v2/` devuelve modelo, año (dos primeros digitos de `model`), `developerMode` y `developerIP`.
- Si no responde como Samsung, parar y decirlo: este paquete solo sirve para Samsung Tizen (2017 en adelante).

Si la TV y el computador tienen IP de redes distintas (por ejemplo 10.x y 192.168.x), no se ven: poner los dos en el mismo wifi antes de seguir.

## 2. Modo desarrollador (lo hace Juan en la TV)
Apps > Configuracion > marcar 12345 > Developer mode On > escribir la IP **de la Mac** > apagar y encender la TV manteniendo pulsado el boton de encendido.
Comprobar: `developerMode` en "1", `developerIP` igual a la IP de la Mac y puerto 26101 abierto (`nc -z -w 3 IP_TV 26101`).

## 3. Herramientas oficiales
- Tizen Studio 6.1 CLI para Mac, 280 MB: https://download.tizen.org/sdk/Installer/tizen-studio_6.1/web-cli_Tizen_Studio_6.1_macos-64.bin
- Es para Intel; en una Mac con chip Apple (`uname -m` = arm64) no esta comprobado y puede pedir Rosetta. Requiere Java; revisar con `java -version`.
- Despues, con `~/tizen-studio/package-manager/package-manager-cli.bin`: ver con `show-pkgs` la extension de certificados (`cert-add-on`) y la de TV (`TV-SAMSUNG-Public`, `TV-SAMSUNG-Extension-Tools`). Instalar solo lo necesario.
- OJO con los datos: `Certificate-Manager` por el gestor de paquetes arrastra ~1,6 GB que no hacen falta. Alcanza con dos zip oficiales (134 MB): https://download.tizen.org/sdk/tizenstudio/official/binary/certificate-manager-product_1.3.11_macos-64.zip y https://download.tizen.org/sdk/extensions/tizen-certificate-extension_2.0.75.zip (dentro, `binary/cert-add-on_2.0.75_macos-64.zip`). Copiar con `ditto` el `certificate-manager.app` de ambos sobre `~/tizen-studio/tools/certificate-manager/certificate-manager.app` y abrirlo. Probado en Intel, macOS 12.7.6.
- Si el modo desarrollador esta activo pero el puerto 26101 sigue cerrado: desenchufar la TV 1 minuto.
- Samsung avisa que la extension de certificados anterior a 2.0.73 ya no permite crear certificados (desde septiembre de 2025): comprobar la version.
- Guia oficial: https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html

## 4. Conectar y certificado
- `~/tizen-studio/tools/sdb connect IP_TV` y `sdb devices` (aceptar el aviso en la TV si aparece). DUID: `sdb shell 0 getduid`.
- Abrir Certificate Manager (`~/tizen-studio/tools/certificate-manager/`) > nuevo perfil llamado `IPTV` > tipo **Samsung** > TV > certificado de autor nuevo > Juan inicia sesion en su cuenta Samsung > certificado de distribuidor, nivel Public, con el DUID de la TV.
- Las TV de 2023 en adelante (Tizen 7+) exigen certificado Samsung. Una mas antigua puede aceptar el certificado Tizen comun, sin cuenta: vale la pena probarlo primero.
- Guia oficial: https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html

## 5. Firmar e instalar
Copiar a una carpeta vacia `iptv-tizen/` estos archivos de `https://raw.githubusercontent.com/jmbozo/iptv-lista/main/tizen/`: `config.xml index.html app.css arranque.js datos.js reproductor.js app.js icono.png fondo.webp cartel0.webp cartel1.webp cartel2.webp cartel3.webp`.

```
T=~/tizen-studio/tools/ide/bin/tizen
$T package -t wgt -s IPTV -- iptv-tizen
$T install -n IPTV.wgt -t NOMBRE_TV -- iptv-tizen
$T run -p iptvJuan01.IPTV -t NOMBRE_TV
```

`NOMBRE_TV` es el de la ultima columna de `sdb devices`; el nombre del .wgt es el que muestre `package`.
Si falla la firma con certificado Samsung: `$T install-permit -t NOMBRE_TV` y repetir. Error -12 o "author certificate not match": desinstalar la version anterior y repetir.

## 6. Comprobar en la TV real
Abre y carga el catalogo; ESPN 4 se ve con sonido; una pelicula abre, adelanta y al volver sigue en el mismo minuto; Audio y subtitulos; Atras cierra sin quedarse pegada.
Si algo falla, anotar modelo, año, titulo y mensaje exacto, y decirselo a Juan para pasarlo al chat principal. No cambiar el codigo en `main` desde la Mac.
