from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Nonnegative = Annotated[Decimal, Field(ge=0, max_digits=18, decimal_places=8, allow_inf_nan=False)]
Positive = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=8, allow_inf_nan=False)]
Name = Annotated[str, Field(min_length=1, max_length=200, pattern=r"\S")]


class Contract(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid", str_strip_whitespace=True, validate_default=True)


class FoodCreate(Contract):
    name: Name
    brand: str | None = Field(None, max_length=200)
    category: str | None = Field(None, max_length=100)
    serving_g: Positive | None = None
    kcal_per_100g: Nonnegative | None = None
    protein_per_100g: Nonnegative | None = None
    carbs_per_100g: Nonnegative | None = None
    fat_per_100g: Nonnegative | None = None
    sodium_mg_per_100g: Nonnegative | None = None
    notes: str | None = None
    nutrition_basis: Literal['per_100g', 'serving', 'gram'] = Field('per_100g', exclude=True)

    @model_validator(mode='after')
    def normalize_nutrition(self):
        convert_nutrition(self)
        return self


class FoodPatch(Contract):
    name: Name | None = None
    brand: str | None = Field(None, max_length=200)
    category: str | None = Field(None, max_length=100)
    serving_g: Positive | None = None
    kcal_per_100g: Nonnegative | None = None
    protein_per_100g: Nonnegative | None = None
    carbs_per_100g: Nonnegative | None = None
    fat_per_100g: Nonnegative | None = None
    sodium_mg_per_100g: Nonnegative | None = None
    notes: str | None = None
    nutrition_basis: Literal['per_100g', 'serving', 'gram'] = Field('per_100g', exclude=True)

    @model_validator(mode="after")
    def non_null_name(self):
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("Name cannot be null.")
        convert_nutrition(self)
        return self


def convert_nutrition(data):
    if data.nutrition_basis == 'per_100g':
        return
    if data.nutrition_basis == 'serving' and data.serving_g is None:
        raise ValueError('Provide a positive serving_g for per-serving nutrition.')
    denominator = data.serving_g if data.nutrition_basis == 'serving' else Decimal(1)
    for field in ['kcal_per_100g', 'protein_per_100g', 'carbs_per_100g', 'fat_per_100g', 'sodium_mg_per_100g']:
        value = getattr(data, field)
        if value is not None:
            converted = value * 100 / denominator
            if converted > Decimal('9999999999.99999999'):
                raise ValueError('Converted nutrition exceeds the per-100g storage range.')
            # Normalize once to the persisted field precision, not during aggregation.
            setattr(data, field, converted.quantize(Decimal('0.00000001'), rounding=ROUND_HALF_UP))


class FoodOut(FoodCreate):
    id: int
    archived_at: datetime | None


class FoodPage(Contract):
    items: list[FoodOut]
    total: int
    limit: int
    offset: int
