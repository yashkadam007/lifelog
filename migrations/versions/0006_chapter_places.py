"""chapter places"""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE chapters ADD COLUMN place_id VARCHAR "
        "CONSTRAINT fk_chapters_place_id_places REFERENCES places(id) ON DELETE SET NULL"
    )
    op.create_index("ix_chapters_place_id", "chapters", ["place_id"])


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead")
