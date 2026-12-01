# Hiking Meals — Implementation Specification and Task Breakdown

**Repository:** `jphavill/hiking-meals` (new)  
**Reference implementation:** https://github.com/jphavill/exercise-log  
**Purpose:** Single-user, self-hosted ultralight hiking food planner for calories, macros, calorie density, pack weight, reusable meals, and cross-trip comparisons.

## 1. Confirmed scope and decisions

- **Day planning:** Reusable representative-day templates, materialized into independently editable trip days. Individual days may override the template.
- **Editing:** Both a visual meal builder and spreadsheet-style editor, backed by the same draft state.
- **Excel import:** Early release feature, including preview, correction, reconciliation and atomic commit.
- **Actual consumption:** Later release; retain post-trip notes without implementing consumption tracking yet.
- **Stack:** Python FastAPI, SQLAlchemy, Pydantic, Alembic, PostgreSQL, Angular/TypeScript, Angular CDK, ECharts, Docker Compose, Caddy, Nginx, pytest, Vitest.
- **Deployment:** Local/private, single user, no authentication initially. Multiple saved trips and comparisons.

**MVP acceptance scenario:** Import the existing *Cape Breton Sea Wall.xlsx*, correct any ambiguous data, create and edit a multi-day plan, see both representative-day and trip-wide totals, and compare it with another saved trip.

## 2. Reference project and architecture

Before implementing, inspect the public `exercise-log` repository to confirm conventions. Raw source URLs work without authentication:

`https://raw.githubusercontent.com/jphavill/exercise-log/main/{file_path}`

Example: `https://raw.githubusercontent.com/jphavill/exercise-log/main/backend/app/main.py`.

Reuse conventions, **not domain code or runtime dependencies**. The new app must have its own database, Compose project, Docker volumes, environment variables, source repository and deployment scripts.

### Runtime architecture

```text
Browser
   |
 Caddy (single origin; /api/* -> backend, /* -> frontend)
   |                                  |
 FastAPI                         Nginx + Angular build
   |
 SQLAlchemy + Alembic
   |
 PostgreSQL
```

Preserve separate local and production Docker Compose configurations, development hot reload, health checks, test targets, migrations, database backups, and Makefile commands. For local development use an independent host port (e.g. 8004). Restrict unauthenticated access to localhost, trusted LAN, or VPN.

### Proposed repository layout

```text
hiking-meals/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── api/routes/{foods,recipes,templates,trips,analytics,imports}.py
│   │   ├── core/config.py
│   │   ├── db/{base,session}.py
│   │   ├── db/models/
│   │   ├── schemas/
│   │   └── services/
│   ├── alembic/versions/
│   ├── tests/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── alembic.ini
├── frontend/
│   ├── src/app/
│   │   ├── core/{models,services}/
│   │   ├── features/{dashboard,foods,recipes,templates,trips,imports,comparisons}/
│   │   └── shared/{components,utils}/
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
├── scripts/{deploy-prod,backup-db,restore-db}.sh
├── docker-compose.yml
├── docker-compose.local.yml
├── Caddyfile
├── Caddyfile.local
├── Makefile
├── .env.example
├── AGENTS.md
└── README.md
```

### Backend layering

- **Routes:** HTTP status, request/response validation, dependency injection; keep thin.
- **Pydantic schemas:** Explicit typed request and response contracts.
- **Services:** Authoritative nutrition calculations, template materialization, trip aggregation, imports, comparisons.
- **SQLAlchemy models:** Relationships and constraints; use Alembic migrations.
- **Database:** Transactional session lifecycle, migrations, seed and backup tools.

### Frontend layering

Feature-based Angular components, typed API services, Reactive Forms, Angular CDK for drag/drop, ECharts for charts. Use local signals/state for presentation; avoid introducing a large state-management framework unless needed.

## 3. Data model

Use PostgreSQL `NUMERIC` and Python `Decimal` for nutrient and weight calculations; do not use floating-point intermediates for authoritative calculations. Store nutrition per 100 grams and allow users to enter nutrition per serving. Use integer primary keys, foreign keys, timestamps, appropriate unique/check constraints, and explicit sort orders.

