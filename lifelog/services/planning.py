"""Suggest openings in the local log. Assign a time only after reviewing the selection."""

from dataclasses import dataclass
from datetime import date, timedelta

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import preferences, tasks
from lifelog.db.models import Task
from lifelog.errors import Invalid
from lifelog.services import history
from lifelog.timeline import DAY, Span, gaps


@dataclass
class Options:
    day: date
    windows: list[Span]
    candidates: list[Task]
    reserved: list[Task]
    untimed: list[str]


def options(db: Session, day: date) -> Options:
    now = get_settings().now()
    if day < now.date():
        raise Invalid("Choose today or a future day.")
    settings = preferences.get(db)
    start = settings.waking_start
    if day == now.date():
        start = max(start, now.hour * 60 + now.minute + 1)
    end = settings.waking_end
    occupied = []
    untimed = []
    for e in history.read(db, day - timedelta(days=1), day).entries:
        if e.status == "skipped":
            continue
        offset = (e.day - day).days * DAY
        if e.start_min is None:
            if e.day == day and e.status == "planned":
                untimed.append(e.title)
            continue
        # Without a known end, avoid recommending time during an open commitment.
        until = e.end_min or (e.start_min + DAY if e.status == "ongoing" else DAY)
        occupied.append(Span(offset + e.start_min, offset + until))
    candidates = []
    reserved = []
    for t in tasks.open_tasks(db):
        if t.someday:
            continue
        if t.day == day and t.planned_min is not None:
            occupied.append(Span(t.planned_min, t.planned_min + t.estimate_min))
            reserved.append(t)
        elif (not t.day or t.day == day or t.day < now.date()) and not t.waiting_for:
            candidates.append(t)
        elif t.day == day:
            untimed.append(t.title)
    candidates.sort(key=lambda t: (t.deadline or date.max, t.day or date.max, t.estimate_min or DAY, t.title))
    return Options(
        day,
        gaps(occupied, start=start, end=end, minimum=1),
        candidates,
        sorted(reserved, key=lambda t: t.planned_min),
        untimed,
    )


class Selection(BaseModel):
    id: str
    day: date | None
    estimate_min: int = Field(ge=1, le=DAY)


class Booking(BaseModel):
    day: date
    start: int = Field(ge=0, lt=DAY)
    items: list[Selection] = Field(min_length=1, max_length=50)


def book(db: Session, plan: Booking, *, undo: bool = False) -> None:
    tasks.reserve_write(db)
    if len(set(i.id for i in plan.items)) != len(plan.items):
        raise Invalid("Choose each task only once.")
    cursor = plan.start
    if not undo:
        choices = options(db, plan.day)
        end = cursor + sum(i.estimate_min for i in plan.items)
        if not any(s.start <= cursor and end <= s.end for s in choices.windows):
            raise Invalid("This time is no longer open. Refresh the planner.")
        available = {t.id for t in choices.candidates}
    for item in plan.items:
        t = tasks.get(db, item.id)
        if t.done_day or t.estimate_min != item.estimate_min:
            raise Invalid("A selected task changed. Review the plan again.")
        if undo:
            if (t.day, t.planned_min) != (plan.day, cursor) or (
                item.day is None and t.repeat and t.repeat["basis"] == "scheduled"
            ):
                raise Invalid("That plan has changed.")
            t.day, t.planned_min = item.day, None
        else:
            if t.id not in available or t.day != item.day:
                raise Invalid("A selected task is no longer available.")
            t.day, t.planned_min = plan.day, cursor
        cursor += item.estimate_min
    db.flush()
