from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.foods import Contract, Name, Nonnegative, Positive


class IngredientIn(Contract):
    food_id: int = Field(gt=0)
    quantity_g: Positive


class RecipeIn(Contract):
    name: Name
    description: str | None = None
    default_portion_g: Positive | None = None
    notes: str | None = None
    ingredients: list[IngredientIn] = Field(min_length=1, max_length=1000)


class RecipePatch(Contract):
    name: Name | None = None
    description: str | None = None
    default_portion_g: Positive | None = None
    notes: str | None = None
    ingredients: list[IngredientIn] | None = Field(None, min_length=1, max_length=1000)

    @model_validator(mode="after")
    def required_not_null(self):
        if any(k in self.model_fields_set and getattr(self, k) is None for k in ["name", "ingredients"]):
            raise ValueError("Name and ingredients cannot be null.")
        return self


class ItemIn(Contract):
    id: int | None = None
    food_id: int | None = Field(None, gt=0)
    recipe_id: int | None = Field(None, gt=0)
    quantity_g: Nonnegative
    packaging_g: Nonnegative = 0
    water_g: Nonnegative = 0

    @model_validator(mode="after")
    def exactly_one(self):
        if (self.food_id is None) == (self.recipe_id is None):
            raise ValueError("Choose exactly one food or recipe.")
        return self


class MealIn(Contract):
    meal_type: Literal["breakfast", "lunch", "dinner", "snacks", "other"]
    name: Name
    items: list[ItemIn] = Field(default_factory=list, max_length=1000)


class MealsIn(Contract):
    meals: list[MealIn] = Field(max_length=100)


class TemplateIn(Contract):
    name: Name
    description: str | None = None
    target_kcal: Nonnegative | None = None
    target_protein_g: Nonnegative | None = None
    target_carbs_g: Nonnegative | None = None
    target_fat_g: Nonnegative | None = None
    meals: list[MealIn] = Field(default_factory=list, max_length=100)


class TemplatePatch(Contract):
    name: Name | None = None
    description: str | None = None
    target_kcal: Nonnegative | None = None
    target_protein_g: Nonnegative | None = None
    target_carbs_g: Nonnegative | None = None
    target_fat_g: Nonnegative | None = None

    @model_validator(mode="after")
    def required_name(self):
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("Name cannot be null.")
        return self


class TripIn(Contract):
    name: Name
    start_date: date
    end_date: date
    source_template_id: int | None = Field(None, gt=0)
    notes: str | None = None

    @model_validator(mode="after")
    def dates(self):
        if not 0 <= (self.end_date - self.start_date).days < 366:
            raise ValueError("Choose 1–366 inclusive calendar days.")
        return self


class Revision(Contract):
    revision: int = Field(ge=1)


class TripPatch(Revision):
    name: Name | None = None
    status: Literal["planned", "completed", "archived"] | None = None
    notes: str | None = None

    @model_validator(mode="after")
    def required_values(self):
        if any(k in self.model_fields_set and getattr(self, k) is None for k in ["name", "status"]):
            raise ValueError("Name and status cannot be null.")
        return self


class TripMealsIn(MealsIn, Revision):
    pass


class CopyDays(Revision):
    day_ids: list[int] = Field(min_length=1, max_length=366)


class DuplicateTrip(Revision):
    name: Name | None = None


class DayPatch(Revision):
    label: str | None = Field(None, max_length=200)
    notes: str | None = None
    target_kcal: Nonnegative | None = None


class Metrics(Contract):
    kcal: str | None
    protein_g: str | None
    carbs_g: str | None
    fat_g: str | None
    sodium_mg: str | None
    edible_g: str
    packaging_g: str
    water_g: str
    kcal_per_g: str | None


class IngredientOut(IngredientIn):
    id: int
    sort_order: int


class RecipeOut(Contract):
    id: int
    name: str
    description: str | None
    default_portion_g: str | None
    notes: str | None
    archived_at: datetime | None
    ingredients: list[IngredientOut]
    nutrition: Metrics
    per_100g: dict[str, str | None]
    portion: dict[str, str | None] | None


class ItemOut(ItemIn):
    sort_order: int
    name: str
    nutrition_snapshot: dict
    nutrition: dict[str, str | None]


class MealOut(Contract):
    id: int
    meal_type: str
    name: str
    sort_order: int
    items: list[ItemOut]
    totals: Metrics


class TemplateOut(Contract):
    id: int
    name: str
    description: str | None
    target_kcal: Nonnegative | None
    target_protein_g: Nonnegative | None
    target_carbs_g: Nonnegative | None
    target_fat_g: Nonnegative | None
    archived_at: datetime | None
    meals: list[MealOut]
    totals: Metrics


class DayOut(Contract):
    id: int
    day_number: int
    date: date
    label: str | None
    target_kcal: Nonnegative | None
    notes: str | None
    meals: list[MealOut]


class TripOut(Contract):
    id: int
    name: str
    start_date: date
    end_date: date
    status: str
    notes: str | None
    source_template_id: int | None
    revision: int
    days: list[DayOut]


class CompareIn(Contract):
    trip_ids: list[int] = Field(min_length=2, max_length=20)
    normalization: Literal["total_trip", "average_calendar_day", "representative_hiking_day"]

    @model_validator(mode="after")
    def distinct(self):
        if len(set(self.trip_ids)) != len(self.trip_ids):
            raise ValueError("Choose distinct trips.")
        return self