| Table | Main fields / responsibility |
|---|---|
| `foods` | id, name, brand, category, serving_g, kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, sodium_mg_per_100g, notes, archived_at |
| `recipes` | id, name, description, default_portion_g, notes, archived_at |
| `recipe_ingredients` | id, recipe_id, food_id, quantity_g, sort_order |
| `day_templates` | id, name, description, target_kcal, target_protein_g, target_carbs_g, target_fat_g |
| `template_meals` | id, template_id, meal_type, name, sort_order |
| `template_meal_items` | id, meal_id, food_id or recipe_id, quantity_g, sort_order |
| `trips` | id, name, start_date, end_date, status, notes, source_template_id, revision |
| `trip_days` | id, trip_id, day_number, date, label, target_kcal, notes |
| `meals` | id, trip_day_id, meal_type, name, sort_order |
| `meal_items` | id, meal_id, food_id or recipe_id, quantity_g, nutrition_snapshot JSONB, sort_order |
| `import_jobs` | id, filename, source_hash, status, warnings, created_at |

Require exactly one food or recipe reference per meal item. Initially disallow recipes nested within recipes to keep ingredient expansion simple. Archive library items rather than hard-deleting those used by saved plans.

### Template semantics

1. A representative-day template contains meal groups and their food/recipe items.
2. Creating a trip from a template **copies** meals and items into each selected trip day in one transaction.
3. Editing one trip day never silently changes the template or another day.
4. Provide explicit actions to duplicate a day or copy its meals to selected days.
5. Each trip meal item stores a snapshot of its nutritional composition at insertion, so later library edits do not silently rewrite historical plans. Recipes are resolved to calculated nutrition snapshots.
6. Offer an explicit **Refresh nutrition from library** action.
7. Keep the representative day and actual average trip day as separate concepts and API fields.

## 4. Nutrition calculations and units

For nutrient value `n100` per 100 g and quantity `q` in grams:

`n(q) = q * n100 / 100`

- Trip calories = sum of calories for every meal item across all trip days.
- Trip edible food weight = sum of all meal item quantities in grams.
- Calorie density = trip calories / edible food grams (null if denominator is zero).
- Average kcal/day = trip calories / number of calendar days (document how partial days are handled).
- Representative-day nutrition = totals from the selected day template, **not** trip totals divided by trip length.
- Recipes = sum of ingredient nutrition; scale to portion sizes.
- Distinguish edible food weight, packaging weight, and water obtained on trail.
- Keep labeled calorie values as entered; 4/4/9 macro-derived calories are a fallback, not a forced replacement.
- Round at API presentation boundaries, not during intermediate aggregation.
- Allow per-serving and per-gram editing, converting both to the same stored gram quantity.

Return separate `totals`, `daily_average`, `representative_day`, `by_day`, `by_meal`, and `macros` fields in summary responses. Return null for undefined ratios rather than zero or infinity.

## 5. API endpoints

All endpoints are prefixed with `/api` and follow existing FastAPI/Pydantic conventions.

