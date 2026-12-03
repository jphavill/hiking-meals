"""Remove food categories from library rows and saved snapshots."""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def without_category(value):
    if isinstance(value, list):
        return [without_category(item) for item in value]
    if isinstance(value, dict):
        return {k: without_category(v) for k, v in value.items() if k != "category"}
    return value


def upgrade():
    db = op.get_bind()
    for name, field in [("meal_items", "nutrition_snapshot"), ("trips", "representative_snapshot")]:
        table = sa.table(name, sa.column("id", sa.Integer), sa.column(field, sa.JSON().with_variant(JSONB, "postgresql")))
        column = table.c[field]
        for row_id, original in db.execute(sa.select(table.c.id, column)):
            cleaned = without_category(original)
            if cleaned != original:
                db.execute(table.update().where(table.c.id == row_id).values({field: cleaned}))
    op.drop_index("ix_foods_category", table_name="foods")
    op.drop_column("foods", "category")


def downgrade():
    op.add_column("foods", sa.Column("category", sa.String(100)))
    op.create_index("ix_foods_category", "foods", ["category"])
