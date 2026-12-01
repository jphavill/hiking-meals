from datetime import date
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.foods import Contract, Name, Nonnegative, Positive


class ImportRow(Contract):
    source: str
    section: Literal["full_trip", "representative_day"]
    meal_type: Literal["breakfast", "lunch", "dinner", "snacks", "other"] = "other"
    name: str = Field(max_length=200)
    quantity_g: Positive | None = None
    kcal: Nonnegative | None = None
    protein_g: Nonnegative | None = None
    carbs_g: Nonnegative | None = None
    fat_g: Nonnegative | None = None
    sodium_mg: Nonnegative | None = None
    serving_g: Positive | None = None
    food_id: int | None = Field(None, gt=0)
    use_library_nutrition: bool = False
    day_number: int | None = Field(None, ge=1, le=366)
    excluded: bool = False
    issues: list[str] = Field(default_factory=list)


class SectionTotal(Contract):
    source: str
    section: Literal["full_trip", "representative_day"]
    kcal: Nonnegative | None = None
    edible_g: Nonnegative | None = None


class ImportPreview(Contract):
    filename: str
    source_hash: str
    rows: list[ImportRow]
    totals: list[SectionTotal]
    recomputed: dict
    warnings: list[str]
    review_notes: str
    duplicate: bool


class ReconcileIn(Contract):
    rows: list[ImportRow] = Field(min_length=1, max_length=5000)


class ImportCommit(Contract):
    filename: str = Field(min_length=1, max_length=255)
    source_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    trip_name: Name
    template_name: Name = "Imported representative hiking day"
    start_date: date
    end_date: date
    rows: list[ImportRow] = Field(min_length=1, max_length=5000)
    totals: list[SectionTotal] = Field(default_factory=list, max_length=100)
    review_notes: str = ""
    allow_duplicate: bool = False
    acknowledge_reconciliation: bool = False

    @model_validator(mode="after")
    def dates(self):
        if not 0 <= (self.end_date - self.start_date).days < 366:
            raise ValueError("Choose 1–366 inclusive calendar days.")
        return self
