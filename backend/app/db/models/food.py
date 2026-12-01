from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamped


class Food(Timestamped, Base):
    __tablename__ = "foods"
    __table_args__ = (
        CheckConstraint("serving_g IS NULL OR serving_g > 0", name="positive_serving"),
        *(CheckConstraint(f"{field} IS NULL OR {field} >= 0", name=f"nonnegative_{field}") for field in
          ["kcal_per_100g", "protein_per_100g", "carbs_per_100g", "fat_per_100g", "sodium_mg_per_100g"]),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    brand: Mapped[str | None] = mapped_column(String(200))
    category: Mapped[str | None] = mapped_column(String(100), index=True)
    serving_g: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    kcal_per_100g: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    protein_per_100g: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    carbs_per_100g: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    fat_per_100g: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    sodium_mg_per_100g: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    notes: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
