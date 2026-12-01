from copy import deepcopy
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import select, update

from app.db.models import DayTemplate, Meal, MealItem, TemplateMeal, TemplateMealItem, Trip, TripDay
from app.schemas.planning import ItemIn, MealIn, TemplateIn
from app.services.library import active, get
from app.services.nutrition import ZERO, decimal, metrics, present, scale, snapshot_values
from app.services.recipes import composition_snapshot


def bump(db, trip, revision):
    result = db.execute(update(Trip).where(Trip.id == trip.id, Trip.revision == revision)
                        .values(revision=Trip.revision + 1).execution_options(synchronize_session=False))
    if result.rowcount != 1:
        raise HTTPException(409, {"code": "stale_revision", "message":
                                 "This trip changed in another tab. Export/copy your draft, then reload before retrying."})
    db.refresh(trip, ["revision"])


def day_for(trip, day_id):
    day = next((d for d in trip.days if d.id == day_id), None)
    if day is None:
        raise HTTPException(404, "Day does not belong to this trip.")
    return day


def meal_inputs(meals):
    return [MealIn(meal_type=m.meal_type, name=m.name, items=[ItemIn(
        id=i.id, food_id=i.food_id, recipe_id=i.recipe_id, quantity_g=i.quantity_g,
        packaging_g=i.packaging_g, water_g=i.water_g) for i in m.items]) for m in meals]


def build_meals(db, inputs, template=False, existing=()):
    # Validate and resolve *all* items before replacing a relationship.
    previous = {item.id: item for meal in existing for item in meal.items}
    seen_ids = set()
    result = []
    for order, meal in enumerate(inputs):
        cls, item_cls = (TemplateMeal, TemplateMealItem) if template else (Meal, MealItem)
        items = []
        for index, item in enumerate(meal.items):
            old = previous.get(item.id)
            if item.id is not None and not template:
                if old is None or item.id in seen_ids:
                    raise HTTPException(422, "Item IDs must be unique and belong to the edited day.")
                seen_ids.add(item.id)
            same_reference = old and (old.food_id, old.recipe_id) == (item.food_id, item.recipe_id)
            snapshot = deepcopy(old.nutrition_snapshot) if same_reference and not template else composition_snapshot(
                db, item.food_id, item.recipe_id)
            values = item.model_dump(exclude={"id"})
            if not template:
                values["nutrition_snapshot"] = snapshot
            items.append(item_cls(**values, sort_order=index))
        result.append(cls(meal_type=meal.meal_type, name=meal.name, sort_order=order, items=items))
    return result


def item_snapshot(db, item):
    return item.nutrition_snapshot if isinstance(item, MealItem) else composition_snapshot(
        db, item.food_id, item.recipe_id, allow_archived=True)


def meal_metrics(db, meals):
    items = [i for m in meals for i in m.items]
    return metrics((scale(item_snapshot(db, i)["per100"], i.quantity_g) for i in items),
                   sum((i.quantity_g for i in items), ZERO), sum((i.packaging_g for i in items), ZERO),
                   sum((i.water_g for i in items), ZERO))


def meals_out(db, meals):
    result = []
    for m in meals:
        items = []
        for i in m.items:
            snapshot = item_snapshot(db, i)
            items.append({"id": i.id, "food_id": i.food_id, "recipe_id": i.recipe_id,
                          "quantity_g": i.quantity_g, "packaging_g": i.packaging_g, "water_g": i.water_g,
                          "sort_order": i.sort_order, "name": snapshot["name"], "nutrition_snapshot": snapshot,
                          "nutrition": present(scale(snapshot["per100"], i.quantity_g))})
        result.append({"id": m.id, "meal_type": m.meal_type, "name": m.name, "sort_order": m.sort_order,
                       "items": items, "totals": present(meal_metrics(db, [m]))})
    return result


