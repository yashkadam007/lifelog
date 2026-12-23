"""chapter words"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("chapters", sa.Column("said", sa.Text()))


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead")
