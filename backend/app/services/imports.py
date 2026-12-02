"""Read known workbook layouts without evaluating Excel formulas."""
import hashlib
import re
from collections import defaultdict
from io import BytesIO
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile

from defusedxml.common import DefusedXmlException
from defusedxml.ElementTree import fromstring
from fastapi import HTTPException
from openpyxl import load_workbook
from openpyxl.packaging.relationship import get_dependents, get_rels_path
from openpyxl.utils.cell import range_boundaries
from openpyxl.utils.exceptions import InvalidFileException
from sqlalchemy import select, text

from app.core.config import settings
from app.db.models import Food, ImportJob
from app.schemas.foods import FoodCreate
from app.schemas.imports import ImportRow, SectionTotal
from app.schemas.planning import ItemIn, MealIn, TemplateIn, TripIn
from app.services.library import active, create_food
from app.services.nutrition import (
    FOOD_FIELDS,
    NUTRIENTS,
    ZERO,
    aggregate,
    decimal,
    food_composition,
    present,
    scale,
)
from app.services.planning import build_meals, create_trip, summary, write_template

ALIASES = {
    "food": "name", "food name": "name", "item": "name", "name": "name", "description": "name",
    "weight": "quantity_g", "weight g": "quantity_g", "grams": "quantity_g", "weight grams": "quantity_g",
    "quantity g": "quantity_g", "total weight g": "quantity_g", "quantity": "quantity", "qty": "quantity",
    "unit": "unit", "units": "unit", "calories": "kcal", "kcal": "kcal", "energy kcal": "kcal",
    "total calories": "kcal", "protein": "protein_g", "protein g": "protein_g", "carbs": "carbs_g",
    "carbs g": "carbs_g", "carbohydrates": "carbs_g", "fat": "fat_g", "fat g": "fat_g",
    "sodium mg": "sodium_mg", "serving g": "serving_g", "serving size g": "serving_g",
    "meal": "meal_type", "day": "day_number", "day number": "day_number",
}

SECTION_HEADINGS = {
    "full_trip": {"full trip", "trip total", "whole trip"},
    "representative_day": {
        "typical day", "representative day", "representative", "normalized to 1 day", "normalised to 1 day",
        "normalized", "normalised", "per day", "daily plan", "sea wall normalized to 1 day",
    },
    "review": {"post trip review", "postgame review", "post game review", "post trip", "review",
               "actual consumption", "sea wall post game review"},
}
LEGACY_TABLE_SECTIONS = {
    "seawall": "full_trip", "seawall normalized": "representative_day", "seawall postgame": "review",
}
SERVING_ALIASES = {
    **ALIASES, "column 1": "name", "cal serving": "kcal_per_serving", "kcal serving": "kcal_per_serving",
    "calories serving": "kcal_per_serving", "g serving": "serving_g", "grams serving": "serving_g",
    "servings": "servings", "total cals": "kcal", "total weight": "quantity_g",
}
SERVING_FIELDS = {"name", "kcal_per_serving", "serving_g", "servings"}
OVERALL_FIELDS = {"overall cals": "kcal", "overall calories": "kcal",
                  "overall weight": "edible_g", "overal weight": "edible_g"}
MEAL_ALIASES = {"breakfast": "breakfast", "lunch": "lunch", "dinner": "dinner", "supper": "dinner",
                "snacks": "snacks", "snack": "snacks", "other": "other"}
TOTAL_FIELDS = {"kcal": "kcal", "edible_g": "quantity_g"}
MAX_SHEET_ROWS = 10000
MAX_SHEET_COLS = 100
WEIGHT_INCREMENT = decimal("0.00000001")


def normalized(value):
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def section_kind(value):
    name = normalized(value)
    return next((kind for kind, headings in SECTION_HEADINGS.items() if name in headings), None)


