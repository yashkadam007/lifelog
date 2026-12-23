"""Every query on categories."""

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from lifelog.db.models import CategoryRow, Chapter, Entry, Task
from lifelog.errors import NotFound
from lifelog.vocabulary import CategoryWords


def everything(db: Session) -> list[CategoryRow]:
    return list(db.scalars(select(CategoryRow).order_by(CategoryRow.position)))


def words(db: Session) -> list[CategoryWords]:
    return [CategoryWords(c.key, c.name, c.words) for c in everything(db)]


def get(db: Session, key: str) -> CategoryRow:
    category = db.get(CategoryRow, key)
    if category is None:
        raise NotFound("That category doesn't exist.")
    return category


def named(db: Session, name: str) -> CategoryRow | None:
    return db.scalar(select(CategoryRow).where(CategoryRow.name == name))


def next_position(db: Session) -> int:
    return (db.scalar(select(func.max(CategoryRow.position))) or 0) + 1


def move_everything(db: Session, *, old: str, new: str) -> None:
    db.execute(update(Task).where(Task.category == old).values(category=new))
    db.execute(update(Entry).where(Entry.category == old).values(category=new))
    for chapter in db.scalars(select(Chapter)):
        if chapter.rule_category == old:
            chapter.details = {**chapter.details, "rule_category": new}
