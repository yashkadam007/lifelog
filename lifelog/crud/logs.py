"""The shared timeline, including chapters that began before the requested dates."""

from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from lifelog.db.models import Log


def window(db: Session, start: date | None, end: date | None) -> list[Log]:
    query = select(Log)
    if start:
        query = query.where(
            or_(Log.day >= start, (Log.kind == "chapter") & (Log.end_day.is_(None) | (Log.end_day >= start)))
        )
    if end:
        query = query.where(Log.day <= end)
    return list(db.scalars(query.order_by(Log.day, Log.start_min, Log.created_at)))
