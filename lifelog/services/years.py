"""A year, or everything so far, added up."""

from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import preferences as preference_crud
from lifelog.db.models import Chapter, Entry
from lifelog.services.summaries import Summary, happened, minutes, outermost, run_km, spans, summarise
from lifelog.services.trips import travelled
from lifelog.timeline import within_hours
from lifelog.vocabulary import ChapterType


@dataclass
class Period:
    label: str  # "2026-03", or "2026" when looking at everything
    entries: int
    minutes: int
    run_km: float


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
    runs: int
    days_away: int
    new_places: int
    waking_share: float
    people: list[PersonTime]


def year(db: Session, which: int | None) -> Year:
    today, preferences = get_settings().now().date(), preference_crud.get(db)
    years = sorted({*entry_crud.years(db), today.year})
    start = date(which or years[0], 1, 1)
    end = min(date(which, 12, 31), today) if which else today
    end = max(end, start)
    entries = happened(entry_crud.between(db, start, end))
    if which is None and entries:
        start = entries[0].day
    since = start if which else date.min  # a trip can be older than the first entry
    chapters = chapter_crud.touching(db, since, date(which, 12, 31) if which else end)
    _, away = travelled([c for c in chapters if c.type == ChapterType.TRIP], today)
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
        summary=summarise(entries, preferences.overlap),
        overlap=preferences.overlap,
        periods=[Period(k, len(v), minutes(v), run_km(v)) for k, v in by_label.items()],
        chapters=chapters,
        runs=sum(e.activity == "run" for e in entries),
        days_away=sum(since <= day <= end for day in away),
        new_places=sum(since <= day <= end for day in _first_visits(db, today).values()),
        waking_share=awake / waking if waking > 0 else 0,
        people=_people(entries, chapters, today, since, end),
    )


def _first_visits(db: Session, today: date) -> dict[str, date]:
    """The day each place was first reached, on an entry or a trip."""
    first = entry_crud.first_visits(db)
    for chapter in chapter_crud.everything(db):
        if chapter.place_id and travelled([chapter], today)[0]:
            first[chapter.place_id] = min(first.get(chapter.place_id, today), chapter.start_day)
    return first


def _people(
    entries: list[Entry], chapters: list[Chapter], today: date, since: date, end: date
) -> list[PersonTime]:
    """Most hours first. Days on trips are kept apart, because nobody logged their hours."""
    together: dict[str, tuple[list[Entry], list[Chapter]]] = {}
    for entry in entries:
        for person in entry.people:
            together.setdefault(person.name, ([], []))[0].append(entry)
    for chapter in travelled(chapters, today)[0]:
        for person in chapter.people:
            together.setdefault(person.name, ([], []))[1].append(chapter)
    result = [
        PersonTime(
            name,
            len(outermost(shared)),
            minutes(shared),
            sum(since <= day <= end for day in travelled(trips, today)[1]),
        )
        for name, (shared, trips) in together.items()
    ]
    return sorted(result, key=lambda p: (-p.minutes, -p.times, -p.trip_days, p.name))
