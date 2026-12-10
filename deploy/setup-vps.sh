#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS (16 GB RAM recommended for qwen2.5:7b).
# Usage, as a sudo user on the VPS, from the cloned repository:
#   bash deploy/setup-vps.sh api.example.com you@example.com
# It installs Node 24, Docker, Nginx, Certbot and PM2, starts PostgreSQL, Ollama and
# speech in Docker (bound to 127.0.0.1), and serves the API over HTTPS.
set -euo pipefail

DOMAIN="${1:?usage: setup-vps.sh <domain> <email for Let's Encrypt>}"
EMAIL="${2:?usage: setup-vps.sh <domain> <email for Let's Encrypt>}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> Packages"
sudo apt-get update
sudo apt-get install -y ca-certificates curl git nginx certbot python3-certbot-nginx ufw
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi
sudo npm install -g pm2

echo "==> Firewall: only SSH and HTTP(S) are open"
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable

echo "==> Server settings"
cd "$REPO/server"
if [ ! -f .env ]; then
  cp .env.example .env
  TOKEN="$(node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))")"
  DBPASS="$(node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))")"
  sed -i "s|^FAMILY_TOKEN=.*|FAMILY_TOKEN=$TOKEN|" .env
  sed -i "s|dev-only-password|$DBPASS|" .env
  sed -i "s|^HOST=.*|HOST=127.0.0.1|" .env
  sed -i "s|^SPEECH_URL=.*|SPEECH_URL=http://127.0.0.1:8000|" .env
  printf 'POSTGRES_PASSWORD=%s\n' "$DBPASS" > "$REPO/.env"
  chmod 600 .env "$REPO/.env"
  echo "    Created server/.env. FAMILY_TOKEN for the app's env.json is in that file."
fi
npm ci --omit=dev

echo "==> Database, model and speech (Docker, localhost only)"
cd "$REPO"
sudo docker compose --profile ai up -d
sudo docker compose exec -T ollama ollama pull "$(grep -E '^OLLAMA_MODEL=' server/.env | cut -d= -f2)"
# Download the speech models once (Whisper and Kokoro) into ./data/speaches.
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:8000/health >/dev/null 2>&1 && break; sleep 2; done
for model in "$(grep -E '^STT_MODEL=' server/.env | cut -d= -f2)" "$(grep -E '^TTS_MODEL=' server/.env | cut -d= -f2)"; do
  curl -fsS -X POST "http://127.0.0.1:8000/v1/models/$model" >/dev/null || echo "    could not download $model (retry later)"
done

echo "==> API under PM2 (starts on boot)"
pm2 startOrReload deploy/ecosystem.config.cjs
pm2 save
sudo env PATH="$PATH" pm2 startup systemd -u "$USER" --hp "$HOME" >/dev/null

echo "==> Nginx + HTTPS"
sed "s|DOMAIN|$DOMAIN|g" deploy/nginx.conf | sudo tee /etc/nginx/sites-available/elearning >/dev/null
sudo ln -sf /etc/nginx/sites-available/elearning /etc/nginx/sites-enabled/elearning
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --redirect --non-interactive

echo "==> Done: https://$DOMAIN/health"
curl -fsS "https://$DOMAIN/health" && echo