def legacy_tables(workbook, ws):
    """Read only table metadata, keeping the worksheet itself in streaming mode."""
    archive = workbook._archive
    rels_path = get_rels_path(ws._worksheet_path)
    tables = defaultdict(list)
    if rels_path not in archive.namelist():
        return tables
    for rel in get_dependents(archive, rels_path):
        if not rel.Type.endswith("/table") or rel.TargetMode == "External":
            continue
        table = fromstring(archive.read(rel.target))
        section = LEGACY_TABLE_SECTIONS.get(normalized(table.get("displayName") or table.get("name")))
        if section is None:
            continue
        first_col, first_row, last_col, last_row = range_boundaries(table.attrib["ref"])
        if None in (first_col, first_row, last_col, last_row):
            raise ValueError("An Excel table has an invalid cell range.")
        tables[first_row].append((first_col - 1, last_col - 1, last_row, section))
    return tables


def header_columns(cells, aliases):
    return {aliases[label]: i for i, cell in enumerate(cells) if (label := normalized(cell)) in aliases}


def number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        candidate = decimal(str(value).replace(",", ""))
        return candidate if candidate.is_finite() and candidate >= 0 else None
    except Exception:
        return None


def serving_totals(data, issues):
    servings = number(data.get("servings"))
    if servings is None:
        issues.append("Provide a valid serving count to calculate item totals.")
    for field, rate_field, unit in [("kcal", "kcal_per_serving", "kcal"), ("quantity_g", "serving_g", "g")]:
        rate = number(data.get(rate_field))
        total = rate * servings if rate is not None and servings is not None else None
        saved = number(data.get(field))
        if total is not None and saved is not None and abs(total - saved) > decimal("0.00000001"):
            issues.append(f"Workbook row total ({saved:g} {unit}) differs from the serving calculation ({total:g} {unit}).")
        data[field] = total


def review_summary(source, items, recorded, warnings):
    def display(values):
        return " · ".join(f"{values[key].normalize():,f} {unit}" if values[key] is not None else f"{unit} unknown"
                          for key, unit in [("kcal", "kcal"), ("edible_g", "g")])

    calculated = {}
    for field in TOTAL_FIELDS:
        values = [row[field] for row in items]
        calculated[field] = sum(values, ZERO) if all(value is not None for value in values) else None
    summary = f"{source} Post-trip review recorded {display(recorded)}. Food rows add up to {display(calculated)}."
    if any(recorded[key] is not None and calculated[key] is not None
           and abs(recorded[key] - calculated[key]) > decimal("0.5") for key in TOTAL_FIELDS):
        warnings.append(f"{summary} Check which food rows the workbook totals include.")
    return summary


def recompute(rows):
    result = {}
    for section in ["full_trip", "representative_day"]:
        selected = [r for r in rows if r.section == section and not r.excluded]
        nutrition = aggregate({key: getattr(r, key) for key in NUTRIENTS} for r in selected)
        grams = None if any(r.quantity_g is None for r in selected) else sum((r.quantity_g for r in selected), ZERO)
        result[section] = {
            **nutrition,
            "edible_g": grams,
            "kcal_per_g": nutrition["kcal"] / grams if grams and nutrition["kcal"] is not None else None,
        }
    return result


def effective_nutrition(db, row):
    food = active(db, Food, row.food_id) if row.food_id else None
    if row.use_library_nutrition:
        if food is None or food_composition(food)['kcal'] is None:
            raise HTTPException(422, f"{row.source}: select a library food with known calories.")
        nutrition = scale(food_composition(food), row.quantity_g) if row.quantity_g else {n: None for n in NUTRIENTS}
    else:
        nutrition = {n: getattr(row, n) for n in NUTRIENTS}
        if nutrition['kcal'] is None and all(nutrition[n] is not None for n in ['protein_g', 'carbs_g', 'fat_g']):
            nutrition['kcal'] = nutrition['protein_g'] * 4 + nutrition['carbs_g'] * 4 + nutrition['fat_g'] * 9
    return food, nutrition


def reconcile(db, rows):
    effective = []
    for row in rows:
        if row.excluded:
            continue
        _, nutrition = effective_nutrition(db, row)
        effective.append(row.model_copy(update=nutrition))
    return present(recompute(effective))


