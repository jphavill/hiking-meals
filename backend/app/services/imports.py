"""Bounded section/header parser, not arbitrary spreadsheet intelligence.

Until the original workbook is supplied, supported layouts are documented and tested
with synthetic fixtures. Formula caches are inspected but formulas never evaluated.
"""
import hashlib
import re
from collections import defaultdict
from io import BytesIO
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile

from defusedxml.common import DefusedXmlException
from fastapi import HTTPException
from openpyxl import load_workbook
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


def normalized(value):
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def section_kind(value):
    name = normalized(value)
    if any(key in name for key in ["post trip", "review", "actual consumption"]):
        return "review"
    if any(key in name for key in ["representative", "normalized", "normalised", "per day", "daily plan"]):
        return "representative_day"
    if any(key in name for key in ["full trip", "trip total", "whole trip"]):
        return "full_trip"
    return None


def number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        candidate = decimal(str(value).replace(",", ""))
        return candidate if candidate.is_finite() and candidate >= 0 else None
    except Exception:
        return None


def recompute(rows):
    result = {}
    for section in ["full_trip", "representative_day"]:
        selected = [r for r in rows if r.section == section and not r.excluded]
        result[section] = {**aggregate({key: getattr(r, key) for key in NUTRIENTS} for r in selected),
            "edible_g": None if any(r.quantity_g is None for r in selected) else sum((r.quantity_g for r in selected), ZERO)}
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
            if ws.max_row > 10000 or ws.max_column > 100:
                raise HTTPException(413, "Worksheet exceeds 10,000 rows or 100 columns.")
            section, header, meal = section_kind(ws.title), {}, "other"
            formula_ws = formulas[ws.title]
            for row_number, (cells, formula_cells) in enumerate(zip(ws.iter_rows(values_only=True), formula_ws.iter_rows(values_only=True)), 1):
                nonempty = [c for c in cells if c is not None]
                if not nonempty:
                    continue
                source = f"{ws.title}!{row_number}"
                heading = section_kind(nonempty[0]) if len(nonempty) <= 2 else None
                if heading:
                    section, header, meal = heading, {}, "other"
                    continue
                if section == 'review':
                    review.append(f"{source}: " + " | ".join(str(c) for c in nonempty))
                    continue
                mapping = {ALIASES[normalized(c)]: i for i, c in enumerate(cells) if normalized(c) in ALIASES}
                if 'name' in mapping and ('quantity_g' in mapping or 'quantity' in mapping or 'kcal' in mapping):
                    header = mapping
                    if section is None:
                        warnings.append(f"{source}: no explicit full-trip/representative heading; worksheet skipped.")
                    continue
                first = normalized(nonempty[0])
                if first in ['breakfast', 'lunch', 'dinner', 'snacks', 'snack'] and len(nonempty) <= 2:
                    meal = 'snacks' if first == 'snack' else first
                    continue
                if not header or section not in ['full_trip', 'representative_day']:
                    continue
                data = {key: cells[index] if index < len(cells) else None for key, index in header.items()}
                name = str(data.get('name') or '').strip()
                if not name:
                    continue
                if 'total' in normalized(name).split():
                    # Only explicit section/grand totals, not meal subtotals, are reconciliation targets.
                    if normalized(name) in ['total', 'grand total', 'trip total', 'full trip total', 'day total', 'representative day total']:
                        totals.append(SectionTotal(source=source, section=section, kcal=number(data.get('kcal')), edible_g=number(data.get('quantity_g'))))
                        if any(isinstance(c, str) and c.startswith('=') for c in formula_cells):
                            warnings.append(f'{source}: workbook total contains formulas; missing caches stay unknown. Item totals are recomputed.')
                    continue
                issues = []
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
                if any(nutrients[k] is None for k in ['protein_g', 'carbs_g', 'fat_g']):
                    issues.append('Unknown macros retained as unknown.')
                for key, index in header.items():
                    formula = formula_cells[index] if index < len(formula_cells) else None
                    if isinstance(formula, str) and formula.startswith('=') and data.get(key) is None:
                        issues.append(f'Formula cache missing for {key}; formulas are not evaluated.')
                kind = normalized(data.get('meal_type')) or meal
                if kind not in ['breakfast', 'lunch', 'dinner', 'snacks', 'other']:
                    issues.append(f'Unrecognized meal {kind}; assigned Other for correction.')
                    kind = 'other'
                matches = names[normalized(name)]
                if len(matches) > 1:
                    issues.append('Multiple library foods share this name; explicitly choose a match or create a historical variant.')
                day = number(data.get('day_number'))
                day_number = int(day) if day and day == int(day) and day <= 366 else None
                if section == 'full_trip' and day_number is None:
                    issues.append('Choose a calendar day for this full-trip quantity; no division is inferred.')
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
        raise HTTPException(422, "No supported food rows found. Add explicit Full trip / Representative day headings and Food, Weight (g), Calories columns. See the import guide.")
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
    warnings.append('Original Cape Breton workbook fixture is not bundled; verify detected sections and every quantity before committing.')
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
            raise HTTPException(422, f"{row.source}: provide a name and positive edible grams, or exclude this row.")
        if row.section == 'full_trip' and (row.day_number is None or row.day_number > count):
            raise HTTPException(422, f"{row.source}: choose a day between 1 and {count}; full-trip quantities are not automatically divided.")
        food, nutrition = effective_nutrition(db, row)
        if nutrition['kcal'] is None:
            raise HTTPException(422, f"{row.source}: correct calories or explicitly use library nutrition.")
        resolved.append((row, food, nutrition))
    created = {}
    allocations = defaultdict(list)
    for row, food, nutrition in resolved:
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
        allocations[(row.section, row.day_number, row.meal_type)].append((row, food, per100))

    def meals_for(section, day):
        return [MealIn(meal_type=kind, name=kind.title(), items=[ItemIn(food_id=f.id, quantity_g=r.quantity_g)
                for r, f, _ in entries]) for (s, d, kind), entries in allocations.items() if s == section and d == day]

    # Representative rows ignore day numbers (they are independently entered quantities).
    representative = []
    for (s, _, kind), entries in allocations.items():
        if s == 'representative_day':
            representative.append(MealIn(meal_type=kind, name=kind.title(), items=[ItemIn(food_id=f.id, quantity_g=r.quantity_g) for r, f, _ in entries]))
    template_id = None
    if representative:
        template = write_template(db, TemplateIn(name=data.template_name, meals=representative))
        template_id = template['id']
    trip = create_trip(db, TripIn(name=data.trip_name, start_date=data.start_date, end_date=data.end_date,
        source_template_id=template_id, notes=data.review_notes or None))
    for day in trip.days:
        day.meals = build_meals(db, meals_for('full_trip', day.day_number))
        for meal in day.meals:
            entries = allocations[('full_trip', day.day_number, meal.meal_type)]
            for item, (_, _, per100) in zip(meal.items, entries):
                item.nutrition_snapshot = {**item.nutrition_snapshot, 'per100': {n: str(v) if v is not None else None for n, v in per100.items()}}
    # Preserve representative worksheet composition independently of library matches.
    if representative:
        from app.services.nutrition import metrics, snapshot_values
        groups = []
        for (s, _, kind), entries in allocations.items():
            if s == 'representative_day':
                groups.append({'meal_type': kind, 'name': kind.title(), 'totals': metrics(
                    [scale(p, r.quantity_g) for r, _, p in entries], sum((r.quantity_g for r, _, _ in entries), ZERO))})
        total_metrics = metrics([g['totals'] for g in groups], sum((g['totals']['edible_g'] for g in groups), ZERO))
        trip.representative_snapshot = snapshot_values({'name': data.template_name, 'totals': total_metrics, 'by_meal': groups})
    db.add(ImportJob(filename=data.filename, source_hash=data.source_hash, status='committed',
        warnings=[f'{r.source}: {issue}' for r in rows for issue in r.issues]))
    db.flush()
    return {'trip_id': trip.id, 'template_id': template_id, 'created_foods': len(created), 'summary': summary(db, trip)}
