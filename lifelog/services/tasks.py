"""Rules for to-dos. A task waits, with or without a day. Doing it writes it into the log."""

import re
from calendar import monthrange
from dataclasses import dataclass
from datetime import date, timedelta

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import tasks as task_crud
from lifelog.db.models import Entry, Task
from lifelog.errors import Invalid
from lifelog.parsing.draft import Repeat
from lifelog.parsing.rules import guess_category
from lifelog.services import entries


class Schedule(BaseModel):
    deadline: date | None = None
    reminder_day: date | None = None
    reminder_min: int | None = Field(default=None, ge=0, lt=1440)
    repeat: Repeat | None = None


class NewTask(Schedule):
    title: str = Field(min_length=1, max_length=160)
    day: date | None = None
    note: str = Field(default="", max_length=2000)


class TaskChange(Schedule):
    """Only the fields that were sent are changed. A null day puts the task back on the list."""

    title: str | None = Field(default=None, min_length=1, max_length=160)
    day: date | None = None
    note: str | None = Field(default=None, max_length=2000)


@dataclass
class TaskList:
    today: date
    open: list[Task]
    done: list[Task]
    due: list[Task]


class Completion(BaseModel):
    day: date | None = None


def everything(db: Session) -> TaskList:
    now = get_settings().now()
    active = task_crud.open_tasks(db)
    due_now = [
        t
        for t in active
        if t.reminder_day
        and (t.reminder_day, t.reminder_min or 0) <= (now.date(), now.hour * 60 + now.minute)
    ]
    return TaskList(now.date(), active, task_crud.done(db, limit=None), due_now)


def due(db: Session, day: date) -> list[Task]:
    """What is set for a day. Today also collects whatever was set for earlier and not done."""
    today = get_settings().now().date()
    return task_crud.open_tasks(db, start=None if day == today else day, end=day)


def create(db: Session, item: NewTask) -> Task:
    task = Task(title=_title(item.title), day=item.day, note=item.note.strip())
    _schedule(task, item)
    db.add(task)
    db.flush()
    return task


def change(db: Session, task_id: str, changes: TaskChange) -> Task:
    task = task_crud.get(db, task_id)
    if task.done_day:
        raise Invalid("Reopen this to-do before changing it.")
    if "title" in changes.model_fields_set:
        task.title = _title(changes.title or "")
    if "day" in changes.model_fields_set:
        if task.repeat and changes.day != task.day:
            task.repeat = {**task.repeat, "anchor": None}
        task.day = changes.day
    if "note" in changes.model_fields_set:
        task.note = (changes.note or "").strip()
    _schedule(task, changes)
    return task


def _schedule(task: Task, update: Schedule) -> None:
    for key in ("deadline", "reminder_day", "reminder_min"):
        if key in update.model_fields_set:
            setattr(task, key, getattr(update, key))
    if "repeat" in update.model_fields_set:
        task.repeat = update.repeat.model_dump() if update.repeat else None
    if (task.reminder_day is None) != (task.reminder_min is None):
        raise Invalid("A reminder needs both a date and a time.")
    if task.repeat and task.repeat["basis"] == "scheduled" and not task.day:
        raise Invalid("Choose the first day for this schedule.")


def _next(base: date, rule: Repeat) -> date:
    if rule.unit in ("day", "week"):
        return base + timedelta(days=rule.every * (7 if rule.unit == "week" else 1))
    year, m = divmod(base.year * 12 + base.month - 1 + rule.every * (12 if rule.unit == "year" else 1), 12)
    return date(year, m + 1, min(rule.anchor or base.day, monthrange(year, m + 1)[1]))


def _repeat(db: Session, task: Task) -> None:
    if not task.repeat:
        return
    rule = Repeat.model_validate(task.repeat)
    base = task.done_day if rule.basis == "completed" else task.day
    if rule.basis == "scheduled" and not rule.anchor:
        rule.anchor = base.day
    try:
        on = _next(base, rule)
        while on <= task.done_day:
            on = _next(on, rule)
        shift = on - (task.day or task.done_day)
        following = Task(
            title=task.title,
            note=task.note,
            day=on,
            previous_id=task.id,
            repeat=rule.model_dump(),
            deadline=task.deadline + shift if task.deadline else None,
            reminder_min=task.reminder_min,
            reminder_day=task.reminder_day + shift if task.reminder_day else None,
        )
    except (OverflowError, ValueError) as exc:
        raise Invalid("That repeat date is out of range.") from exc
    db.add(following)


def words(title: str) -> set[str]:
    tokens = re.findall(r"\w+", title.casefold())
    past = {
        "bought": "buy",
        "paid": "pay",
        "got": "get",
        "sent": "send",
        "took": "take",
        "did": "do",
        "went": "go",
    }
    return {
        re.sub(r"(?:ing|ed|e|s)$", "", past.get(t, t))
        for t in tokens
        if t
        not in {
            "i",
            "my",
            "a",
            "an",
            "the",
            "to",
            "this",
            "just",
            "finished",
            "done",
            "completed",
            "already",
            "yesterday",
            "today",
        }
    }


def matches(title: str, active: list[Task]) -> list[Task]:
    text = words(title)
    return [
        t for t in active if (keys := words(t.title)) and (keys == text or len(keys) >= 2 and keys <= text)
    ]


def link(db: Session, task_id: str, entry: Entry, *, owns: bool = False) -> Task:
    task = task_crud.get(db, task_id)
    if task.done_day or entry.status != "happened" or task_crud.for_entry(db, entry.id):
        raise Invalid("This to-do or entry has already changed. Check your log.")
    task.done_day, task.entry_id, task.owns_entry = entry.day, entry.id, owns
    _repeat(db, task)
    db.flush()
    return task


def finish(db: Session, task_id: str, day: date | None) -> Task:
    """Tick it off and log it on the day it was done, with no made-up time."""
    task = task_crud.get(db, task_id)
    if task.done_day:
        return task
    on = day or get_settings().now().date()
    category = guess_category(task.title, category_crud.words(db))
    item = entries.NewEntry(title=task.title, day=on, category=category, note=task.note)
    return link(db, task.id, entries.create(db, [item])[0], owns=True)


def reopen(db: Session, task_id: str) -> Task:
    """Untick it and take back the entry it added."""
    task = task_crud.get(db, task_id)
    if following := task_crud.following(db, task):
        if following.done_day:
            raise Invalid("Reopen the later completion first.")
        db.delete(following)
    entry = db.get(Entry, task.entry_id) if task.entry_id else None
    if task.owns_entry and entry and entry.deleted_at is None:
        entries.remove(db, entry.id)
    task.done_day = task.entry_id = None
    db.flush()
    return task


def remove(db: Session, task_id: str) -> None:
    db.delete(task_crud.get(db, task_id))


def _title(text: str) -> str:
    title = " ".join(text.split())
    if not title:
        raise Invalid("Give it a name.")
    return title[:1].upper() + title[1:]