def template_out(db, template):
    return {**{key: getattr(template, key) for key in ["id", "name", "description", "target_kcal",
            "target_protein_g", "target_carbs_g", "target_fat_g", "archived_at"]},
            "meals": meals_out(db, template.meals), "totals": present(meal_metrics(db, template.meals))}


def write_template(db, data, template_id=None):
    values = data.model_dump(exclude_unset=template_id is not None, exclude={"meals"})
    meals = build_meals(db, data.meals, template=True) if isinstance(data, TemplateIn) else None
    template = get(db, DayTemplate, template_id) if template_id else DayTemplate()
    for key, value in values.items():
        setattr(template, key, value)
    if meals is not None:
        template.meals = meals
    db.add(template)
    db.flush()
    return template_out(db, template)


def replace_template(db, template_id, data):
    template = get(db, DayTemplate, template_id)
    template.meals = build_meals(db, data.meals, template=True)
    db.flush()
    return template_out(db, template)


def day_out(db, day):
    return {**{key: getattr(day, key) for key in ["id", "day_number", "date", "label", "target_kcal", "notes"]},
            "meals": meals_out(db, day.meals)}


def trip_out(db, trip):
    return {**{key: getattr(trip, key) for key in ["id", "name", "start_date", "end_date", "status", "notes",
                                                "source_template_id", "revision"]},
            "days": [day_out(db, d) for d in trip.days]}


def empty_meals():
    return [MealIn(meal_type=t, name=t.title(), items=[]) for t in ["breakfast", "lunch", "dinner", "snacks"]]


def create_trip(db, data):
    template = active(db, DayTemplate, data.source_template_id) if data.source_template_id else None
    inputs = meal_inputs(template.meals) if template else empty_meals()
    # Template IDs are not trip-item IDs.
    for meal in inputs:
        for item in meal.items:
            item.id = None
    representative = snapshot_values({"name": template.name, "totals": meal_metrics(db, template.meals),
        "by_meal": [{"meal_type": m.meal_type, "name": m.name, "totals": meal_metrics(db, [m])}
                    for m in template.meals]}) if template else None
    trip = Trip(**data.model_dump(), representative_snapshot=representative, revision=1, status="planned")
    trip.days = [TripDay(day_number=n + 1, date=data.start_date + timedelta(days=n),
                         target_kcal=template.target_kcal if template else None,
                         meals=build_meals(db, inputs)) for n in range((data.end_date - data.start_date).days + 1)]
    db.add(trip)
    db.flush()
    return trip


def replace_day(db, trip_id, day_id, data):
    trip = get(db, Trip, trip_id)
    day = day_for(trip, day_id)
    meals = build_meals(db, data.meals, existing=day.meals)
    bump(db, trip, data.revision)
    day.meals = meals
    db.flush()
    return trip_out(db, trip)


def clone_meals(meals):
    return [Meal(meal_type=m.meal_type, name=m.name, sort_order=m.sort_order,
                 items=[MealItem(food_id=i.food_id, recipe_id=i.recipe_id, quantity_g=i.quantity_g,
                                 packaging_g=i.packaging_g, water_g=i.water_g, sort_order=i.sort_order,
                                 nutrition_snapshot=deepcopy(i.nutrition_snapshot)) for i in m.items]) for m in meals]


def copy_days(db, trip_id, day_id, data):
    trip = get(db, Trip, trip_id)
    source = day_for(trip, day_id)
    targets = [day_for(trip, target) for target in set(data.day_ids) if target != day_id]
    bump(db, trip, data.revision)
    for target in targets:
        target.meals = clone_meals(source.meals)
    db.flush()
    return trip_out(db, trip)


