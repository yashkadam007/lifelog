"""The day view, and the plain range behind the week and month views."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import entries as entry_crud
from lifelog.crud import preferences as preference_crud
from lifelog.crud import review
from lifelog.crud import tasks as task_crud
from lifelog.db.models import Chapter, Entry, Task
from lifelog.errors import Invalid
from lifelog.services import history, sync, tasks
from lifelog.services.summaries import Summary, days_by_category, spans
from lifelog.timeline import DAY, Span, covered, gaps
from lifelog.vocabulary import Status


@dataclass
class Day:
    day: date
    today: date
    now_min: int
    entries: list[Entry]
    carried: list[Entry]  # started yesterday and ran past midnight
    ongoing: list[Entry]  # started on any day and still going; only today shows them
    tasks: list[Task]
    chapters: list[Chapter]
    summary: Summary
    waking_minutes: int  # so far, if the day is today
    logged_waking_minutes: int
    gaps: list[Span]
    on_this_day: list[Entry]
    note: str
    skipped: list
    awaiting: list[Entry]
    overdue: list[Task]


@dataclass
class Range:
    start: date
    end: date
    today: date
    entries: list[Entry]
    chapters: list[Chapter]
    tasks: list[Task]
    summary: Summary
    days: dict[date, dict[str, int]]  # minutes per category, for each logged day


def day(db: Session, on: date | None) -> Day:
    now, preferences = get_settings().now(), preference_crud.get(db)
    on = on or now.date()
    journal = review.journal(db, on)
    window = history.read(db, on, on)
    entries = window.entries
    yesterday = on - timedelta(days=1)
    nearby = history.read(db, yesterday, yesterday).entries
    carried = [e for e in nearby if e.day < on and (e.end_min or 0) > DAY and e.status != Status.SKIPPED]
    done = [e for e in [*carried, *entries] if e.status == Status.HAPPENED]

    now_min = now.hour * 60 + now.minute
    until = preferences.waking_end
    if on >= now.date():
        until = min(until, now_min) if on == now.date() else preferences.waking_start
    until = max(until, preferences.waking_start)
    logged = spans(done, on)
    # A plan, and whatever is still going on, fill their own slot.
    filled = spans([e for e in entries if e.status == Status.PLANNED], on)
    filled += [
        Span(e.start_min, max(now_min, e.start_min))
        for e in entries
        if e.status == Status.ONGOING and e.start_min is not None and on == now.date()
    ]
    waking = [s for s in (x.clipped(preferences.waking_start, until) for x in logged) if s]
    skipped = journal.skipped if journal else []
    scheduled = tasks.due(db, on)
    filled.extend(
        Span(t.planned_min, t.planned_min + t.estimate_min)
        for t in scheduled
        if t.day == on and t.planned_min is not None
    )
    awaiting = (
        [
            e
            for e in entry_crud.pending(db, on)
            if e.day < on or e.start_min is None or e.start_min <= now_min or on < now.date()
        ]
        if on <= now.date()
        else []
    )
    overdue = (
        [task for task in task_crud.open_tasks(db) if any(d and d < on for d in (task.day, task.deadline))]
        if on <= now.date()
        else []
    )
    memories = entry_crud.on_this_day(db, on)
    sync.measurements([*entries, *carried, *memories])
    return Day(
        day=on,
        today=now.date(),
        now_min=now_min,
        entries=entries,
        carried=carried,
        chapters=window.chapters,
        ongoing=entry_crud.ongoing(db) if on == now.date() else [],
        tasks=scheduled,
        summary=window.summary(preferences.overlap),
        waking_minutes=until - preferences.waking_start,
        logged_waking_minutes=covered(waking),
        gaps=[gap for gap in _gaps(logged, filled, until) if [gap.start, gap.end] not in skipped],
        awaiting=awaiting,
        overdue=overdue,
        on_this_day=memories,
        note=journal.note if journal else "",
        skipped=skipped,
    )


def _gaps(logged: list[Span], filled: list[Span], until: int) -> list[Span]:
    """Empty stretches between logged things. The day's edges aren't gaps."""
    if not logged:
        return []
    first, last = min(s.start for s in logged), max(s.end for s in logged)
    return gaps([*logged, *filled], start=max(first, 0), end=min(last, until))


def between(db: Session, start: date, end: date) -> Range:
    if not timedelta(0) <= end - start <= timedelta(days=62):
        raise Invalid("Ask for between one day and two months.")
    window = history.read(db, start, end)
    entries, overlap = window.entries, preference_crud.get(db).overlap
    sync.measurements(entries)
    return Range(
        start=start,
        end=end,
        today=get_settings().now().date(),
        entries=entries,
        chapters=window.chapters,
        tasks=task_crud.open_tasks(db, start=start, end=end),
        summary=window.summary(overlap),
        days=days_by_category(window.done, overlap),
    )
