from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from lifelog.db.models import Capture, ChapterChoice, Journal, Separate


def choices(db: Session, entry_id: str) -> dict[str, ChapterChoice]:
    return {
        row.chapter_id: row
        for row in db.scalars(select(ChapterChoice).where(ChapterChoice.entry_id == entry_id))
    }


def journal(db: Session, day: date) -> Journal | None:
    return db.get(Journal, day)


def notes(db: Session) -> list[Journal]:
    return list(db.scalars(select(Journal).order_by(Journal.day)))


def separate(db: Session) -> set[tuple[str, str]]:
    return {(p.manual, p.synced) for p in db.scalars(select(Separate))}


def receipt(db: Session, key: str) -> Capture | None:
    return db.get(Capture, key)
