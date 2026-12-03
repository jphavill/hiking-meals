#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

export TAIL_IP=127.0.0.1 APP_PORT=0
export POSTGRES_USER=hiking POSTGRES_PASSWORD=release_test POSTGRES_DB=hiking_test
compose=(docker compose --project-name "hiking-meals-release-$$" -f "$PWD/compose.standard.yml")
cleanup() {
    "${compose[@]}" down --volumes --rmi local
}
trap cleanup EXIT

"${compose[@]}" up -d --build --wait
"${compose[@]}" exec -T -e TEST_POSTGRES_URL="postgresql+psycopg://$POSTGRES_USER:$POSTGRES_PASSWORD@postgres/$POSTGRES_DB" \
    backend sh -ec 'alembic check && pytest'

E2E_BASE_URL="http://$("${compose[@]}" port caddy 80)"
export E2E_BASE_URL
cd frontend
npm ci --prefer-offline --no-audit --no-fund
npm run lint
npm test
npx playwright install chromium
npm run e2e
