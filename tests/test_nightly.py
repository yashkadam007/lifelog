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
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