| Method | Endpoint | Behavior |
|---|---|---|
| GET | `/api/health` | Health check |
| GET/POST | `/api/foods` | Search, filter, sort, paginate/create foods |
| GET/PATCH/DELETE | `/api/foods/{id}` | Retrieve/edit/archive food |
| GET/POST | `/api/recipes` | List/create recipes |
| GET/PATCH/DELETE | `/api/recipes/{id}` | Retrieve/edit/archive recipe |
| GET/POST | `/api/day-templates` | List/create templates |
| GET/PATCH/DELETE | `/api/day-templates/{id}` | Manage template |
| PUT | `/api/day-templates/{id}/meals` | Atomic template meal replacement |
| GET/POST | `/api/trips` | List/create trips |
| GET/PATCH/DELETE | `/api/trips/{id}` | Manage trip |
| POST | `/api/trips/{id}/duplicate` | Clone complete trip |
| GET | `/api/trips/{id}/days` | List planned days |
| PUT | `/api/trips/{id}/days/{day_id}/meals` | Atomic day meal replacement |
| POST | `/api/trips/{id}/days/{day_id}/copy-to-days` | Explicitly propagate day to selected days |
| GET | `/api/trips/{id}/summary` | Trip and normalized totals |
| GET | `/api/trips/{id}/nutrition-by-day` | Daily chart data |
| GET | `/api/trips/{id}/nutrition-by-meal` | Meal chart data |
| GET | `/api/trips/{id}/packing-list` | Consolidated food/ingredient quantities |
| POST | `/api/analytics/compare` | Compare selected trip IDs and normalization |
| POST | `/api/imports/preview` | Parse workbook; no persistent trip writes |
| POST | `/api/imports/commit` | Validate corrections and atomically import |
| GET | `/api/export/trips/{id}` | JSON export |
| GET | `/api/export/trips/{id}/packing-list.csv` | CSV export |

Use complete ordered meal lists for atomic meal replacement. Validate all input before applying. Include `revision` in trip writes and reject stale revisions with HTTP 409. Make API errors structured and actionable.

## 6. Angular screens and editing UX

### Dashboard (`/`)

List saved trips with names, dates, total food calories and weight, average kcal/day, representative kcal/day, kcal/g, and actions to create, duplicate, archive, and compare trips.

### Trip planner (`/trips/:id`)

Tabs or sections for Overview, Meal Planner, Packing List and Notes. Day selector plus representative-day/full-trip toggle. Summary cards and chart panels.

**Visual meal builder:** Expandable breakfast/lunch/dinner/snacks, searchable food/recipe picker, gram or serving quantity controls, drag/drop between meals, reorder, duplicate/copy, and immediate totals.

**Spreadsheet-style editor:** Editable cells, keyboard navigation, tab-separated paste, sort/filter, and bulk editing. Both editors must use the same Angular draft state and not discard edits on mode switches.

**Autosave:** Optimistic local edits, ~500–800 ms debounce, `clean → dirty → saving → saved/error` status, retry on failure, stale-response protection, and local undo. Preserve unsaved changes if API requests fail. Use server revisions to detect conflicts across tabs.

### Food library (`/foods`)

Searchable, sortable table with category, kcal/100g, macros, kcal/g and serving size. Create/edit/archive forms; display nutrition per 100g or per serving.

### Recipes (`/recipes`)

Build recipes from foods, edit ingredient quantities, calculate recipe and portion totals, and reuse recipes as meal items.

### Day templates (`/templates`)

Create, duplicate and edit representative hiking days and their nutrition targets. Existing trips remain independent.

### Compare (`/compare`)

Select two or more trips. Explicit normalization mode: **total trip**, **average calendar day**, or **representative hiking day**. Show side-by-side kcal, weight, density, protein, carbs, fat and meal distribution.

### Imports (`/imports`)

Wizard: upload → parse → preview → match foods/correct values → reconcile totals → commit.

## 7. Excel import — early-release requirement

Use `openpyxl`. Initially support the known structure of the provided *Cape Breton Sea Wall.xlsx*; do not attempt arbitrary workbook intelligence in the MVP. The workbook has distinct **full-trip**, **normalized representative-day**, and **post-trip review** sections. Import full-trip and representative-day quantities separately, without assuming one is a mathematical division of the other.

Import process:

1. Validate `.xlsx` type and size; parse worksheets and relevant cell values.
2. Detect section headings, meals, food rows, quantities, units, calorie/macro columns, and totals.
3. Recompute totals from parsed item data; `openpyxl` cannot evaluate Excel formulas and cached formula values may be absent.
4. Preview proposed foods, templates, trips, and unresolved issues without committing.
5. Match food names to library entries, allow corrections, and warn about missing weight/calories, ambiguous units, duplicate items, and mismatched totals.
6. Commit in one database transaction after validating all corrections. Do not leave partially created plans on failure.
7. Use a file hash to detect duplicate imports and warn before duplicating records.
8. Preserve historical post-trip review as notes/reference until consumption tracking is implemented.

