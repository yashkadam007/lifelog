"""Totals over a set of entries. Only what happened counts."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta

from lifelog.db.models import Entry
from lifelog.timeline import DAY, Span, covered, full_by_key, split_by_key
from lifelog.vocabulary import Overlap, Status


@dataclass
class Summary:
    entries: int
    logged_minutes: int
    run_km: float
    people: list[tuple[str, int]]
    category_minutes: dict[str, int]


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


def run_km(entries: Iterable[Entry]) -> float:
    return round(sum(e.distance_km or 0 for e in entries if e.activity == "run"), 1)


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
        run_km=run_km(done),
        people=people_counts(done),
        category_minutes=category_minutes(done, overlap),
    )


def weekly_run_km(entries: Iterable[Entry], start: date, end: date) -> list[tuple[date, float]]:
    """Kilometres in each Monday-to-Sunday week that touches the range."""
    monday = start - timedelta(days=start.weekday())
    totals: dict[date, float] = {}
    while monday <= end:
        totals[monday] = 0
        monday += timedelta(days=7)
    for entry in happened(entries):
        week = entry.day - timedelta(days=entry.day.weekday())
        if entry.activity == "run" and week in totals:
            totals[week] += entry.distance_km or 0
    return [(week, round(km, 1)) for week, km in totals.items()]
