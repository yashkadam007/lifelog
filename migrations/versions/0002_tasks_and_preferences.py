"""Tasks, categories, preferences, and entries inside entries"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

COLOURS = ["blue", "orange", "teal", "violet", "pink", "grey"]


def upgrade() -> None:
    from lifelog.vocabulary import BUILT_IN

    # A plain ADD COLUMN. Alembic's batch mode would rebuild the table, and dropping the old copy with
    # foreign keys on would cascade into every person and food linked to an entry.
    op.execute(
        "ALTER TABLE entries ADD COLUMN parent_id VARCHAR "
        "CONSTRAINT fk_entries_parent_id_entries REFERENCES entries(id) ON DELETE SET NULL"
    )
    op.create_index("ix_entries_parent_id", "entries", ["parent_id"])
    op.create_table(
        "tasks",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("day", sa.Date(), nullable=True),
        sa.Column("done_day", sa.Date(), nullable=True),
        sa.Column("entry_id", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["entry_id"], ["entries.id"], name="fk_tasks_entry_id_entries", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_tasks"),
    )
    op.create_index("ix_tasks_day", "tasks", ["day"])
    categories = op.create_table(
        "categories",
        sa.Column("key", sa.String(), nullable=False),
        sa.Column("name", sa.String(collation="NOCASE"), nullable=False),
        sa.Column("colour", sa.String(), nullable=False),
        sa.Column("words", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("key", name="pk_categories"),
        sa.UniqueConstraint("name", name="uq_categories_name"),
    )
    op.bulk_insert(
        categories,
        [
            {"key": c.key, "name": c.name, "words": c.words, "colour": colour, "position": n}
            for n, (c, colour) in enumerate(zip(BUILT_IN, COLOURS, strict=True))
        ],
    )
    preferences = op.create_table(
        "preferences",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("waking_start", sa.Integer(), nullable=False),
        sa.Column("waking_end", sa.Integer(), nullable=False),
        sa.Column("overlap", sa.String(), nullable=False),
        sa.Column("passcode", sa.String(), nullable=True),
        sa.Column("sync_paused", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_preferences"),
    )
    op.bulk_insert(
        preferences,
        [{"id": 1, "waking_start": 420, "waking_end": 1380, "overlap": "split", "sync_paused": False}],
    )


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead")
