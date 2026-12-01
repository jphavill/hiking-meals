from datetime import date

from app.schemas.foods import Contract
from app.schemas.planning import Metrics, TripOut


class MealSummary(Contract):
    meal_type: str
    name: str | None = None
    totals: Metrics


class RepresentativeDay(Contract):
    name: str
    totals: Metrics
    by_meal: list[MealSummary]


class DaySummary(Contract):
    id: int
    day_number: int
    date: date
    label: str | None
    target_kcal: str | None
    totals: Metrics
    remaining_food_g: str


class Macro(Contract):
    grams: str | None
    kcal: str | None


class SummaryOut(Contract):
    trip_id: int
    calendar_days: int
    totals: Metrics
    daily_average: Metrics
    representative_day: RepresentativeDay | None
    by_day: list[DaySummary]
    by_meal: list[MealSummary]
    macros: dict[str, Macro]


class TripListOut(TripOut):
    summary: SummaryOut


class ComparedTrip(Contract):
    trip_id: int
    name: str
    metrics: Metrics | None
    by_meal: list[MealSummary]


class ComparisonOut(Contract):
    normalization: str
    trips: list[ComparedTrip]


class Allocation(Contract):
    day_number: int
    meal_type: str
    quantity_g: str


class PackingRow(Contract):
    food_id: int | None
    name: str
    category: str | None
    quantity_g: str
    packaging_g: str
    serving_g: str | None
    servings: str | None
    kcal_per_g: str | None
    kcal: str | None
    protein_g: str | None
    carbs_g: str | None
    fat_g: str | None
    sodium_mg: str | None
    meal_allocation: list[Allocation]
    allocation_text: str
