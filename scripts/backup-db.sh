#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
compose=(docker compose -f "${COMPOSE_FILE:-docker-compose.yml}")
mkdir -p "${BACKUP_DIR:-backups}"
file="${BACKUP_DIR:-backups}/hiking-meals-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
trap 'rm -f "$file.partial"' EXIT
"${compose[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' > "$file.partial"
test -s "$file.partial"
mv "$file.partial" "$file"
echo "$file"
