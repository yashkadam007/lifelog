import sqlite3
from datetime import date, timedelta

from lifelog.services.nightly import KEEP_DAILY, back_up, latest_backup


def test_backup_restores_and_old_ones_go(api, add, settings):
    add("Worth keeping")
    target = back_up(settings.database, settings.backup_dir, date(2026, 11, 9))
    assert sqlite3.connect(target).execute("SELECT title FROM logs").fetchall() == [("Worth keeping",)]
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
        differences = [d for d in found if not (d[0].endswith("_fk") and d[1].table.name in ("logs",))]
        assert differences == []
        for table in ("logs",):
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
        assert connection.exec_driver_sql("SELECT count(*) FROM log_people").scalar() == 1
        assert connection.exec_driver_sql("SELECT count(*) FROM categories").scalar() == 6


def test_unify_preserves_each_link(settings):
    from alembic import command
    from alembic.config import Config

    from lifelog.db.session import get_engine, migrate

    config = Config()
    config.set_main_option("script_location", "migrations")
    command.upgrade(config, "0006")
    with get_engine().begin() as connection:
        run = connection.exec_driver_sql
        run("INSERT INTO people VALUES ('p','Guest','','')")
        run("INSERT INTO places (id,name) VALUES ('v','Northfield')")
        run("INSERT INTO labels VALUES ('l','food','Toast')")
        run("""INSERT INTO entries (id,title,category,status,day,timezone,note,fields,source,source_id,
          created_at,updated_at,distance_km,parent_id) VALUES
          ('e','Walk','other','happened','2025-01-01','UTC','Note','{}','manual',NULL,'2025-01-01','2025-01-02',3.75,NULL),
          ('w','Run','exercise','happened','2025-01-01','UTC','Another','{"Shoes":"Blue","Average heart rate":"150 bpm"}',
          'fitlog','remote','2025-01-01','2025-01-02',5,'e')""")
        run("""INSERT INTO chapters (id,title,type,start_day,parent_id,place_id,goal,note,said,created_at)
           VALUES ('c','Break','trip','2025-01-01',NULL,'v','','Note','Original','2025-01-01'),
                  ('s','Stop','trip','2025-01-01','c','v','','','Stop','2025-01-01')""")
        run("INSERT INTO entry_people VALUES ('w','p')")
        run("INSERT INTO chapter_people VALUES ('s','p')")
        run("INSERT INTO entry_labels VALUES ('e','l')")
        run("INSERT INTO chapter_choices VALUES ('c','e',0),('s','w',1)")
        run("""INSERT INTO tasks (id,title,note,entry_id,owns_entry,created_at)
           VALUES ('a','A','','e',1,'2025-01-01'), ('b','B','',NULL,1,'2025-01-01')""")
        run("INSERT INTO task_dependencies VALUES ('b','a')")
        run("""INSERT INTO separate_workouts (manual,synced,undo) VALUES ('e','w','{"version":"1"}')""")
        run("""INSERT INTO captures VALUES ('key','{"entries":["e"]}')""")
    migrate()
    with get_engine().connect() as connection:
        run = connection.exec_driver_sql
        assert not run("PRAGMA foreign_key_check").all()
        assert run("PRAGMA integrity_check").scalar() == "ok"
        assert run("SELECT id,parent_id FROM logs ORDER BY id").all() == [
            ("c", None),
            ("e", None),
            ("s", "c"),
            ("w", "e"),
        ]
        assert run("SELECT place_id,said FROM logs WHERE id='c'").one() == ("v", "Original")
        assert run("SELECT json_extract(details,'$.distance_km') FROM logs WHERE id='e'").scalar() == 3.75
        assert run("SELECT source_id,note,details,fields FROM logs WHERE id='w'").one() == (
            "remote",
            "Another",
            "{}",
            '{"Shoes": "Blue"}',
        )
        assert run("SELECT * FROM log_people ORDER BY log_id").all() == [("s", "p"), ("w", "p")]
        assert run("SELECT * FROM log_labels").one() == ("e", "l")
        assert run("SELECT * FROM chapter_choices ORDER BY chapter_id").all() == [
            ("c", "e", 0),
            ("s", "w", 1),
        ]
        assert run("SELECT entry_id FROM tasks WHERE id='a'").scalar() == "e"
        assert run("SELECT * FROM task_dependencies").one() == ("b", "a")
        assert run("SELECT manual,synced,undo FROM separate_workouts").one() == ("e", "w", '{"version":"1"}')
        assert run("SELECT result FROM captures").scalar() == '{"entries":["e"]}'
