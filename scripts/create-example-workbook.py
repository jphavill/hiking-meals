"""Generate the synthetic regression fixture. This is NOT the user's real workbook."""
from pathlib import Path
from openpyxl import Workbook

workbook = Workbook()
sheet = workbook.active
sheet.title = 'Synthetic Cape Breton layout'
for row in [
    ['Full trip'], ['Food', 'Weight (g)', 'Calories', 'Meal', 'Day'],
    ['Example oats', 200, 800, 'breakfast', None], ['Example nuts', None, '=B4*6', 'snacks', None],
    ['Total', 300, 1400], ['Representative day'], ['Food', 'Weight (g)', 'Calories', 'Meal'],
    ['Example oats', 60, 240, 'breakfast'], ['Total', 60, 240],
    ['Post-trip review'], ['Too many oats. Review notes only; no consumption tracking.'],
]:
    sheet.append(row)
destination = Path(__file__).resolve().parents[1] / 'frontend/e2e/fixtures/sections.xlsx'
destination.parent.mkdir(parents=True, exist_ok=True)
workbook.save(destination)
print(destination)