**Important:** Do not fabricate missing macros. Preserve unknown values as unknown and show them explicitly.

Regression-test the importer against the actual workbook fixture when available.

## 8. Analytics and packing lists

Use ECharts for:

- Calorie distribution by meal (stacked/grouped bars).
- Protein/carbs/fat by meal or day, with grams and calorie contribution options.
- Calories and food weight per day across the trip.
- Calorie density scatter: food weight versus kcal/g; clicking a point selects the food.
- Remaining carried food weight after each day.
- Food category contribution and cross-trip comparisons.

Packing list: consolidate food quantities across days; expand recipe ingredients for shopping/packing; keep recipes as logical items in the planner. Include grams, servings, calories, optional packaging weight, and meal allocation. Provide CSV and print-friendly export, plus JSON trip export.

## 9. Testing, CI and deployment

### Backend tests (pytest)

- Food CRUD and validation.
- Gram/serving scaling, macro aggregation and Decimal precision.
- Recipe calculations and portion scaling.
- Template materialization and day independence.
- Snapshot stability after library edits and explicit refresh behavior.
- Trip average versus representative-day distinction.
- Zero-weight density behavior.
- Atomic meal updates and stale-revision conflicts.
- Workbook parsing, formula-cache gaps, import warnings, duplicate detection, and rollback.
- Packing aggregation and comparison normalization.
- PostgreSQL-specific constraints and Alembic migrations (integration tests).

### Frontend tests (Vitest)

- Food/recipe forms and validation.
- Quantity conversion and nutrition display.
- Synchronization between visual and table editor.
- Keyboard navigation, paste, drag/drop and day duplication.
- Autosave, retry, conflict and navigation behavior.
- Import preview and correction UI.
- Trip comparison selection and empty/error states.

Add a small Playwright E2E suite for create trip → edit meals → save → reload → compare, and import workbook → reconcile → commit.

### Deployment

Production Compose services: `postgres`, `backend`, `frontend`, `caddy`. Angular compiled and served by Nginx; Caddy routes `/api/*` to FastAPI and other requests to frontend. Use named database volumes, health checks and Alembic migrations before backend readiness. Provide `.env.example`, no committed secrets, backup-before-deploy and tested restore procedure. CI runs backend lint/tests, frontend lint/tests/build, and migration checks; deployment is manual.

### Makefile targets

```bash
make up
make down
make logs
make migrate
make seed
make test
make test SERVICE=backend
make test SERVICE=frontend
make build
make deploy
make backup
make restore
```

Preserve existing `exercise-log` command and test-mode conventions where practical.

## 10. Ordered implementation task breakdown

### Phase 1 — Repository bootstrap (estimate: 4–7 focused hours)

- [ ] Inspect actual `exercise-log` raw source files for Docker, Caddy, backend/frontend layout, Makefile and testing patterns.
- [ ] Create independent `hiking-meals` repository and structure.
- [ ] Initialize FastAPI entry point, configuration, `/api/health`.
- [ ] Initialize Angular shell, routing and typed API client.
- [ ] Configure PostgreSQL, SQLAlchemy, Alembic and first migration.
- [ ] Configure local/production Compose, Dockerfiles, Caddy and Nginx.
- [ ] Add Makefile, pytest, Vitest, GitHub Actions, README and AGENTS.md.
- [ ] Verify clean startup, health check, migrations and test runners.

### Phase 2 — Food library and nutrition (6–10 hours)

- [ ] Implement food models, migration, schemas and constraints.
- [ ] Implement Decimal nutrition calculation service and unit tests.
- [ ] Implement food CRUD, archive, search, sort and pagination.
- [ ] Build Angular food library, search/filter and edit forms.
- [ ] Support serving/grams/per-100g entry and conversions.
- [ ] Test validation, precision, empty and invalid values.

### Phase 3 — Recipes, templates and trips (12–18 hours)

