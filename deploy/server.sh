#!/usr/bin/env bash
# Puts Kiryana online on an Ubuntu server. Safe to run again: it keeps .env and all data.
#   sudo bash deploy/server.sh                     install, ask for the settings, start
#   sudo DOMAIN=shop.example.com bash deploy/server.sh   the same with your own domain
# It also runs each time the server starts, because the address changes when AWS gives a new IP.
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(id -u)" = 0 ] || { echo "Run it with sudo."; exit 1; }
say() { echo; echo "== $*"; }
get() { sed -n "s/^$1=//p" .env | tail -1; }
put() { touch .env; chmod 600 .env; grep -v "^$1=" .env > .env.new || true; echo "$1=$2" >> .env.new; chmod 600 .env.new; mv .env.new .env; }

if ! docker compose version >/dev/null 2>&1 || ! docker buildx version >/dev/null 2>&1; then
  say "Installing Docker"
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -yq docker.io docker-compose-v2 docker-buildx curl openssl
  systemctl enable --now docker
fi

if [ ! -f /swapfile ]; then
  say "Adding 2 GB of swap, so building does not run out of memory"
  fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

if [ ! -f .env ]; then
  say "Settings (kept only in .env on this server)"
  read -rsp "Gemini API key (it stays hidden while you paste; Enter = no voice, typing only): " key; echo
  read -rp "Shop owner's demo number, for example 03001234567: " owner
  read -rp "Customer's demo number, for example 03007654321: " customer
  code=$(printf '%06d' $(( $(od -An -N4 -tu4 /dev/urandom) % 1000000 )))
  put JWT_SECRET "$(openssl rand -hex 32)"
  put OTP_SECRET "$(openssl rand -hex 32)"
  put GEMINI_API_KEY "$key"
  put AI_PROVIDER "$([ -n "$key" ] && echo gemini || echo mock)"
  put AI_DAILY_LIMIT 300
  put DEMO_PHONES "$owner,$customer"
  put DEMO_CODE "$code"
fi

say "Finding the address"
if [ -n "${DOMAIN:-}" ]; then put DOMAIN "$DOMAIN"; fi
address=$(get DOMAIN)
if [ -z "$address" ]; then
  ip=$(curl -fsS --retry 10 --retry-all-errors --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')
  [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || { echo "Could not find the public IP."; exit 1; }
  address="${ip//./-}.sslip.io"        # a free name that always points to this IP
fi
put SITE_ADDRESS "$address"

cat > /etc/systemd/system/kiryana.service <<UNIT
[Unit]
Description=Kiryana shop app
After=docker.service network-online.target
Requires=docker.service
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash "$PWD/deploy/server.sh" boot
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload; systemctl enable kiryana.service >/dev/null 2>&1

compose=(docker compose -f docker-compose.yml -f docker-compose.server.yml)
if [ "${1:-}" != boot ]; then
  say "Building the app, one part at a time (several minutes the first time)"
  "${compose[@]}" build api
  "${compose[@]}" build web
fi
say "Starting"
"${compose[@]}" up -d --wait

say "Kiryana is at https://$address"
[ "${1:-}" = boot ] || echo "Demo numbers: $(get DEMO_PHONES)   Login code: $(get DEMO_CODE)"