def preview(db, filename, content):
    if not filename.lower().endswith('.xlsx'):
        raise HTTPException(422, "Upload an .xlsx workbook, not .xls or .csv.")
    if len(content) > settings.max_upload_bytes:
        raise HTTPException(413, "Workbook exceeds the 10 MiB upload limit.")
    try:
        with ZipFile(BytesIO(content)) as archive:
            if len(archive.infolist()) > 2000 or sum(i.file_size for i in archive.infolist()) > 50 * 1024 * 1024:
                raise HTTPException(413, "Workbook expanded size exceeds the safety limit.")
        formulas = load_workbook(BytesIO(content), data_only=False, read_only=True, keep_links=False)
        values = load_workbook(BytesIO(content), data_only=True, read_only=True, keep_links=False)
    except HTTPException:
        raise
    except (BadZipFile, ValueError, KeyError, OSError, InvalidFileException, ParseError, DefusedXmlException) as exc:
        raise HTTPException(422, "This file is not a readable .xlsx workbook.") from exc
    warnings, rows, totals, review = [], [], [], []
    foods = db.scalars(select(Food).where(Food.archived_at.is_(None))).all()
    names = defaultdict(list)
    for food in foods:
        names[normalized(food.name)].append(food.id)
    try:
        if len(values.worksheets) > 20:
            raise HTTPException(413, "At most 20 worksheets are supported.")
        for ws in values.worksheets:
            if (ws.max_row or 0) > MAX_SHEET_ROWS or (ws.max_column or 0) > MAX_SHEET_COLS:
                raise HTTPException(413, "Worksheet exceeds 10,000 rows or 100 columns.")
            section, header, meal = section_kind(ws.title), {}, "other"
            table_starts = legacy_tables(values, ws)
            heading_pending, serving_layout, table_end = False, False, None
            overall_header, review_items = {}, []
            formula_ws = formulas[ws.title]
            sheet_label = re.sub(r'^Sheet([0-9]+)$', r'Sheet \1', ws.title)
            # Some writers omit worksheet dimensions. Stream actual rows and enforce limits
            # even when the declared dimensions are absent or smaller than the data.
            ws.reset_dimensions()
            formula_ws.reset_dimensions()
            for row_number, (cells, formula_cells) in enumerate(zip(ws.iter_rows(values_only=True), formula_ws.iter_rows(values_only=True)), 1):
                if row_number > MAX_SHEET_ROWS or max(len(cells), len(formula_cells)) > MAX_SHEET_COLS:
                    raise HTTPException(413, "Worksheet exceeds 10,000 rows or 100 columns.")
                nonempty = [c for c in cells if c is not None]
                if not nonempty and not (overall_header and any(c is not None for c in formula_cells)):
                    continue
                source = f"{sheet_label} row {row_number}"
                if table_end is not None and row_number > table_end:
                    header, table_end = {}, None
                heading = section_kind(nonempty[0]) if len(nonempty) == 1 else None
                if heading:
                    section, header, meal = heading, {}, "other"
                    heading_pending, serving_layout, table_end = True, False, None
                    overall_header, review_items = {}, []
                    continue
                serving_header = header_columns(cells, SERVING_ALIASES)
                is_serving_header = SERVING_FIELDS <= serving_header.keys()
                mapping = serving_header if is_serving_header else header_columns(cells, ALIASES)
                if is_serving_header:
                    for first_col, last_col, last_row, table_section in table_starts.get(row_number, ()):
                        if all(first_col <= mapping[key] <= last_col for key in SERVING_FIELDS):
                            if not heading_pending:
                                section, meal = table_section, "other"
                            table_end = last_row
                            review_items = []
                            break
                if section == 'review' and nonempty:
                    review.append(f"{source} " + " | ".join(str(c) for c in nonempty))
                if overall_header:
                    recorded = {key: number(cells[index]) if index < len(cells) else None
                                for key, index in overall_header.items()}
                    if section == 'review' and review_items:
                        review.append(review_summary(source, review_items, recorded, warnings))
                    elif section in ('full_trip', 'representative_day'):
                        totals.append(SectionTotal(source=source, section=section, **recorded))
                        if any(recorded[key] is None and index < len(formula_cells) and isinstance(formula_cells[index], str)
                               and formula_cells[index].startswith('=') for key, index in overall_header.items()):
                            warnings.append(f'{source} Workbook totals have a missing formula cache. Item totals are recomputed.')
                    overall_header = {}
                    continue
                overall = header_columns(cells, OVERALL_FIELDS)
                if section and TOTAL_FIELDS.keys() <= overall.keys():
                    overall_header = overall
                    continue
                if is_serving_header or ('name' in mapping and any(key in mapping for key in ('quantity_g', 'quantity', 'kcal'))):
                    header, serving_layout, heading_pending = mapping, is_serving_header, False
                    if section is None:
                        warnings.append(f"{source} Add a Full Trip or Typical Day heading above this table.")
                    continue
                first = normalized(nonempty[0])
                if first in MEAL_ALIASES and (len(nonempty) <= 2 or (section == 'review' and serving_layout)):
                    meal = MEAL_ALIASES[first]
                    continue
                if not header or section is None or (section == 'review' and not serving_layout):
                    continue
                data = {key: cells[index] if index < len(cells) else None for key, index in header.items()}
                name = str(data.get('name') or '').strip()
                if not name:
                    continue
                if 'total' in normalized(name).split():
                    # Only explicit section/grand totals, not meal subtotals, are reconciliation targets.
                    if section != 'review' and normalized(name) in ['total', 'grand total', 'trip total', 'full trip total', 'day total', 'representative day total', 'typical day total']:
                        totals.append(SectionTotal(source=source, section=section, kcal=number(data.get('kcal')), edible_g=number(data.get('quantity_g'))))
                        if any(isinstance(c, str) and c.startswith('=') for c in formula_cells):
                            warnings.append(f'{source}: workbook total contains formulas; missing caches stay unknown. Item totals are recomputed.')
                    continue
                issues = []
                if serving_layout:
                    serving_totals(data, issues)
                if section == 'review':
                    warnings.extend(f'{source} {issue}' for issue in issues)
                    review_items.append({key: data.get(field) for key, field in TOTAL_FIELDS.items()})
                    continue
                weight = number(data.get('quantity_g'))
                if weight is None and 'quantity' in data:
                    unit = normalized(data.get('unit'))
                    qty = number(data.get('quantity'))
                    serving = number(data.get('serving_g'))
                    if qty is not None and unit in ['g', 'gram', 'grams']:
                        weight = qty
                    elif qty is not None and unit in ['kg', 'kilogram', 'kilograms']:
                        weight = qty * 1000
                    elif qty is not None and unit in ['serving', 'servings'] and serving:
                        weight = qty * serving
                    else:
                        issues.append('Ambiguous quantity unit; enter total edible grams.')
                nutrients = {key: number(data.get(key)) for key in NUTRIENTS}
                if weight is None or weight == 0:
                    weight = None
                    issues.append('Missing positive edible weight.')
                if nutrients['kcal'] is None:
                    issues.append('Missing calories; correct or explicitly use matched library nutrition.')
                for key, index in header.items():
                    formula = formula_cells[index] if index < len(formula_cells) else None
                    if isinstance(formula, str) and formula.startswith('=') and data.get(key) is None:
                        issues.append(f'Formula cache missing for {key}; formulas are not evaluated.')
                meal_label = normalized(data.get('meal_type'))
                kind = MEAL_ALIASES.get(meal_label) if meal_label else meal
                if kind is None:
                    issues.append(f'Unrecognized meal {meal_label}. Assigned Other for correction.')
                    kind = 'other'
                matches = names[normalized(name)]
                if len(matches) > 1:
                    issues.append('Multiple library foods share this name; explicitly choose a match or create a historical variant.')
                day = number(data.get('day_number'))
                day_number = int(day) if day and day == int(day) and day <= 366 else None
                rows.append(ImportRow(source=source, section=section, meal_type=kind, name=name[:200], quantity_g=weight,
                    **nutrients, serving_g=number(data.get('serving_g')) or None,
                    food_id=matches[0] if len(matches) == 1 else None, day_number=day_number, issues=issues))
                if len(rows) > 5000:
                    raise HTTPException(413, "At most 5,000 food rows are supported.")
    except (ValueError, KeyError, TypeError, ParseError, DefusedXmlException) as exc:
        raise HTTPException(422, f'Workbook cells/structure are invalid or exceed supported precision. Correct the source values: {exc}') from exc
    finally:
        values.close()
        formulas.close()
    if not rows:
        raise HTTPException(422, "No supported food rows found. Add a Full Trip or Typical Day heading and Food, Weight (g), Calories columns. See the import guide.")
    seen = set()
    for row in rows:
        key = (row.section, row.day_number, row.meal_type, normalized(row.name))
        if key in seen:
            row.issues.append('Possible duplicate item; exclude it if unintended.')
        seen.add(key)
    calculated = recompute(rows)
    for total in totals:
        for field in ['kcal', 'edible_g']:
            expected, actual = getattr(total, field), calculated[total.section][field]
            if expected is not None and (actual is None or abs(expected - actual) > decimal('0.5')):
                warnings.append(f"{total.source}: {field} workbook={expected}, recomputed={actual}. Reconcile before commit.")
    source_hash = hashlib.sha256(content).hexdigest()
    duplicate = bool(db.scalar(select(ImportJob.id).where(ImportJob.source_hash == source_hash).limit(1)))
    if duplicate:
        warnings.append('This workbook has already been imported. Explicitly allow a duplicate to continue.')
    return {"filename": filename[:255], "source_hash": source_hash, "rows": rows, "totals": totals,
            "recomputed": present(calculated), "warnings": warnings, "review_notes": '\n'.join(review), "duplicate": duplicate}


