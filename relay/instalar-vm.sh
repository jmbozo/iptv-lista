#!/usr/bin/env bash
# Instala el relay en una VM Ubuntu 22.04/24.04 con IP publica (Oracle Always Free, Vultr, etc.).
# Uso:  curl -fsSL https://raw.githubusercontent.com/jmbozo/iptv-lista/main/relay/instalar-vm.sh | sudo bash
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecuta con sudo."; exit 1; }

echo "==> 1/5 Paquetes (docker, git)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y >/dev/null
apt-get install -y docker.io git curl ca-certificates >/dev/null
apt-get install -y docker-compose-v2 >/dev/null 2>&1 || apt-get install -y docker-compose-plugin >/dev/null 2>&1 || true
docker compose version >/dev/null 2>&1 || { echo "No se pudo instalar 'docker compose'."; exit 1; }
systemctl enable --now docker >/dev/null 2>&1 || true

echo "==> 2/5 Codigo"
if [ -d /opt/iptv/.git ]; then git -C /opt/iptv pull -q --ff-only; else git clone -q https://github.com/jmbozo/iptv-lista.git /opt/iptv; fi
cd /opt/iptv/relay

echo "==> 3/5 IP publica y nombre HTTPS (sslip.io)"
IP="${RELAY_IP:-$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)}"
[[ "$IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "No pude detectar la IP publica. Repite con: RELAY_IP=1.2.3.4 sudo -E bash instalar-vm.sh"; exit 1; }
HOST="${IP//./-}.sslip.io"
echo "RELAY_HOST=$HOST" > .env
echo "    $HOST"

echo "==> 4/5 Firewall (80 y 443)"
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi
for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || true; done
command -v netfilter-persistent >/dev/null 2>&1 && netfilter-persistent save >/dev/null 2>&1 || true

echo "==> 5/5 Arrancando relay + HTTPS"
docker compose up -d --build >/dev/null
for i in $(seq 1 30); do
  if curl -fsS --max-time 5 "https://$HOST/health" 2>/dev/null | grep -q ok; then OK=1; break; fi
  sleep 4
done
echo
if [ "${OK:-0}" = "1" ]; then
  echo "LISTO. Tu relay: https://$HOST/?url="
  echo "Pasale ese texto a Claude (o ponlo primero en IPTV_PROXIES de config.js)."
else
  echo "El relay arranco pero https://$HOST/health aun no responde."
  echo "Revisa: 1) puertos 80 y 443 abiertos en el panel de la nube (Security List / firewall)."
  echo "        2) docker compose -f /opt/iptv/relay/docker-compose.yml logs caddy | tail -30"
  exit 2
fi
