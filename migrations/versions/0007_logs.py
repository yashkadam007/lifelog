"""Unify entries and chapters without rebuilding the referenced entry table."""

import json

from alembic import op

from lifelog.config import get_settings

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    db = op.get_bind()
    run = db.exec_driver_sql
    # sqlite3 in legacy transaction mode otherwise auto-commits initial DDL.
    if not db.connection.driver_connection.in_transaction:
        run("BEGIN IMMEDIATE")
    if run("SELECT 1 FROM entries JOIN chapters USING(id) LIMIT 1").first():
        raise RuntimeError("Resolve conflicting log IDs before migrating.")
    # SQLite rewrites all incoming references, including tasks, undo pairs and parent IDs.
    run("ALTER TABLE entries RENAME TO logs")
    run(
        "ALTER TABLE logs ADD COLUMN kind VARCHAR NOT NULL DEFAULT 'entry' CHECK(kind IN ('entry','chapter'))"
    )
    run("ALTER TABLE logs ADD COLUMN end_day DATE CHECK(end_day IS NULL OR end_day >= day)")
    run("ALTER TABLE logs ADD COLUMN details JSON NOT NULL DEFAULT '{}' CHECK(json_valid(details))")
    for key, distance in run(
        "SELECT id,distance_km FROM logs WHERE distance_km IS NOT NULL AND source != 'fitlog'"
    ).all():
        run("UPDATE logs SET details=? WHERE id=?", (json.dumps({"distance_km": distance}), key))
    run("ALTER TABLE logs DROP COLUMN distance_km")
    # Keep custom fields and notes. Only the three sync-owned keys move to live reads.
    for key, raw in run("SELECT id, fields FROM logs WHERE source='fitlog'").all():
        fields = json.loads(raw)
        for name in ("Average heart rate", "Exercises", "Sets"):
            fields.pop(name, None)
        run("UPDATE logs SET fields=? WHERE id=?", (json.dumps(fields), key))
    run(
        """INSERT INTO logs (kind,id,title,day,end_day,parent_id,place_id,note,said,created_at,updated_at,
                             category,status,timezone,source,fields,details)
           SELECT 'chapter',id,title,start_day,end_day,parent_id,place_id,note,said,created_at,created_at,
                  CASE WHEN type IN ('trip','home') THEN 'travel' ELSE 'other' END,
                  'happened',?,'manual','{}',
                  json_object('type',type,'rule_category',rule_category,'rule_word',rule_word,'goal',goal)
           FROM chapters""",
        (get_settings().timezone,),
    )
    for column in ("day", "place_id", "parent_id"):
        op.drop_index(f"ix_entries_{column}")
        op.create_index(f"ix_logs_{column}", "logs", [column])
    op.create_index("ix_logs_kind_days", "logs", ["kind", "day", "end_day"])
    for plural, key in (("people", "person"), ("labels", "label")):
        run(f"ALTER TABLE entry_{plural} RENAME TO log_{plural}")
        run(f"ALTER TABLE log_{plural} RENAME COLUMN entry_id TO log_id")
        op.drop_index(f"ix_entry_{plural}_{key}_id")
        op.create_index(f"ix_log_{plural}_{key}_id", f"log_{plural}", [f"{key}_id"])
    run("INSERT INTO log_people SELECT chapter_id,person_id FROM chapter_people")
    run("ALTER TABLE chapter_choices RENAME TO old_choices")
    run("""CREATE TABLE chapter_choices (
        chapter_id VARCHAR NOT NULL,
        entry_id VARCHAR NOT NULL,
        included BOOLEAN NOT NULL, PRIMARY KEY(chapter_id,entry_id),
        FOREIGN KEY(chapter_id) REFERENCES logs (id) ON DELETE CASCADE,
        FOREIGN KEY(entry_id) REFERENCES logs (id) ON DELETE CASCADE
        )""")
    run("INSERT INTO chapter_choices SELECT chapter_id,entry_id,included FROM old_choices")
    run("DROP TABLE old_choices")
    op.create_index("ix_chapter_choices_entry_id", "chapter_choices", ["entry_id"])
    run("DROP TABLE chapter_people")
    run("DROP TABLE chapters")
    if run("PRAGMA foreign_key_check").first():
        raise RuntimeError("Invalid log relationship after migration.")


def downgrade() -> None:
    raise NotImplementedError("Restore the pre-migration backup with the previous image.")
