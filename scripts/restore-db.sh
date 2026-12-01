#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
file="${1:-}"
if [[ ! -f "$file" ]]; then echo 'Usage: RESTORE_CONFIRM=yes make restore FILE=backups/file.dump' >&2; exit 1; fi
if [[ "${RESTORE_CONFIRM:-}" != yes ]]; then
  echo 'Restore replaces database contents. Stop backend/caddy, back up first, then set RESTORE_CONFIRM=yes.' >&2
  exit 1
fi
compose=(docker compose -f "${COMPOSE_FILE:-docker-compose.yml}")
"${compose[@]}" exec -T -e "RESTORE_DB=${RESTORE_DB:-}" postgres sh -c 'exec pg_restore -U "$POSTGRES_USER" -d "${RESTORE_DB:-$POSTGRES_DB}" --clean --if-exists --exit-on-error --single-transaction --no-owner --no-privileges' < "$file"
echo 'Restore completed transactionally. Run migrations before restarting the application.'