def duplicate_trip(db, trip_id, data):
    trip = get(db, Trip, trip_id)
    bump(db, trip, data.revision)
    new = Trip(name=data.name or f"{trip.name} (copy)", start_date=trip.start_date, end_date=trip.end_date,
               status="planned", notes=trip.notes, source_template_id=trip.source_template_id, revision=1,
               representative_snapshot=deepcopy(trip.representative_snapshot), days=[
        TripDay(day_number=d.day_number, date=d.date, label=d.label, target_kcal=d.target_kcal,
                notes=d.notes, meals=clone_meals(d.meals)) for d in trip.days])
    db.add(new)
    db.flush()
    return trip_out(db, new)


def refresh(db, trip_id, data):
    trip = get(db, Trip, trip_id)
    resolved = [(i, composition_snapshot(db, i.food_id, i.recipe_id, allow_archived=True))
                for d in trip.days for m in d.meals for i in m.items]
    bump(db, trip, data.revision)
    for item, snapshot in resolved:
        item.nutrition_snapshot = snapshot
    if trip.source_template_id:
        template = get(db, DayTemplate, trip.source_template_id)
        trip.representative_snapshot = snapshot_values({"name": template.name,
            "totals": meal_metrics(db, template.meals), "by_meal": [
                {"meal_type": m.meal_type, "name": m.name, "totals": meal_metrics(db, [m])} for m in template.meals]})
    db.flush()
    return trip_out(db, trip)


def summary(db, trip, presentation=True):
    days = [{"id": d.id, "day_number": d.day_number, "date": d.date, "label": d.label,
             "target_kcal": d.target_kcal, "totals": meal_metrics(db, d.meals)} for d in trip.days]
    meals = [m for d in trip.days for m in d.meals]
    totals = meal_metrics(db, meals)
    count = (trip.end_date - trip.start_date).days + 1
    average = {key: value / count if value is not None else None for key, value in totals.items()}
    average["kcal_per_g"] = totals["kcal_per_g"]
    by_meal = []
    for kind in dict.fromkeys(m.meal_type for m in meals):
        by_meal.append({"meal_type": kind, "totals": meal_metrics(db, [m for m in meals if m.meal_type == kind])})
    remaining = totals["edible_g"]
    for day in days:
        remaining -= day["totals"]["edible_g"]
        day["remaining_food_g"] = remaining
    macros = {key: {"grams": totals[key], "kcal": totals[key] * factor if totals[key] is not None else None}
              for key, factor in [("protein_g", 4), ("carbs_g", 4), ("fat_g", 9)]}
    representative = deepcopy(trip.representative_snapshot)
    if representative:
        for record in [representative, *representative.get('by_meal', [])]:
            record['totals'] = {k: decimal(v) for k, v in record['totals'].items()}
    result = {"trip_id": trip.id, "calendar_days": count, "totals": totals, "daily_average": average,
              "representative_day": representative, "by_day": days, "by_meal": by_meal, "macros": macros}
    return present(result) if presentation else result


def list_trips(db, archived=False):
    query = select(Trip).order_by(Trip.created_at.desc())
    if not archived:
        query = query.where(Trip.status != "archived")
    return [{**trip_out(db, t), "summary": summary(db, t)} for t in db.scalars(query)]


def compare(db, data):
    key = {"total_trip": "totals", "average_calendar_day": "daily_average",
           "representative_hiking_day": "representative_day"}[data.normalization]
    rows = []
    for trip_id in data.trip_ids:
        trip = get(db, Trip, trip_id)
        s = summary(db, trip, presentation=False)
        values = s[key]
        if key == "representative_day":
            values = values["totals"] if values else None
        distribution = (s["representative_day"] or {}).get("by_meal", []) if key == "representative_day" else s["by_meal"]
        if key == "daily_average":
            distribution = [{**m, "totals": {k: decimal(v) / s["calendar_days"] if v is not None and k != "kcal_per_g"
                             else v for k, v in m["totals"].items()}} for m in distribution]
        rows.append({"trip_id": trip.id, "name": trip.name, "metrics": values, "by_meal": distribution})
    return present({"normalization": data.normalization, "trips": rows})
