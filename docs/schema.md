# Data and calculation contracts

- Integer IDs, foreign keys, UTC timestamps; weights/nutrients are PostgreSQL `NUMERIC(18,8)`.
- `foods`: label nutrition per 100 g; nullable nutrients represent unknown values. Serving size is optional.
- `recipes` → ordered `recipe_ingredients` → foods. No nested recipes. Recipes are dry ingredient sums;
  no cooking yield, water loss or gain is inferred. Optional default portion sets serving-based quantities.
- `day_templates` → ordered `template_meals` → `template_meal_items`.
- `trips` → `trip_days` → ordered `meals` → ordered `meal_items`.
- Meal items enforce exactly one food/recipe reference. Gram, packaging and trail-water weights are separate.
- Trip items store JSONB nutrition/ingredient/name/serving snapshots. Existing snapshots survive quantity edits,
  reorders, day copies, trip clones and library archives. Recipe packing expansion uses these snapshots too.
- A trip also stores a representative-template snapshot. Template/library changes never silently alter it.
  **Refresh nutrition from library** explicitly refreshes both item nutrition and the selected representative day.
- Library DELETE is archive. Trip DELETE archives. Existing plans remain readable. Source template IDs remain valid.
- `import_jobs` stores file SHA-256, filename, commit status and original warnings. Preview creates no records.

All nutrition arithmetic uses Python Decimal without floating-point intermediates. For a quantity q:
`nutrient = q × per100 / 100`. Missing nutrition propagates as unknown for that nutrient, rather than a misleading
partial sum. Empty plans have zero totals and undefined (null) density. Recipe per100 uses the sum of ingredient
weights, and portion nutrition scales that composition. Label calories take precedence over 4/4/9 fallback.

API summary fields:

- `totals`: sum of every actual planned calendar day.
- `daily_average`: totals divided by inclusive start/end calendar day count; arrival/departure days each count as one.
- `representative_day`: selected template's snapshotted name, totals and meal distribution, or null.
- `by_day`, `by_meal`, `macros`: distinct breakdowns. Macro calorie contribution does not replace labeled calories.
- `kcal_per_g`: kcal / edible grams, excluding packaging and trail water. Null for zero grams or unknown kcal.

Presentation metrics are decimal strings rounded to four places. Snapshots preserve full Decimal calculation
precision; library inputs/storage support eight decimal places. Do not use rounded API metrics as calculation inputs.

Food writes accept `nutrition_basis: per_100g | serving | gram` (default `per_100g`). The nutrient fields then
contain values in the selected basis; the server converts with Decimal into persisted per-100g fields.
Per-serving writes must include `serving_g`. The UI clears nutrient entry fields when changing basis so it never
silently rescales a previously rounded label. Serving-to-gram editor input uses decimal arithmetic too.

## Writes and conflicts

All existing-trip writes require `revision` (including duplication, copy, refresh, notes, archive).
Compare-and-swap increments it atomically in the same transaction; stale writes return HTTP 409 with
`error.code = stale_revision`. Meal PUT takes complete, ordered meal/item lists. Existing item IDs must belong
to the edited day and be unique; omit IDs for new items. Snapshot JSON is not accepted from clients.

API errors have `{"error":{"message":"...","fields":[{"path":"...","message":"..."}]}}`;
`fields` and `code` are optional. OpenAPI contracts are available at `/api/openapi.json` and `/api/docs`.
Trip dates are immutable after creation to prevent accidental deletion of planned days; create/duplicate a plan
for a new date range. Day labels/targets/notes may be edited independently through the day PATCH endpoint.
