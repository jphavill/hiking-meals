#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
make check-release RELEASE_ENV=prod
docker compose config --quiet
docker compose build backend frontend
docker compose up -d --wait postgres
# Stop writes before taking the backup. A failed deployment leaves the dump intact.
docker compose stop caddy backend
bash scripts/backup-db.sh
docker compose up -d --wait postgres backend frontend caddy
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
echo 'Deployment healthy. Only expose the configured localhost/trusted VPN binding.'
