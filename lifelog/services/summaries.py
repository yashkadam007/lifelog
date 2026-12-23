"""Totals over a set of entries. Only what happened counts."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from lifelog.db.models import Entry
from lifelog.timeline import DAY, Span, covered, full_by_key, split_by_key
from lifelog.vocabulary import Overlap, Status


@dataclass
class Summary:
    entries: int
    logged_minutes: int
    people: list[tuple[str, int]]
    category_minutes: dict[str, int]
    logged_days: int
    trips: int = 0
    trip_days: int = 0


def happened(entries: Iterable[Entry]) -> list[Entry]:
    return [e for e in entries if e.status == Status.HAPPENED]


def outermost(entries: Iterable[Entry]) -> list[Entry]:
    """Leave out anything whose outing is here too, so an evening with Sam isn't also counted as dinner with Sam."""
    entries = list(entries)
    present = {e.id for e in entries}
    return [e for e in entries if e.parent_id not in present]


def _loose_minutes(entries: list[Entry]) -> list[tuple[str, int]]:
    """Lengths with no clock time. Inside an outing that is counted, that time is already covered."""
    return [(e.category, e.duration_min) for e in outermost(entries) if e.duration_min]


def spans(entries: Iterable[Entry], origin: date) -> list[Span]:
    """Timed entries as minutes since midnight on `origin`, so days line up on one axis."""
    return [
        Span(offset + e.start_min, offset + e.end_min, e.category)
        for e in entries
        if e.start_min is not None and e.end_min is not None
        for offset in [(e.day - origin).days * DAY]
    ]


def minutes(entries: Iterable[Entry]) -> int:
    """Time covered by these entries, counting an hour with two of them once."""
    entries = list(entries)
    origin = min((e.day for e in entries), default=date.min)
    return covered(spans(entries, origin)) + sum(m for _, m in _loose_minutes(entries))


def category_minutes(entries: Iterable[Entry], overlap: str) -> dict[str, int]:
    """Minutes per category. Overlapping entries share the hour, or each get all of it."""
    entries = list(entries)
    origin = min((e.day for e in entries), default=date.min)
    timed = spans(entries, origin)
    totals = Counter(full_by_key(timed) if overlap == Overlap.BOTH else split_by_key(timed))
    for category, length in _loose_minutes(entries):
        totals[category] += length
    return {k: round(v) for k, v in totals.most_common()}


def days_by_category(entries: Iterable[Entry], overlap: str) -> dict[date, dict[str, int]]:
    """Each logged day's minutes per category. Time past midnight stays with the day it began."""
    grouped: dict[date, list[Entry]] = {}
    for entry in entries:
        grouped.setdefault(entry.day, []).append(entry)
    return {day: category_minutes(group, overlap) for day, group in grouped.items()}


def people_counts(entries: Iterable[Entry]) -> list[tuple[str, int]]:
    """How many times each person was there, counting an outing and what happened inside it once."""
    seen: dict[str, set[str]] = {}
    for entry in entries:
        for person in entry.people:
            seen.setdefault(person.name, set()).add(entry.parent_id or entry.id)
    return sorted(((name, len(times)) for name, times in seen.items()), key=lambda x: (-x[1], x[0]))


def summarise(entries: Iterable[Entry], overlap: str = Overlap.SPLIT) -> Summary:
    done = happened(entries)
    return Summary(
        entries=len(done),
        logged_minutes=minutes(done),
        logged_days=len({e.day for e in done}),
        people=people_counts(done),
        category_minutes=category_minutes(done, overlap),
    )
