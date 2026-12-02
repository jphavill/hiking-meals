# Workbook import guide

## Supported layout

Put the section heading in the first cell of a row directly above the column headers. Sections can
share a worksheet or use separate worksheets named for the section. Case, spacing and hyphens are
flexible. Plain worksheet ranges and Excel tables both work.

| Heading to use | What it imports | Other accepted headings |
|---|---|---|
| Full Trip | Food totals for the whole trip | Trip Total, Whole Trip |
| Typical Day | An independent one-day template | Representative Day, Normalized to 1 Day, Normalized, Per Day |
| Post-Trip Review | Trip notes | Postgame Review |

| Food | Weight (g) | Calories | Protein (g) | Carbs (g) | Fat (g) | Meal |
|---|---|---|---|---|---|---|
| Rolled oats | 200 | 800 | | | | breakfast |

- `Weight (g)` and `Calories` contain the **row totals**. Optional `Serving (g)` describes serving weight.
- Alternative quantity columns: `Quantity`, `Unit`, optional `Serving (g)`. Units are g, kg,
  or servings with a known gram serving weight. Packages/ounces/unknown units require correction.
- Use `Meal` or a standalone meal heading below the header. Breakfast, lunch, dinner, snacks and other
  are supported. Supper maps to dinner.
- A `Total`/`Grand total`/`Day total` row is a reconciliation reference. Meal subtotals are ignored.
- Upload an `.xlsx` up to 10 MiB (50 MiB expanded XML). The importer supports up to 20 worksheets,
  10,000 rows and 100 columns per sheet, and 5,000 food rows. Excel formulas are never executed.

### Serving columns and Cape Breton layout

Use `Food`, `Cal/serving`, `g/serving` and `# servings` to enter per-serving values. The importer
multiplies both per-serving values by the serving count. Optional `Total Cals` and `Total Weight`
cells are compared with those calculations when saved values are available.

The original Cape Breton workbook uses Excel tables named `SeaWall`, `SeaWall_Normalized` and
`SeaWall_Postgame`, with food names under `Column 1`. These table names identify the sections when
a visible heading is absent and the serving columns match. Overall calorie and weight figures below
the tables are used for reconciliation. A post-trip review preserves the original entries as notes
and flags a difference between the recorded overall figures and the sum of its food rows.

Run `source .venv/bin/activate && python scripts/create-example-workbook.py` to regenerate the
small synthetic fixture in `frontend/e2e/fixtures/sections.xlsx`. The original workbook is kept outside the repository.

## Preview and correction

Correct names, weights and nutrients in the preview. The import form repeats the same meals on each
selected calendar date and divides full-trip row quantities as evenly as storage precision allows.
Representative-day rows create an independent reusable template.

Unknown macros stay null. An explicitly entered calorie value is retained even if 4/4/9 differs.
If calories are missing and all three macros are known, 4/4/9 is used as fallback. A matched food
does not silently fill missing nutrition: select **Use library nutrition** explicitly to do that.
When worksheet composition differs from a selected library food, a separate historical food variant
is created rather than changing the existing library or corrupting template nutrition.

Each preview table shows its total calories, total weight and calories per gram. Original workbook
totals appear below those figures when available. Use **Recalculate corrected totals**
to run the server's authoritative calculation, including explicit library substitutions, before acknowledging.
Changing a row invalidates that reconciliation. Missing formula caches
are not interpreted as zero. Review discrepancies, unknown values and duplicate rows, then acknowledge
reconciliation. Explicit library substitutions are also revalidated by the server at commit.

Commit validates everything, then creates foods, template, trip, snapshots and an import-job record
in one transaction. Any error rolls the whole operation back. A SHA-256 file hash warns about previous
imports; repeating an import requires explicit duplicate confirmation. Concurrent equal-hash imports
are serialized in PostgreSQL. Post-trip review is plain notes, not consumption data.
