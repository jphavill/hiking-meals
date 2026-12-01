from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamped

N = Numeric(18, 8)
J = JSON().with_variant(JSONB, "postgresql")


class Recipe(Timestamped, Base):
    __tablename__ = "recipes"
    __table_args__ = (CheckConstraint("default_portion_g IS NULL OR default_portion_g > 0", name="portion"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    description: Mapped[str | None] = mapped_column(Text)
    default_portion_g: Mapped[Decimal | None] = mapped_column(N)
    notes: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ingredients: Mapped[list["RecipeIngredient"]] = relationship(cascade="all, delete-orphan", order_by="RecipeIngredient.sort_order")


class RecipeIngredient(Timestamped, Base):
    __tablename__ = "recipe_ingredients"
    __table_args__ = (CheckConstraint("quantity_g > 0", name="quantity"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), index=True)
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id"))
    quantity_g: Mapped[Decimal] = mapped_column(N)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    food: Mapped["Food"] = relationship()  # noqa: F821


class DayTemplate(Timestamped, Base):
    __tablename__ = "day_templates"
    __table_args__ = tuple(CheckConstraint(f"{key} IS NULL OR {key} >= 0", name=key) for key in
                           ["target_kcal", "target_protein_g", "target_carbs_g", "target_fat_g"])
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    target_kcal: Mapped[Decimal | None] = mapped_column(N)
    target_protein_g: Mapped[Decimal | None] = mapped_column(N)
    target_carbs_g: Mapped[Decimal | None] = mapped_column(N)
    target_fat_g: Mapped[Decimal | None] = mapped_column(N)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    meals: Mapped[list["TemplateMeal"]] = relationship(cascade="all, delete-orphan", order_by="TemplateMeal.sort_order")


class TemplateMeal(Timestamped, Base):
    __tablename__ = "template_meals"
    id: Mapped[int] = mapped_column(primary_key=True)
    template_id: Mapped[int] = mapped_column(ForeignKey("day_templates.id", ondelete="CASCADE"), index=True)
    meal_type: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    items: Mapped[list["TemplateMealItem"]] = relationship(cascade="all, delete-orphan", order_by="TemplateMealItem.sort_order")


class ItemColumns:
    food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id"))
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id"))
    quantity_g: Mapped[Decimal] = mapped_column(N)
    packaging_g: Mapped[Decimal] = mapped_column(N, default=Decimal(0), server_default="0")
    water_g: Mapped[Decimal] = mapped_column(N, default=Decimal(0), server_default="0")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


def item_constraints():
    return (CheckConstraint("(food_id IS NOT NULL AND recipe_id IS NULL) OR (food_id IS NULL AND recipe_id IS NOT NULL)", name="one_reference"),
            CheckConstraint("quantity_g >= 0 AND packaging_g >= 0 AND water_g >= 0", name="weights"))


class TemplateMealItem(Timestamped, ItemColumns, Base):
    __tablename__ = "template_meal_items"
    __table_args__ = item_constraints()
    id: Mapped[int] = mapped_column(primary_key=True)
    meal_id: Mapped[int] = mapped_column(ForeignKey("template_meals.id", ondelete="CASCADE"), index=True)


class Trip(Timestamped, Base):
    __tablename__ = "trips"
    __table_args__ = (CheckConstraint("end_date >= start_date", name="dates"),
                      CheckConstraint("revision >= 1", name="revision"),
                      CheckConstraint("status IN ('planned','completed','archived')", name="status"))
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="planned")
    notes: Mapped[str | None] = mapped_column(Text)
    source_template_id: Mapped[int | None] = mapped_column(ForeignKey("day_templates.id"))
    representative_snapshot: Mapped[dict | None] = mapped_column(J)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    days: Mapped[list["TripDay"]] = relationship(cascade="all, delete-orphan", order_by="TripDay.day_number")


class TripDay(Timestamped, Base):
    __tablename__ = "trip_days"
    __table_args__ = (UniqueConstraint("trip_id", "day_number"),
                      CheckConstraint("day_number > 0", name="day_number"),
                      CheckConstraint("target_kcal IS NULL OR target_kcal >= 0", name="target"))
    id: Mapped[int] = mapped_column(primary_key=True)
    trip_id: Mapped[int] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), index=True)
    day_number: Mapped[int] = mapped_column(Integer)
    date: Mapped[date] = mapped_column(Date)
    label: Mapped[str | None] = mapped_column(String(200))
    target_kcal: Mapped[Decimal | None] = mapped_column(N)
    notes: Mapped[str | None] = mapped_column(Text)
    meals: Mapped[list["Meal"]] = relationship(cascade="all, delete-orphan", order_by="Meal.sort_order")


class Meal(Timestamped, Base):
    __tablename__ = "meals"
    id: Mapped[int] = mapped_column(primary_key=True)
    trip_day_id: Mapped[int] = mapped_column(ForeignKey("trip_days.id", ondelete="CASCADE"), index=True)
    meal_type: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    items: Mapped[list["MealItem"]] = relationship(cascade="all, delete-orphan", order_by="MealItem.sort_order")


class MealItem(Timestamped, ItemColumns, Base):
    __tablename__ = "meal_items"
    __table_args__ = item_constraints()
    id: Mapped[int] = mapped_column(primary_key=True)
    meal_id: Mapped[int] = mapped_column(ForeignKey("meals.id", ondelete="CASCADE"), index=True)
    nutrition_snapshot: Mapped[dict] = mapped_column(J)


class ImportJob(Timestamped, Base):
    __tablename__ = "import_jobs"
    id: Mapped[int] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(String(255))
    source_hash: Mapped[str] = mapped_column(String(64), index=True)
    status: Mapped[str] = mapped_column(String(30))
    warnings: Mapped[list] = mapped_column(J, default=list)