def commit(db, data):
    # Serialize equal-hash imports in PostgreSQL, including concurrent first imports.
    if db.bind.dialect.name == 'postgresql':
        lock = int(data.source_hash[:15], 16)
        db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': lock})
    duplicate = db.scalar(select(ImportJob.id).where(ImportJob.source_hash == data.source_hash).limit(1))
    if duplicate and not data.allow_duplicate:
        raise HTTPException(409, "Workbook already imported. Explicit duplicate confirmation is required.")
    if not data.acknowledge_reconciliation:
        raise HTTPException(422, "Review corrected section totals and acknowledge reconciliation before committing.")
    rows = [r for r in data.rows if not r.excluded]
    if not any(r.section == 'full_trip' for r in rows):
        raise HTTPException(422, "At least one full-trip row is required.")
    count = (data.end_date - data.start_date).days + 1
    resolved = []
    # Validate every corrected row before persistent writes.
    for row in rows:
        if not row.name.strip() or not row.quantity_g:
            raise HTTPException(422, f"{row.source} Enter a name and positive weight in grams, or exclude this row.")
        portion_g, extra_days = row.quantity_g, 0
        if row.section == 'full_trip':
            if row.day_number is None:
                # Allocate whole storage units so all daily portions add up to the workbook weight.
                units, extra_days = divmod(int(row.quantity_g / WEIGHT_INCREMENT), count)
                if units == 0:
                    raise HTTPException(422, f"{row.source} The weight is too small to divide across {count} days.")
                portion_g = units * WEIGHT_INCREMENT
            elif row.day_number > count:
                raise HTTPException(422, f"{row.source} The assigned day must be between 1 and {count}.")
        food, nutrition = effective_nutrition(db, row)
        if nutrition['kcal'] is None:
            raise HTTPException(422, f"{row.source}: correct calories or explicitly use library nutrition.")
        resolved.append((row, food, nutrition, portion_g, extra_days))
    created = {}
    allocations = defaultdict(list)
    for row, food, nutrition, portion_g, extra_days in resolved:
        per100 = {n: v * 100 / row.quantity_g if v is not None else None for n, v in nutrition.items()}
        # Matching identifies a food; historical worksheet values remain snapshot-authoritative.
        # A template has live library references (not item snapshots). Preserve imported
        # representative nutrition using a separate historical variant when a match differs.
        mismatch = food is not None and not row.use_library_nutrition and any(
            (per100[n] is None) != (food_composition(food)[n] is None) or
            (per100[n] is not None and food_composition(food)[n] is not None and
             abs(per100[n] - food_composition(food)[n]) > decimal('0.00000001')) for n in NUTRIENTS)
        if food is None or mismatch:
            key = (normalized(row.name), tuple(per100.items()), row.serving_g)
            if key not in created:
                food = create_food(db, FoodCreate(name=row.name, serving_g=row.serving_g,
                    notes=f'Imported from {data.filename}; historical nutrition variant of food #{food.id}.' if mismatch else f'Imported from {data.filename}.',
                    **{f: per100[n].quantize(decimal('0.00000001')) if per100[n] is not None else None
                       for n, f in zip(NUTRIENTS, FOOD_FIELDS)}))
                created[key] = food
            food = created[key]
        allocations[(row.section, row.day_number, row.meal_type)].append((food, per100, portion_g, extra_days))

    # Representative rows ignore day numbers (they are independently entered quantities).
    representative = []
    for (s, _, kind), entries in allocations.items():
        if s == 'representative_day':
            representative.append(MealIn(meal_type=kind, name=kind.title(), items=[
                ItemIn(food_id=food.id, quantity_g=portion) for food, _, portion, _ in entries]))
    template_id = None
    if representative:
        template = write_template(db, TemplateIn(name=data.template_name, meals=representative))
        template_id = template['id']
    trip = create_trip(db, TripIn(name=data.trip_name, start_date=data.start_date, end_date=data.end_date,
        source_template_id=template_id, notes=data.review_notes or None))
    for day in trip.days:
        by_meal = defaultdict(list)
        for (section, assigned_day, kind), entries in allocations.items():
            if section == 'full_trip' and assigned_day in (None, day.day_number):
                by_meal[kind].extend(entries)
        day.meals = build_meals(db, [MealIn(meal_type=kind, name=kind.title(), items=[
            ItemIn(food_id=food.id, quantity_g=portion + (WEIGHT_INCREMENT if day.day_number <= extra_days else ZERO))
            for food, _, portion, extra_days in entries]) for kind, entries in by_meal.items()])
        for meal in day.meals:
            for item, (_, per100, _, _) in zip(meal.items, by_meal[meal.meal_type]):
                item.nutrition_snapshot = {**item.nutrition_snapshot, 'per100': {n: str(v) if v is not None else None for n, v in per100.items()}}
    # Preserve representative worksheet composition independently of library matches.
    if representative:
        from app.services.nutrition import metrics, snapshot_values
        groups = []
        for (s, _, kind), entries in allocations.items():
            if s == 'representative_day':
                groups.append({'meal_type': kind, 'name': kind.title(), 'totals': metrics(
                    [scale(per100, portion) for _, per100, portion, _ in entries],
                    sum((portion for _, _, portion, _ in entries), ZERO))})
        total_metrics = metrics([g['totals'] for g in groups], sum((g['totals']['edible_g'] for g in groups), ZERO))
        trip.representative_snapshot = snapshot_values({'name': data.template_name, 'totals': total_metrics, 'by_meal': groups})
    db.add(ImportJob(filename=data.filename, source_hash=data.source_hash, status='committed',
        warnings=[f'{r.source}: {issue}' for r in rows for issue in r.issues]))
    db.flush()
    return {'trip_id': trip.id, 'template_id': template_id, 'created_foods': len(created), 'summary': summary(db, trip)}
