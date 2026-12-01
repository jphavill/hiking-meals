#!/usr/bin/env bash
# Non-destructive restore smoke test; uses an independent temporary database.
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(docker compose -f "${COMPOSE_FILE:-docker-compose.local.yml}")
name="hiking_restore_test_$$"
backup="$(COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.local.yml}" bash scripts/backup-db.sh)"
"${compose[@]}" exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" "$1"' sh "$name"
trap '"${compose[@]}" exec -T postgres sh -c '\''dropdb -U "$POSTGRES_USER" "$1"'\'' sh "$name"' EXIT
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.local.yml}" RESTORE_DB="$name" RESTORE_CONFIRM=yes bash scripts/restore-db.sh "$backup"
fingerprint() {
  "${compose[@]}" exec -T -e "CHECK_DB=${1:-}" postgres sh -c '
    for table in foods recipes recipe_ingredients day_templates template_meals template_meal_items trips trip_days meals meal_items import_jobs; do
      psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "${CHECK_DB:-$POSTGRES_DB}" -Atc "SELECT '\''$table'\'', count(*), md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY id)::text, '\'''\'')) FROM $table t"
    done
  '
}
original="$(fingerprint)"
restored="$(fingerprint "$name")"
[[ "$original" == "$restored" ]]
echo "Restore verified: all 11 domain tables have matching counts and data fingerprints. Source untouched; retained $backup."
