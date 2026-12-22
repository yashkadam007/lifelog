"""Every query on chapters."""

from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from lifelog.db.models import Chapter
from lifelog.errors import NotFound


def get(db: Session, chapter_id: str) -> Chapter:
    chapter = db.get(Chapter, chapter_id)
    if chapter is None:
        raise NotFound("That chapter doesn't exist.")
    return chapter


def everything(db: Session) -> list[Chapter]:
    return list(db.scalars(select(Chapter).order_by(Chapter.start_day.desc(), Chapter.title)))


def touching(db: Session, start: date, end: date) -> list[Chapter]:
    """Chapters running on any day in the range, outer ones before the ones inside them."""
    query = select(Chapter).where(
        Chapter.start_day <= end, or_(Chapter.end_day.is_(None), Chapter.end_day >= start)
    )
    return list(
        db.scalars(
            query.order_by(
                Chapter.start_day,
                func.ifnull(Chapter.end_day, "9999").desc(),
                Chapter.parent_id.is_not(None),
                Chapter.title,
            )
        )
    )


def children(db: Session, chapter_id: str) -> list[Chapter]:
    query = select(Chapter).where(Chapter.parent_id == chapter_id)
    return list(db.scalars(query.order_by(Chapter.start_day, Chapter.title)))
