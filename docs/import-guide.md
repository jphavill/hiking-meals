# Workbook import contract and limitations

**The actual `Cape Breton Sea Wall.xlsx` was not provided.** The included fixture is synthetic,
not a copy or a reconstruction of that workbook. Its exact layout still needs validation against
the original file before claiming Cape Breton release acceptance.

## Supported layout

Separate worksheets or sections within one worksheet can be used. Start a section with one of:

- `Full trip` / `Trip total` / `Whole trip`
- `Representative day` / `Normalized` / `Per day`
- `Post-trip review` (all subsequent content retained as notes)

Each food section needs a header row:

| Food | Weight (g) | Calories | Protein (g) | Carbs (g) | Fat (g) | Meal | Day |
|---|---|---|---|---|---|---|---|
| Rolled oats | 200 | 800 | | | | breakfast | 1 |

- Values are **row totals**, not per-100g values. Optional `Serving (g)` describes serving weight.
- Alternative quantity columns: `Quantity`, `Unit`, optional `Serving (g)`. Units are g, kg,
  or servings with a known gram serving weight. Packages/ounces/unknown units require correction.
- Meal can be breakfast/lunch/dinner/snacks/other, or a standalone meal heading below the header.
- A `Total`/`Grand total`/`Day total` row is a reconciliation reference. Meal subtotals are ignored.
- No automatic arbitrary worksheet or column guessing. Unsectioned worksheets are skipped.
- Limits: 10 MiB uploaded, 50 MiB expanded XML, 20 worksheets, 10,000 rows/100 columns per sheet,
  5,000 parsed foods. `.xls`, encrypted files and macros are unsupported. Excel formulas are never executed.

Run `source .venv/bin/activate && python scripts/create-example-workbook.py` to regenerate the
small synthetic fixture in `frontend/e2e/fixtures/sections.xlsx`.

## Preview and correction

Preview writes nothing to the database. Correct names, grams, nutrients and **calendar day assignments**.
Full-trip quantities are not divided automatically. For repeated daily allocations, split rows before
uploading or edit/copy the resulting saved days, checking that full-trip totals still reconcile.
Representative-day rows are independently entered and create a separate reusable template.

Unknown macros stay null. An explicitly entered calorie value is retained even if 4/4/9 differs.
If calories are missing and all three macros are known, 4/4/9 is used as fallback. A matched food
does not silently fill missing nutrition: select **Use library nutrition** explicitly to do that.
When worksheet composition differs from a selected library food, a separate historical food variant
is created rather than changing the existing library or corrupting template nutrition.

Recomputed totals and original workbook totals are displayed independently. Use **Recalculate corrected totals**
to run the server's authoritative calculation, including explicit library substitutions, before acknowledging.
Changing a row invalidates that reconciliation. Missing formula caches
are not interpreted as zero. Review discrepancies, unknown values and duplicate rows, then acknowledge
reconciliation. Explicit library substitutions are also revalidated by the server at commit.

Commit validates everything, then creates foods, template, trip, snapshots and an import-job record
in one transaction. Any error rolls the whole operation back. A SHA-256 file hash warns about previous
imports; repeating an import requires explicit duplicate confirmation. Concurrent equal-hash imports
are serialized in PostgreSQL. Post-trip review is plain notes, not consumption data.
