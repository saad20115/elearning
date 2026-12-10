#!/usr/bin/env bash
# Pull the latest code on the VPS and restart the API (migrations run on start).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
git pull --ff-only
(cd server && npm ci --omit=dev)
sudo docker compose --profile ai up -d
pm2 reload elearning
sleep 2
curl -fsS http://127.0.0.1:8080/health && echo
