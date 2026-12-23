"""planning"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Add columns in place to preserve every link and nested activity.
    op.add_column("entries", sa.Column("reuse", sa.JSON(none_as_null=True)))
    op.add_column("tasks", sa.Column("category", sa.String()))
    op.add_column("tasks", sa.Column("estimate_min", sa.Integer()))
    op.add_column("tasks", sa.Column("planned_min", sa.Integer()))
    op.add_column("tasks", sa.Column("someday", sa.Boolean(), server_default="0", nullable=False))
    op.add_column("tasks", sa.Column("subtasks", sa.JSON(), server_default="[]", nullable=False))
    op.create_table(
        "task_dependencies",
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("needs_id", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(
            ["needs_id"], ["tasks.id"], name=op.f("fk_task_dependencies_needs_id_tasks"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["task_id"], ["tasks.id"], name=op.f("fk_task_dependencies_task_id_tasks"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("task_id", "needs_id", name=op.f("pk_task_dependencies")),
    )


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead")
