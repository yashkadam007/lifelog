import sqlite3
from datetime import date, timedelta

from lifelog.services.nightly import KEEP_DAILY, back_up, latest_backup


def test_backup_restores_and_old_ones_go(api, add, settings):
    add("Worth keeping")
    target = back_up(settings.database, settings.backup_dir, date(2026, 11, 9))
    assert sqlite3.connect(target).execute("SELECT title FROM entries").fetchall() == [("Worth keeping",)]
    for n in range(1, 60):
        back_up(settings.database, settings.backup_dir, date(2026, 11, 9) + timedelta(days=n))
    names = sorted(p.name for p in settings.backup_dir.iterdir())
    assert latest_backup(settings.backup_dir) == "2027-01-07"
    assert KEEP_DAILY < len(names) <= KEEP_DAILY + 3
    assert "lifelog-2026-11-09.db" in names


def test_models_match_the_migrations(settings):
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext

    from lifelog.db.models import Base
    from lifelog.db.session import get_engine, migrate

    migrate()
    with get_engine().connect() as connection:
        found = compare_metadata(MigrationContext.configure(connection), Base.metadata)
        # SQLAlchemy can't read the rules of a foreign key that was added to an existing table; SQLite can.
        differences = [
            d for d in found if not (d[0].endswith("_fk") and d[1].table.name in ("entries", "chapters"))
        ]
        assert differences == []
        for table in ("entries", "chapters"):
            keys = connection.exec_driver_sql(f"PRAGMA foreign_key_list({table})").fetchall()
            assert {(k[3], k[2], k[6]) for k in keys} == {
                ("parent_id", table, "SET NULL"),
                ("place_id", "places", "SET NULL"),
            }


def test_an_older_log_upgrades_without_losing_links(settings):
    from alembic import command
    from alembic.config import Config

    from lifelog.db.session import get_engine, migrate

    config = Config()
    config.set_main_option("script_location", "migrations")
    command.upgrade(config, "0001")
    with get_engine().begin() as connection:
        run = connection.exec_driver_sql
        run("INSERT INTO people (id, name, relation, note) VALUES ('p', 'Sam', '', '')")
        run(
            "INSERT INTO entries (id, title, category, status, day, timezone, note, fields, source, created_at, updated_at)"
            " VALUES ('e', 'Dinner', 'food', 'happened', '2026-11-08', 'UTC', '', '{}', 'manual', '2026-11-08', '2026-11-08')"
        )
        run("INSERT INTO entry_people (entry_id, person_id) VALUES ('e', 'p')")
    migrate()
    with get_engine().connect() as connection:
        assert connection.exec_driver_sql("SELECT count(*) FROM entry_people").scalar() == 1
        assert connection.exec_driver_sql("SELECT count(*) FROM categories").scalar() == 6
