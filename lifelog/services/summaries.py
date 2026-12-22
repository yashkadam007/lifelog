"""Totals over a set of entries. Planned and skipped entries never count."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta

from lifelog.db.models import Entry
from lifelog.timeline import DAY, Span, covered, split_by_key
from lifelog.vocabulary import Status


@dataclass
class Summary:
    entries: int
    logged_minutes: int
    run_km: float
    people: list[tuple[str, int]]
    category_minutes: dict[str, int]


def spans(entries: Iterable[Entry], origin: date) -> list[Span]:
    """Timed entries as minutes since midnight on `origin`, so days line up on one axis."""
    return [
        Span(offset + e.start_min, offset + e.end_min, e.category)
        for e in entries
        if e.start_min is not None and e.end_min is not None
        for offset in [(e.day - origin).days * DAY]
    ]


def summarise(entries: Iterable[Entry]) -> Summary:
    """Overlapping timed entries share their hours. Untimed durations are added as they are."""
    done = [e for e in entries if e.status == Status.HAPPENED]
    origin = min((e.day for e in done), default=date.min)
    timed = spans(done, origin)
    categories = Counter(split_by_key(timed))
    untimed = 0
    for entry in done:
        if entry.duration_min:
            untimed += entry.duration_min
            categories[entry.category] += entry.duration_min
    return Summary(
        entries=len(done),
        logged_minutes=covered(timed) + untimed,
        run_km=round(sum(e.distance_km or 0 for e in done if e.activity == "run"), 1),
        people=Counter(p.name for e in done for p in e.people).most_common(),
        category_minutes={k: round(v) for k, v in categories.most_common()},
    )


def weekly_run_km(entries: Iterable[Entry], start: date, end: date) -> list[tuple[date, float]]:
    """Kilometres in each Monday-to-Sunday week that touches the range."""
    monday = start - timedelta(days=start.weekday())
    totals: dict[date, float] = {}
    while monday <= end:
        totals[monday] = 0
        monday += timedelta(days=7)
    for entry in entries:
        week = entry.day - timedelta(days=entry.day.weekday())
        if entry.status == Status.HAPPENED and entry.activity == "run" and week in totals:
            totals[week] += entry.distance_km or 0
    return [(week, round(km, 1)) for week, km in totals.items()]
