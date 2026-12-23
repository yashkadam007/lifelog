"""Day notes, highlights, recurring tasks and explicit decisions about duplicate workouts."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("entries", sa.Column("starred", sa.Boolean(), nullable=False, server_default="0"))
    op.add_column("tasks", sa.Column("owns_entry", sa.Boolean(), nullable=False, server_default="1"))
    op.add_column("tasks", sa.Column("deadline", sa.Date()))
    op.add_column("tasks", sa.Column("reminder_day", sa.Date()))
    op.add_column("tasks", sa.Column("reminder_min", sa.Integer()))
    op.add_column("tasks", sa.Column("repeat", sa.JSON()))
    with op.batch_alter_table("tasks") as batch:
        batch.add_column(sa.Column("previous_id", sa.String()))
        batch.create_foreign_key(
            "fk_tasks_previous_id_tasks", "tasks", ["previous_id"], ["id"], ondelete="SET NULL"
        )
        batch.create_unique_constraint("uq_tasks_previous_id", ["previous_id"])
    op.create_table(
        "journal",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("skipped", sa.JSON(), nullable=False),
    )
    op.create_table(
        "separate_workouts",
        sa.Column("undo", sa.JSON()),
        *[
            sa.Column(name, sa.String(), sa.ForeignKey("entries.id", ondelete="CASCADE"), primary_key=True)
            for name in ("manual", "synced")
        ],
    )
    op.create_table(
        "captures",
        sa.Column("key", sa.String(), primary_key=True),
        sa.Column("result", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead")
