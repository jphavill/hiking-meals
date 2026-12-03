# Hiking Meals

A self-hosted hiking food planner built with FastAPI, PostgreSQL, and Angular 21.

The [public planner](https://jasonhavill.com/hiking-meals/) is shared. Visitors can view, edit,
delete, and export its data without signing in. Use the loopback installation for private trips and workbooks.

## Features

- Food library, food-only recipes and representative-day templates.
- Independent multi-day plans, historical nutrition snapshots and explicit refresh.
- Shared visual/spreadsheet editor: grams/servings, drag/drop, paste, undo, debounced autosave,
  revision conflicts, recoverable local drafts and retry without losing edits.
- Separate trip-total, calendar-average and representative-day metrics; normalized comparisons.
- ECharts calorie/macro/day/density/remaining-weight charts.
- Snapshot-based ingredient packing lists, print view, CSV and JSON exports.
- Bounded Excel preview/correction/reconciliation/atomic-commit workflow.

The Excel importer supports visible section headings and the Cape Breton Sea Wall workbook layout.
The repository includes synthetic test fixtures.

## Development

```sh
cp .env.example .env   # set an independent database password
make up
# http://127.0.0.1:8004 · API docs: /api/docs
make migrate
make seed
```

Only Caddy publishes a port, bound to loopback by default. The local database is independent of the managed
development and production databases.

## Managed development and production

The homelab platform runs development on darman (`d`) and production on jasonhome (`jh`).
`hiking-meals` is registered on port 8005. Once the platform registry and its Hiking Meals config
are installed, run these commands from the app checkout.

```sh
make live-dev                        # hot reload from the working tree
make deploy-dev REF=<published-sha>  # serve a committed build
make deploy-prod REF=<main-sha>      # check locally, then release the selected main commit
make status-dev
make status-prod
make backup-prod
```

Open the matching deployment in [Odin](http://100.77.232.83:8006/) and compare its SHA and commit
time with `git show -s --format='%H %cI' <sha>`. Deployment credentials are generated and stored on
their respective hosts. Alembic runs before backend readiness.

Darman's `apps-enabled/hiking-meals.caddy` strips `/hiking-meals` and forwards requests to the
production Tailscale Caddy at `http://100.77.232.83:8005/`. Nginx sets the Angular base URL for
public requests, and the direct Tailscale URL serves the same production data at `/`. Remove
the route from Darman and deploy it again to withdraw public access while keeping the production
instance on Tailscale.

## Host tooling

The production gate runs Playwright with Node.js 22 and npm on the Mac.

```sh
python3.14 -m venv .venv # Python 3.12+ required
source .venv/bin/activate
pip install -r backend/requirements.txt
cd frontend && npm ci && cd ..
make test BACKEND_MODE=host FRONTEND_MODE=local
make lint
make build
```

`make test` defaults to the release gate's Docker-based backend and frontend tests.
Use `SERVICE=backend` or `SERVICE=frontend` to select one suite.
See `hiking-meals-implementation-plan.md` for the specification.

Host frontend hot reload can be run with `npm start`; its proxy targets Docker's backend by default.
For a host backend, override the proxy target in a separate local proxy configuration. Python API tooling
must set `DATABASE_URL`; never point tests at a real production database.

## Tests and migrations

```sh
make test                      # containerized pytest (SQLite) and Vitest
make lint
make build                     # Angular production build
docker compose -f docker-compose.local.yml exec backend alembic check
docker compose -f docker-compose.local.yml exec postgres createdb -U hiking hiking_test
docker compose -f docker-compose.local.yml exec \
  -e TEST_POSTGRES_URL=postgresql+psycopg://hiking:hiking-local@postgres:5432/hiking_test backend pytest
cd frontend && npx playwright install chromium && npm run e2e
```

Use the configured database credentials in the PostgreSQL example. PostgreSQL tests create/drop random,
isolated schemas, run the same API tests against PostgreSQL and SQLite, and test clean upgrade/downgrade,
JSONB, foreign keys and numeric constraints. The database name must end in `_test`. Browser tests write
clearly named E2E example trips into the running local app; use a disposable local database for CI.
Use `make format-backend` to apply Ruff's safe fixes. `make check-release` runs lint and tests
for dev. `make check-release RELEASE_ENV=prod` also builds Angular, checks migrations and runs
PostgreSQL integration and Chromium browser tests against a disposable local Compose stack.

## Standalone compiled app

```sh
cp .env.example .env # only if absent; choose a strong unique password
make deploy-local   # build, stop writes, back up, migrate, and health-check
```

This runs the compiled Angular app behind Caddy on loopback. PostgreSQL and FastAPI stay on the Compose
network. The standalone projects, `hiking-meals` and `hiking-meals-local`, each have their own database
volume. They also have separate databases from the managed releases.

## Standalone backup and restore

```sh
make backup
# Stop production writers; retain a fresh dump before restoring.
docker compose stop caddy backend
RESTORE_CONFIRM=yes make restore FILE=backups/hiking-meals-....dump
docker compose up -d --wait

# Non-destructive smoke test against a disposable new database:
bash scripts/check-restore.sh
```

Backups use `pg_dump --format=custom` and restrictive file permissions. Restore is single-transaction,
stops on any error, and requires explicit confirmation. The smoke test restores into a new temporary
database, verifies counts and data fingerprints for all 11 domain tables, then removes only that temporary database; the dump is retained. Run it without concurrent writes. Keep off-host
backup copies. A Docker volume alone is not a backup. Migrations execute before backend startup/readiness.

## Documentation and boundaries

- [Workbook import guide](docs/import-guide.md)
- [Schema, snapshot semantics, units and API write contracts](docs/schema.md)
- [Implementation status / verification](docs/implementation-status.md)

Actual consumption, leftovers, barcode/label scanning, external food databases, multi-user auth,
cloud sync, offline-mobile support and automated meal optimization remain out of scope.
