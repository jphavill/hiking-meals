"""Decimal-only authoritative arithmetic. None means incomplete/unknown, never zero."""
from decimal import ROUND_HALF_UP, Decimal

D = Decimal
ZERO = D("0")
NUTRIENTS = ("kcal", "protein_g", "carbs_g", "fat_g", "sodium_mg")
FOOD_FIELDS = ("kcal_per_100g", "protein_per_100g", "carbs_per_100g", "fat_per_100g", "sodium_mg_per_100g")


def decimal(value):
    return None if value is None else D(str(value))


def food_composition(food):
    values = {n: getattr(food, field) for n, field in zip(NUTRIENTS, FOOD_FIELDS)}
    if values["kcal"] is None and all(values[n] is not None for n in NUTRIENTS[1:4]):
        values["kcal"] = values["protein_g"] * 4 + values["carbs_g"] * 4 + values["fat_g"] * 9
    return values


def scale(per100, quantity):
    q = decimal(quantity)
    return {key: None if per100.get(key) is None else decimal(per100[key]) * q / 100 for key in NUTRIENTS}


def aggregate(rows):
    rows = list(rows)
    return {key: None if any(row.get(key) is None for row in rows)
            else sum((decimal(row[key]) for row in rows), ZERO) for key in NUTRIENTS}


def metrics(rows, edible_g=ZERO, packaging_g=ZERO, water_g=ZERO):
    totals = aggregate(rows)
    totals.update(edible_g=edible_g, packaging_g=packaging_g, water_g=water_g)
    totals["kcal_per_g"] = totals["kcal"] / edible_g if edible_g and totals["kcal"] is not None else None
    return totals


def present(value):
    """Round only at the presentation boundary; Decimal strings avoid JSON float loss."""
    if isinstance(value, Decimal):
        return str(value.quantize(D("0.0001"), rounding=ROUND_HALF_UP))
    if isinstance(value, dict):
        return {k: present(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [present(v) for v in value]
    return value


def snapshot_values(value):
    """Snapshot serialization deliberately preserves full calculation precision."""
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dict):
        return {k: snapshot_values(v) for k, v in value.items()}
    if isinstance(value, list):
        return [snapshot_values(v) for v in value]
    return value
