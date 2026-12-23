"""A year, or everything so far, added up."""

from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import preferences as preference_crud
from lifelog.db.models import Chapter, Entry
from lifelog.services import history
from lifelog.services.history import travelled
from lifelog.services.summaries import Summary, minutes, spans
from lifelog.timeline import within_hours


@dataclass
class Period:
    label: str  # "2026-03", or "2026" when looking at everything
    entries: int
    minutes: int


@dataclass
class PersonTime:
    name: str
    times: int
    minutes: int
    trip_days: int


@dataclass
class Year:
    year: int | None
    years: list[int]
    start: date
    end: date  # today, if the year isn't over
    summary: Summary
    overlap: str
    periods: list[Period]
    chapters: list[Chapter]
    days_away: int
    new_places: int
    waking_share: float
    people: list[PersonTime]


def year(db: Session, which: int | None) -> Year:
    today, preferences = get_settings().now().date(), preference_crud.get(db)
    timeline = history.read(db)
    _, all_days = timeline.travel
    dates = {e.day for e in timeline.done} | all_days
    years = sorted(
        {today.year, *(d.year for d in dates), *(c.day.year for c in timeline.chapters if c.day <= today)}
    )
    start = date(which, 1, 1) if which else min(dates, default=today)
    end = max(start, min(date(which, 12, 31), today)) if which else today
    window = history.read(db, start, date(which, 12, 31) if which else end) if which else timeline
    entries, chapters = window.done, window.chapters
    summary = window.summary(preferences.overlap)
    first_visits = [v[0] for group in timeline.by_place().values() if (v := group.visits())]
    waking = ((end - start).days + 1) * (preferences.waking_end - preferences.waking_start)
    awake = within_hours(spans(entries, start), preferences.waking_start, preferences.waking_end)
    labels = [f"{which}-{month:02}" for month in range(1, 13)] if which else [str(y) for y in years]
    by_label: dict[str, list[Entry]] = {label: [] for label in labels}
    for entry in entries:
        by_label[entry.day.isoformat()[: len(labels[0])]].append(entry)
    return Year(
        year=which,
        years=years,
        start=start,
        end=end,
        summary=summary,
        overlap=preferences.overlap,
        periods=[Period(k, len(v), minutes(v)) for k, v in by_label.items()],
        chapters=chapters,
        days_away=summary.trip_days,
        new_places=sum(start <= day <= end for day in first_visits),
        waking_share=awake / waking if waking > 0 else 0,
        people=_people(entries, chapters, min(today, end), start),
    )


def _people(entries: list[Entry], chapters: list[Chapter], through: date, since: date) -> list[PersonTime]:
    begun = [c for c in chapters if travelled([c], through, since)[0]]
    together = history.group_people(entries, begun)
    result = [
        PersonTime(
            name,
            len({e.parent_id or e.id for e in shared}),
            minutes(shared),
            len(travelled(trips, through, since)[1]),
        )
        for name, (shared, trips) in together.items()
    ]
    return sorted(result, key=lambda p: (-p.minutes, -p.times, -p.trip_days, p.name))
