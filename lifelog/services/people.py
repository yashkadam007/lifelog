"""Time with people: who, how much, and when last. Trips together count in days, not hours."""

from collections import Counter
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import names as name_crud
from lifelog.db.models import Chapter, Entry, Person
from lifelog.errors import Invalid
from lifelog.services import history, sync
from lifelog.services.history import travelled
from lifelog.services.summaries import minutes, outermost


class PersonChange(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    relation: str | None = Field(default=None, max_length=60)
    note: str | None = Field(default=None, max_length=2000)


@dataclass
class PersonCard:
    person: Person
    times: int
    minutes: int
    last: Entry | None
    often: list[str]
    trips: int
    trip_days: int
    last_day: date | None  # of an entry or a trip, whichever is later
    chapters: list[Chapter]  # newest first, including those still to come


@dataclass
class PersonDetail(PersonCard):
    today: date
    first_day: date | None
    months: list[tuple[str, int]]  # the last twelve, oldest first
    together: list[tuple[str, int]]  # times per category
    also: list[tuple[str, int]]
    places: list[tuple[str, int]]
    entries: list[Entry]  # newest first


def everyone(db: Session) -> list[PersonCard]:
    """Everyone with an entry or a chapter in the log, most time first."""
    today = get_settings().now().date()
    timeline = history.read(db)
    grouped = history.group_people(timeline.done, timeline.chapters)
    cards = [_card(p, *grouped[p.name], today) for p in name_crud.everyone(db) if p.name in grouped]
    return sorted(cards, key=lambda c: (-c.minutes, -c.times, -c.trip_days, c.person.name))


def detail(db: Session, key: str) -> PersonDetail:
    person, today = name_crud.person(db, key), get_settings().now().date()
    timeline = history.read(db)
    entries, chapters = history.group_people(timeline.done, timeline.chapters).get(person.name, ([], []))
    sync.measurements(entries)
    trips, days = travelled(chapters, today)
    also = Counter(dict(history.History(entries, chapters, date.min, today).summary("split").people))
    outer = outermost(entries)
    labels = [
        f"{y}-{m + 1:02}"
        for y, m in (divmod(today.year * 12 + today.month - 1 - n, 12) for n in range(11, -1, -1))
    ]
    months = Counter(e.day.isoformat()[:7] for e in outer)
    return PersonDetail(
        **vars(_card(person, entries, chapters, today)),
        today=today,
        first_day=min([*days, *(e.day for e in entries[:1])], default=None),
        months=[(label, months[label]) for label in labels],
        together=Counter(e.category for e in outer).most_common(),
        also=[(name, n) for name, n in also.most_common() if name != person.name][:8],
        places=Counter(e.place.name for e in [*entries, *trips] if e.place).most_common(8),
        entries=entries[::-1],
    )


def change(db: Session, person_id: str, changes: PersonChange) -> Person:
    person = name_crud.person(db, person_id)
    if changes.name is not None:
        name = " ".join(changes.name.split())
        if not name or "," in name:
            raise Invalid("Use one name, without commas.")
        with db.no_autoflush:
            taken = next((p for p in name_crud.everyone(db) if p.name.lower() == name.lower()), None)
        if taken and taken.id != person.id:
            raise Invalid(f"{taken.name} is already in your log. Merge them instead.")
        person.name = name
    if changes.relation is not None:
        person.relation = changes.relation.strip()
    if changes.note is not None:
        person.note = changes.note.strip()
    db.flush()
    return person


def merge(db: Session, person_id: str, into: str) -> Person:
    """Two names, one person. Everything moves to `into`, along with a relation or note it lacks."""
    gone, kept = name_crud.person(db, person_id), name_crud.person(db, into)
    if gone.id == kept.id:
        raise Invalid("Choose someone else to merge with.")
    kept.relation = kept.relation or gone.relation
    kept.note = "\n".join(n for n in (kept.note, gone.note) if n)
    db.flush()
    name_crud.merge_people(db, gone=gone, kept=kept)
    return name_crud.person(db, kept.id)


def _card(person: Person, entries: list[Entry], chapters: list[Chapter], today: date) -> PersonCard:
    trips, days = travelled(chapters, today)
    outer = outermost(entries)
    titles = Counter(e.title.lower() for e in entries)
    return PersonCard(
        person=person,
        times=len({e.parent_id or e.id for e in outer}),
        minutes=minutes(entries),
        last=entries[-1] if entries else None,
        often=[title for title, _ in titles.most_common(3)],
        trips=len(trips),
        trip_days=len(days),
        last_day=max([*days, *(e.day for e in entries[-1:])], default=None),
        chapters=chapters,
    )
