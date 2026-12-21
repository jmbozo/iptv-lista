# Relay IP fija

Proxy del reproductor: CORS + Range + reescritura HLS. **Reintenta los segmentos vacios o cortados** (3 veces) antes de entregarlos, abre canales con IP cruda (puertos 80 y 8080 incluidos) y bloquea el acceso a redes internas. No evade DRM.

## Recomendado: VM 24/7 en un comando (Oracle Cloud Always Free)
1. Crea una cuenta en Oracle Cloud (pide tarjeta solo para verificar; el plan Always Free no cobra).
2. Compute -> Create instance: imagen **Ubuntu 24.04**, forma **VM.Standard.E2.1.Micro** (o Ampere A1), IP publica asignada. Guarda la clave SSH.
3. En la Virtual Cloud Network -> Security List -> **Ingress Rules**, agrega TCP **80** y TCP **443** desde `0.0.0.0/0`.
4. Conectate por SSH y ejecuta:
```bash
curl -fsSL https://raw.githubusercontent.com/jmbozo/iptv-lista/main/relay/instalar-vm.sh | sudo bash
```
5. Al terminar imprime `LISTO. Tu relay: https://IP-CON-GUIONES.sslip.io/?url=`. Pasasela a Claude o agregala **primera** en `IPTV_PROXIES` de `config.js`.
   `relay/auto-servicio.ps1` conserva esa linea cuando actualiza el tunel de tu PC.

Sirve igual en cualquier Ubuntu con IP publica (Vultr, Hetzner, etc.). Si la deteccion de IP falla: `RELAY_IP=1.2.3.4 sudo -E bash instalar-vm.sh`.

Notas:
- El certificado HTTPS lo saca Caddy solo (Let's Encrypt, con respaldo ZeroSSL). `sslip.io` es un DNS gratuito de terceros: si algun dia falla, usa un dominio propio en `RELAY_HOST`.
- La IP de Oracle no es chilena: no pasa geobloqueos de Chile. Para eso hace falta una VM en Santiago (Vultr, ~US$5/mes) o tu PC.
- Actualizar: `cd /opt/iptv && sudo git pull && cd relay && sudo docker compose up -d --build`.
- Probar: `curl https://TU-HOST/health` -> `ok`.

## Alternativa sin tarjeta: Render (plan gratuito)
1. Entra a https://render.com con tu cuenta de GitHub (el plan gratuito no pide tarjeta segun su pagina; si te la pide, usa otra opcion).
2. Dashboard -> **New** -> **Blueprint** -> elige `jmbozo/iptv-lista`. Lee `render.yaml` solo; pulsa **Apply**.
3. Al terminar el despliegue copia la URL del servicio (`https://iptv-relay-XXXX.onrender.com`) y pasasela a Claude, o agregala primera en `IPTV_PROXIES` de `config.js` como `'https://iptv-relay-XXXX.onrender.com/?url='`.
4. Probar: `curl https://iptv-relay-XXXX.onrender.com/health` -> `ok`.

Limites: se duerme tras 15 min sin uso y despertar tarda unos 30-60 s (el reproductor lo despierta al abrir la pagina). IP de EE. UU./Europa: no pasa geobloqueos de Chile. Cuota gratuita ~750 h al mes.

## Opcion GRATIS A: tu PC + tunel Cloudflare (IP residencial chilena)
1. Copia la carpeta `relay/` a tu PC (o clona el repo).
2. Doble clic en `pc-iniciar.ps1` (instala `cloudflared` con winget si falta).
3. Copia la URL `https://xxxx.trycloudflare.com` que imprime el tunel y ponla en `config.js`:
   `'https://xxxx.trycloudflare.com/?url='`
4. Deja la ventana abierta mientras ves TV. La URL del tunel rapido cambia al reiniciar; si molesta, crea un tunel con nombre (requiere dominio en Cloudflare).
Ventaja: IP de tu casa en Chile (pasa geobloqueo y sesiones atadas a IP). Desventaja: el PC debe estar encendido.

## Opcion GRATIS B: Oracle Cloud Always Free (24/7 en la nube)
1. Cuenta Oracle Cloud -> Compute -> Ampere A1 (hasta 4 CPU / 24 GB gratis) o VM.Standard.E2.1.Micro, region Sao Paulo o Ashburn.
2. Ubuntu 24.04, abre puertos 80 y 443 en la Security List + `sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT` (y 80).
3. Sigue los pasos 2-5 de abajo dentro del VPS. Gratis para siempre, pero la IP no es de Chile: no pasa todos los geobloqueos.
4. Transcodificacion HEVC/AC-3: el A1 tiene CPU de sobra para `ffmpeg`/go2rtc.

## Opcion de pago (si algun dia quieres IP chilena 24/7): Vultr Santiago US$5/mes

## 1. Crear el VPS
- Vultr -> Cloud Compute -> **Santiago (scl)** -> 1 vCPU / 1 GB / 25 GB -> **US$5/mes** (o High Performance $6).
- Sistema: Ubuntu 24.04. Anota la IP pública `TU_IP`.

## 2. DNS gratis para HTTPS
Usa `sslip.io`: tu host sera `TU-IP-CON-GUIONES.sslip.io` (ej. IP `192.0.2.10` -> `192-0-2-10.sslip.io`). Resuelve solo a tu IP y Caddy saca certificado Let's Encrypt automaticamente.

## 3. Instalar (SSH al VPS)
```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
sudo git clone https://github.com/jmbozo/iptv-lista.git /opt/iptv
cd /opt/iptv/relay
echo "RELAY_HOST=192-0-2-10.sslip.io" > .env
sudo docker compose up -d --build
```
Abre puertos 80 y 443 en el firewall del panel de Vultr.

## 4. Probar
```bash
curl -i -H "Origin: https://jmbozo.github.io" "https://TU-HOST/?url=http%3A%2F%2Fstreaming.multicontenidos.cl%3A8081%2Flive%2Fcanalfeliz%2Fplaylist.m3u8" | head
```
Debe responder `200`, `Access-Control-Allow-Origin: https://jmbozo.github.io` y las URLs reescritas al relay.

## 5. Conectar al reproductor
En `config.js`:
```js
window.IPTV_PROXIES = [
  'https://iptv-proxy.jmbacevedo.workers.dev/?url=',
  'https://TU-HOST/?url='
];
```
El reproductor prueba directo HTTPS, luego Worker, luego relay, por cada espejo. Pon el relay primero si quieres priorizar la IP chilena.

## Transcodificar codecs raros (HEVC / AC-3) - opcional
En el VPS puedes correr `go2rtc` (Docker) con ffmpeg incluido y publicar un HLS H.264/AAC por canal; luego agrega la URL resultante como fuente en `generador-fuentes.txt` o pide agregarlo como fuente fija.
