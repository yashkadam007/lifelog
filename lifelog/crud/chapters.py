"""Every query on chapters."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from lifelog.db.models import Chapter
from lifelog.errors import NotFound


def get(db: Session, chapter_id: str) -> Chapter:
    chapter = db.get(Chapter, chapter_id)
    if chapter is None:
        raise NotFound("That chapter doesn't exist.")
    return chapter


def children(db: Session, chapter_id: str) -> list[Chapter]:
    query = select(Chapter).where(Chapter.parent_id == chapter_id)
    return list(db.scalars(query.order_by(Chapter.start_day, Chapter.title)))
