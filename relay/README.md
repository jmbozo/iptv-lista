# Relay IP fija (VPS Chile)

Segundo proxy para el reproductor: sale por una IP fija en Chile, mantiene sesiones atadas a IP y evita bloqueos a Cloudflare. No evade DRM.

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
