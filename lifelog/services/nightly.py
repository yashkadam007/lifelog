"""Nightly upkeep: a consistent copy of the database, then clearing out what was deleted long ago."""

import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

from lifelog.config import get_settings
from lifelog.db.session import unit_of_work
from lifelog.services import entries

KEEP_DAILY = 14
KEEP_MONTHLY = 12


def back_up(database: Path, folder: Path, today: date) -> Path:
    """Copy with SQLite's own backup, verify the copy, and only then make it visible."""
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"lifelog-{today.isoformat()}.db"
    partial = target.with_suffix(".partial")
    partial.unlink(missing_ok=True)
    with closing(sqlite3.connect(database)) as source, closing(sqlite3.connect(partial)) as copy:
        source.backup(copy)
        copy.execute("PRAGMA journal_mode=DELETE")
        if copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise RuntimeError("The backup failed its integrity check")
    partial.replace(target)
    _prune(folder)
    return target


def _prune(folder: Path) -> None:
    copies = sorted(folder.glob("lifelog-????-??-??.db"), reverse=True)
    firsts = {c.stem[8:15]: c for c in copies}  # the oldest copy kept for each month
    keep = {*copies[:KEEP_DAILY], *list(firsts.values())[:KEEP_MONTHLY]}
    for copy in copies:
        if copy not in keep:
            copy.unlink()


def latest_backup(folder: Path) -> str | None:
    copies = sorted(folder.glob("lifelog-????-??-??.db"))
    return copies[-1].stem[8:] if copies else None


def main() -> None:
    settings = get_settings()
    target = back_up(settings.database, settings.backup_dir, settings.now().date())
    with unit_of_work() as db:
        purged = entries.purge(db)
    print(f"Backed up to {target.name}; {purged} old deleted entries cleared")


if __name__ == "__main__":
    main()
