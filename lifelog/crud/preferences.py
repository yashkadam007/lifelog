"""The single row of preferences."""

from sqlalchemy import delete
from sqlalchemy.orm import Session

from lifelog.db.models import (
    Capture,
    Chapter,
    Entry,
    Journal,
    Label,
    Person,
    Place,
    Preferences,
    SyncState,
    Task,
)


def get(db: Session) -> Preferences:
    return db.get_one(Preferences, 1)


def erase_log(db: Session) -> None:
    """Delete everything a person wrote or imported. Categories and preferences stay."""
    for model in (Capture, Journal, Task, Chapter, Entry, Label, Person, Place, SyncState):
        db.execute(delete(model))
