"""Remove the food brand column."""
import sqlalchemy as sa

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_column("foods", "brand")


def downgrade():
    op.add_column("foods", sa.Column("brand", sa.String(200), nullable=True))