- [ ] Implement recipes, ingredients, CRUD and nutrition calculations.
- [ ] Implement day templates, template meals and items.
- [ ] Implement trips, days, meals, items and nutrition snapshots.
- [ ] Materialize template into independently editable trip days transactionally.
- [ ] Implement trip CRUD, duplication, day copy and archive.
- [ ] Implement trip/day/meal aggregation and normalization.
- [ ] Test isolation, historical snapshot stability and transactions.

### Phase 4 — Dual-mode planner (12–20 hours)

- [ ] Build trips dashboard and create-trip flow.
- [ ] Build trip overview, day selector and summary cards.
- [ ] Build visual meal builder with searchable picker and drag/drop.
- [ ] Implement quantity controls, duplicate/copy operations.
- [ ] Build table editor with inline edits, keyboard navigation and paste.
- [ ] Synchronize both modes through one shared draft state.
- [ ] Implement autosave, revision conflict, retry and undo.
- [ ] Test editor synchronization and save failure handling.

### Phase 5 — Spreadsheet import (8–14 hours)

- [ ] Build `openpyxl` parser for known workbook structure.
- [ ] Identify trip-total, representative-day and review sections.
- [ ] Parse items, units and nutrition; recompute totals.
- [ ] Flag missing/ambiguous values and spreadsheet discrepancies.
- [ ] Implement food matching, duplicate detection and preview API.
- [ ] Build upload, preview, correction and commit UI.
- [ ] Commit all records atomically.
- [ ] Add regression tests using original workbook fixture.

### Phase 6 — Analytics and packing (7–12 hours)

- [ ] Implement calorie, macro and daily charts.
- [ ] Add density scatter and remaining food weight chart.
- [ ] Implement normalized multi-trip comparison API and UI.
- [ ] Implement consolidated packing list and recipe expansion.
- [ ] Add JSON/CSV export and print-friendly view.
- [ ] Test comparison, packing aggregation and chart data.

### Phase 7 — Release hardening (4–8 hours)

- [ ] Add E2E tests for create/edit/import/compare workflows.
- [ ] Verify migrations from a clean database.
- [ ] Adapt deployment script, backup and restore; test restore.
- [ ] Polish responsive layout, accessibility and error/empty states.
- [ ] Finalize deployment guide, schema docs and import limitations.

**Estimated total:** 53–89 focused development hours; rough planning estimate only.

## 11. Release acceptance criteria

- [ ] Clean checkout runs with Docker Compose and health check passes.
- [ ] Migrations, backend tests and frontend tests pass.
- [ ] Foods and recipes can be created, edited and reused.
- [ ] Representative-day template creates independently editable trip days.
- [ ] Both meal editors work and remain synchronized.
- [ ] Trip total, daily average and representative-day metrics are accurate and distinct.
- [ ] Cape Breton Sea Wall workbook imports through preview, correction and reconciliation.
- [ ] Import failures do not leave partial records.
- [ ] Multiple trips can be saved, duplicated and compared.
- [ ] Packing lists and JSON/CSV exports work.
- [ ] Database backup and restore are tested.
- [ ] App works without external services and is restricted to private access.

## 12. Explicitly deferred features

Actual consumption and leftovers, barcode lookup, nutrition-label scanning, external food databases, cloud sync, offline mobile mode, multi-user auth, automated meal optimization and hiking energy-expenditure estimation.

## 13. Instructions for the implementation agent

1. Inspect actual public `exercise-log` source files before copying conventions; raw GitHub URLs are preferred.
2. Implement in phase order and keep the application runnable and tested at every phase boundary.
3. Keep `hiking-meals` fully independent of `exercise-log` at runtime.
4. Prioritize nutrition correctness, snapshot stability, import atomicity and clear normalization semantics.
5. Avoid inventing missing spreadsheet macros or silently overriding user-supplied nutrition.
6. Keep migrations, tests, README and AGENTS.md updated as features land.
7. Do not expand scope into deferred features without explicit approval.
