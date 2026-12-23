"""Every query on entries."""

from datetime import date, datetime

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from lifelog.db.models import Entry
from lifelog.errors import NotFound
from lifelog.vocabulary import Status


def get(db: Session, entry_id: str, *, deleted: bool = False) -> Entry:
    entry = db.scalar(select(Entry).where(Entry.id == entry_id).execution_options(include_deleted=deleted))
    if entry is None or (entry.deleted_at is not None) != deleted:
        raise NotFound("That entry isn't in your log.")
    return entry


def on_this_day(db: Session, day: date, *, limit: int = 4) -> list[Entry]:
    query = (
        select(Entry)
        .where(
            Entry.status == Status.HAPPENED,
            func.strftime("%m-%d", Entry.day) == day.strftime("%m-%d"),
            Entry.day < day,
        )
        .order_by(Entry.day.desc(), Entry.start_min)
        .limit(limit)
    )
    return list(db.scalars(query))


def deleted(db: Session) -> list[Entry]:
    query = (
        select(Entry)
        .execution_options(include_deleted=True)
        .where(Entry.deleted_at.is_not(None), Entry.deleted_by == "me")
    )
    return list(db.scalars(query.order_by(Entry.deleted_at.desc())))


def purge_deleted(db: Session, *, before: datetime) -> int:
    """Remove manual entries for good. Synced ones stay as markers, or the next sync would revive them."""
    old = db.scalars(
        select(Entry)
        .execution_options(include_deleted=True)
        .where(Entry.deleted_at < before, Entry.source == "manual")
    ).all()
    for entry in old:
        db.delete(entry)
    return len(old)


def from_source(db: Session, source: str) -> dict[str, Entry]:
    return {
        e.source_id: e
        for e in db.scalars(
            select(Entry).execution_options(include_deleted=True).where(Entry.source == source)
        )
        if e.source_id
    }


def favourites(db: Session) -> list[Entry]:
    return list(db.scalars(select(Entry).where(Entry.reuse.is_not(None)).order_by(Entry.title)))


def frequent(db: Session, *, since: date, limit: int = 4) -> list[Entry]:
    """The latest entry for each title logged at least twice by hand since the given day."""
    counts = (
        select(
            func.lower(Entry.title).label("title"),
            func.count().label("times"),
            func.max(Entry.day).label("day"),
        )
        .where(
            Entry.day >= since,
            Entry.status == Status.HAPPENED,
            or_(Entry.source == "manual", Entry.source_id.is_(None)),
        )
        .group_by(func.lower(Entry.title))
        .having(func.count() > 1)
        .order_by(func.count().desc())
        .limit(limit)
        .subquery()
    )
    query = (
        select(Entry)
        .join(counts, (func.lower(Entry.title) == counts.c.title) & (Entry.day == counts.c.day))
        .order_by(counts.c.times.desc())
    )
    return list({e.title.lower(): e for e in db.scalars(query)}.values())


def pending(db: Session, on: date) -> list[Entry]:
    return list(
        db.scalars(
            select(Entry)
            .where(Entry.day <= on, Entry.status.in_(["planned", "ongoing"]))
            .order_by(Entry.day.desc())
        )
    )


def ongoing(db: Session) -> list[Entry]:
    """Started and not finished, latest first."""
    query = select(Entry).where(Entry.status == Status.ONGOING)
    return list(db.scalars(query.order_by(Entry.day.desc(), Entry.start_min.desc())))


def inside(db: Session, entry_id: str) -> list[Entry]:
    query = select(Entry).where(Entry.parent_id == entry_id)
    return list(db.scalars(query.order_by(Entry.day, Entry.start_min, Entry.created_at)))
