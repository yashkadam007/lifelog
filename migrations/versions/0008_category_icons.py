"""category icons"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("categories", sa.Column("icon", sa.String(), nullable=False, server_default="other"))
    op.execute(
        "UPDATE categories SET icon = key WHERE key IN ('exercise', 'food', 'travel', 'outings', 'learning')"
    )


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead")
