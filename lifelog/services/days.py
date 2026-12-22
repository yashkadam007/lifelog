"""The day view, and the plain range behind the week and month views."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.db.models import Chapter, Entry
from lifelog.errors import Invalid
from lifelog.services.summaries import Summary, spans, summarise
from lifelog.timeline import DAY, Span, covered, gaps
from lifelog.vocabulary import Status


@dataclass
class Day:
    day: date
    today: date
    now_min: int
    entries: list[Entry]
    carried: list[Entry]  # started yesterday and ran past midnight
    chapters: list[Chapter]
    summary: Summary
    waking_minutes: int  # so far, if the day is today
    logged_waking_minutes: int
    gaps: list[Span]
    on_this_day: list[Entry]


@dataclass
class Range:
    start: date
    end: date
    today: date
    entries: list[Entry]
    chapters: list[Chapter]
    summary: Summary


def day(db: Session, on: date | None) -> Day:
    settings = get_settings()
    now = settings.now()
    on = on or now.date()
    nearby = entry_crud.between(db, on - timedelta(days=1), on)
    entries = [e for e in nearby if e.day == on]
    carried = [e for e in nearby if e.day < on and (e.end_min or 0) > DAY and e.status != Status.SKIPPED]
    done = [e for e in [*carried, *entries] if e.status == Status.HAPPENED]

    now_min = now.hour * 60 + now.minute
    until = settings.waking_end
    if on >= now.date():
        until = min(until, now_min) if on == now.date() else settings.waking_start
    until = max(until, settings.waking_start)
    logged = spans(done, on)
    waking = [s for s in (x.clipped(settings.waking_start, until) for x in logged) if s]
    return Day(
        day=on,
        today=now.date(),
        now_min=now_min,
        entries=entries,
        carried=carried,
        chapters=chapter_crud.touching(db, on, on),
        summary=summarise(entries),
        waking_minutes=until - settings.waking_start,
        logged_waking_minutes=covered(waking),
        gaps=_gaps(logged, spans([e for e in entries if e.status == Status.PLANNED], on), until),
        on_this_day=entry_crud.on_this_day(db, on),
    )


def _gaps(logged: list[Span], planned: list[Span], until: int) -> list[Span]:
    """Empty stretches between logged things. A plan fills its own slot, and the day's edges aren't gaps."""
    if not logged:
        return []
    first, last = min(s.start for s in logged), max(s.end for s in logged)
    return gaps([*logged, *planned], start=max(first, 0), end=min(last, until))


def between(db: Session, start: date, end: date) -> Range:
    if not timedelta(0) <= end - start <= timedelta(days=62):
        raise Invalid("Ask for between one day and two months.")
    entries = entry_crud.between(db, start, end)
    return Range(
        start=start,
        end=end,
        today=get_settings().now().date(),
        entries=entries,
        chapters=chapter_crud.touching(db, start, end),
        summary=summarise(entries),
    )
