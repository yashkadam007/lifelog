"""Rules for to-dos. A task waits, with or without a day. Doing it writes it into the log."""

from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import tasks as task_crud
from lifelog.db.models import Entry, Task
from lifelog.errors import Invalid
from lifelog.parsing.rules import guess_category
from lifelog.services import entries


class NewTask(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    day: date | None = None
    note: str = Field(default="", max_length=2000)


class TaskChange(BaseModel):
    """Only the fields that were sent are changed. A null day puts the task back on the list."""

    title: str | None = Field(default=None, min_length=1, max_length=160)
    day: date | None = None
    note: str | None = Field(default=None, max_length=2000)


@dataclass
class TaskList:
    today: date
    open: list[Task]
    done: list[Task]


def everything(db: Session) -> TaskList:
    return TaskList(get_settings().now().date(), task_crud.open_tasks(db), task_crud.done(db))


def due(db: Session, day: date) -> list[Task]:
    """What is set for a day. Today also collects whatever was set for earlier and not done."""
    today = get_settings().now().date()
    return task_crud.open_tasks(db, start=None if day == today else day, end=day)


def create(db: Session, item: NewTask) -> Task:
    task = Task(title=_title(item.title), day=item.day, note=item.note.strip())
    db.add(task)
    db.flush()
    return task


def change(db: Session, task_id: str, changes: TaskChange) -> Task:
    task = task_crud.get(db, task_id)
    if "title" in changes.model_fields_set:
        task.title = _title(changes.title or "")
    if "day" in changes.model_fields_set:
        task.day = changes.day
    if "note" in changes.model_fields_set:
        task.note = (changes.note or "").strip()
    return task


def finish(db: Session, task_id: str, day: date | None) -> Task:
    """Tick it off and log it on the day it was done, with no made-up time."""
    task = task_crud.get(db, task_id)
    if task.done_day:
        return task
    task.done_day = day or get_settings().now().date()
    category = guess_category(task.title, category_crud.words(db))
    item = entries.NewEntry(title=task.title, day=task.done_day, category=category, note=task.note)
    task.entry_id = entries.create(db, [item])[0].id
    db.flush()
    return task


def reopen(db: Session, task_id: str) -> Task:
    """Untick it and take back the entry it added."""
    task = task_crud.get(db, task_id)
    entry = db.get(Entry, task.entry_id) if task.entry_id else None
    if entry and entry.deleted_at is None:
        entries.remove(db, entry.id)
    task.done_day = task.entry_id = None
    return task


def remove(db: Session, task_id: str) -> None:
    db.delete(task_crud.get(db, task_id))


def _title(text: str) -> str:
    title = " ".join(text.split())
    if not title:
        raise Invalid("Give it a name.")
    return title[:1].upper() + title[1:]
