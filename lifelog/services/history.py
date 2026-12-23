"""One read of the timeline. Calendar can show plans; reports use completed events and elapsed trip days."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import logs
from lifelog.db.models import Chapter, Entry, Log, Place
from lifelog.services.membership import includes
from lifelog.services.summaries import Summary, happened, outermost, summarise
from lifelog.vocabulary import COLLECTS_EVERYTHING


def around(place: Place) -> list[Place]:
    return [place.parent, *around(place.parent)] if place.parent else []


def travelled(
    chapters: list[Chapter], today: date, start: date = date.min
) -> tuple[list[Chapter], set[date]]:
    """Count an outer trip once. Include only days in the window, even for overlapping home visits."""
    begun = [
        c
        for c in chapters
        if c.type in COLLECTS_EVERYTHING and c.day <= today and (c.end_day or today) >= start
    ]
    present = {c.id for c in begun}
    days = set()
    for c in begun:
        first, last = max(start, c.day), min(c.end_day or today, today)
        days.update(first + timedelta(days=n) for n in range((last - first).days + 1))
    return [c for c in begun if c.parent_id not in present], days


@dataclass
class History:
    entries: list[Entry]
    chapters: list[Chapter]
    start: date
    through: date

    @property
    def done(self) -> list[Entry]:
        return [e for e in happened(self.entries) if e.day <= self.through]

    @property
    def travel(self) -> tuple[list[Chapter], set[date]]:
        return travelled(self.chapters, self.through, self.start)

    def summary(self, overlap: str) -> Summary:
        trips, days = self.travel
        result = summarise(self.done, overlap)
        result.logged_days = len(days | {e.day for e in self.done})
        result.trips = len(trips)
        result.trip_days = len(days)
        counts = dict(result.people)
        for name, (_, shared) in group_people([], self.chapters).items():
            if n := len(travelled(shared, self.through, self.start)[0]):
                counts[name] = counts.get(name, 0) + n
        result.people = sorted(counts.items(), key=lambda pair: (-pair[1], pair[0]))
        return result

    def by_place(self) -> dict[str, "History"]:
        grouped = defaultdict(lambda: History([], [], self.start, self.through))
        for record in [*self.done, *self.chapters]:
            if record.place:
                for place in (record.place, *around(record.place)):
                    group = grouped[place.id]
                    if isinstance(record, Entry):
                        group.entries.append(record)
                    else:
                        group.chapters.append(record)
        return grouped

    def visits(self) -> list[date]:
        trips, _ = self.travel
        return sorted(e.day for e in [*outermost(self.done), *trips])

    def chapter(self, chapter: Chapter) -> "History":
        # Membership choices can pull entries in from outside the chapter dates.
        return History([e for e in self.entries if includes(chapter, e)], [chapter], self.start, self.through)


def by_month(days: set[date], today: date) -> list[tuple[str, int]]:
    """Days in each of the last twelve months, oldest first."""
    counts = Counter(day.isoformat()[:7] for day in days)
    last = today.year * 12 + today.month - 1
    labels = [f"{n // 12}-{n % 12 + 1:02}" for n in range(last - 11, last + 1)]
    return [(label, counts[label]) for label in labels]


def group_people(
    entries: list[Entry], chapters: list[Chapter]
) -> dict[str, tuple[list[Entry], list[Chapter]]]:
    grouped = defaultdict(lambda: ([], []))
    for entry in entries:
        for person in entry.people:
            grouped[person.name][0].append(entry)
    for chapter in chapters:
        for person in chapter.people:
            grouped[person.name][1].append(chapter)
    return grouped


def _chapter_order(c: Chapter):
    return (c.day, -(c.end_day or date.max).toordinal(), bool(c.parent_id), c.title)


def read(db: Session, start: date | None = None, end: date | None = None) -> History:
    today = get_settings().now().date()
    records: list[Log] = logs.window(db, start, end)
    chapters = [c for c in records if isinstance(c, Chapter)]
    if start or end:
        chapters.sort(key=_chapter_order)
    else:
        chapters.sort(key=lambda c: (-c.day.toordinal(), c.title))
    return History(
        [e for e in records if isinstance(e, Entry)], chapters, start or date.min, min(today, end or today)
    )


def visits(db: Session, place_id: str) -> list[date]:
    return read(db).by_place()[place_id].visits()
