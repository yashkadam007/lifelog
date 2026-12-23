"""The atlas: where you've been and what you ate. A place counts towards every place around it."""

from collections import Counter
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.db.models import Chapter, Entry, Place
from lifelog.errors import Invalid
from lifelog.services.summaries import happened, minutes, outermost, people_counts, run_km
from lifelog.services.trips import travelled


class PlaceChange(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    inside: str = Field(default="", max_length=160)  # "Riverton, Upland", or nothing


@dataclass
class PlaceCard:
    place: Place
    visits: int
    trips: int
    days: int
    minutes: int
    run_km: float
    first_day: date | None
    last_day: date | None


@dataclass
class Food:
    name: str
    times: int
    last: Entry


@dataclass
class Atlas:
    today: date
    places: list[PlaceCard]
    foods: list[Food]


@dataclass
class PlaceDetail(PlaceCard):
    today: date
    around: list[Place]  # from the widest place in to the one just around this
    children: list[PlaceCard]
    entries: list[Entry]  # newest first
    foods: list[tuple[str, int]]
    people: list[tuple[str, int]]
    chapters: list[Chapter]  # newest first, including those still to come


def atlas(db: Session) -> Atlas:
    today = get_settings().now().date()
    entries = happened(entry_crud.between(db, None, None))
    foods: dict[str, list[Entry]] = {}
    for entry in entries:
        for food in entry.foods:
            foods.setdefault(food, []).append(entry)
    trips = _by_place(db, chapter_crud.everything(db))
    cards = [_card(p, found, trips[p.id][1], today) for p, found in _by_place(db, entries).values()]
    return Atlas(
        today=today,
        places=sorted((c for c in cards if c.days), key=_most_first),
        foods=sorted((Food(n, len(v), v[-1]) for n, v in foods.items()), key=lambda f: (-f.times, f.name)),
    )


def detail(db: Session, place_id: str) -> PlaceDetail:
    place = name_crud.get_place(db, place_id)
    grouped = _by_place(db, happened(entry_crud.between(db, None, None)))
    shared = _by_place(db, chapter_crud.everything(db))
    entries, chapters, today = grouped[place.id][1], shared[place.id][1], get_settings().now().date()
    children = [
        _card(p, found, shared[p.id][1], today) for p, found in grouped.values() if p.parent_id == place.id
    ]
    trips, _ = travelled(chapters, today)
    people = Counter(dict(people_counts(entries))) + Counter(p.name for c in trips for p in c.people)
    return PlaceDetail(
        **vars(_card(place, entries, chapters, today)),
        today=today,
        around=_around(place)[::-1],
        children=sorted((c for c in children if c.days), key=_most_first),
        entries=entries[::-1],
        foods=Counter(f for e in entries for f in e.foods).most_common(12),
        people=people.most_common(),
        chapters=chapters,
    )


def change(db: Session, place_id: str, item: PlaceChange) -> Place:
    """Rename a place or move it inside another. A name that is taken there means merge."""
    place = name_crud.get_place(db, place_id)
    name = " ".join(item.name.split())
    if not name or "," in name:
        raise Invalid("Use one name, without commas. Put the city or country in the other box.")
    parent = name_crud.place(db, item.inside)
    if parent and place.id in {parent.id, *(p.id for p in _around(parent))}:
        raise Invalid("A place can't be inside itself.")
    for other in name_crud.every_place(db):
        same = other.name.lower() == name.lower() and other.parent_id == (parent.id if parent else None)
        if same and other.id != place.id:
            raise Invalid(f"{', '.join(other.path)} is already in your log. Merge them instead.")
    place.name, place.parent = name, parent
    db.flush()
    return place


def merge(db: Session, place_id: str, into: str) -> Place:
    gone, kept = name_crud.get_place(db, place_id), name_crud.get_place(db, into)
    if gone.id == kept.id or gone.id in {p.id for p in _around(kept)}:
        raise Invalid("Choose a different place, one that isn't inside this one.")
    name_crud.merge_places(db, gone=gone, kept=kept)
    return name_crud.get_place(db, kept.id)


def _around(place: Place) -> list[Place]:
    return [place.parent, *_around(place.parent)] if place.parent else []


def _most_first(card: PlaceCard) -> tuple[int, int, str]:
    return -(card.visits + card.trips), -card.days, card.place.name


def _by_place[T: (Entry, Chapter)](db: Session, items: list[T]) -> dict[str, tuple[Place, list[T]]]:
    grouped: dict[str, tuple[Place, list[T]]] = {p.id: (p, []) for p in name_crud.every_place(db)}
    for item in items:
        if item.place:
            for place in (item.place, *_around(item.place)):
                grouped[place.id][1].append(item)
    return grouped


def _card(place: Place, entries: list[Entry], chapters: list[Chapter], today: date) -> PlaceCard:
    trips, days = travelled(chapters, today)
    days |= {e.day for e in entries}
    return PlaceCard(
        place=place,
        visits=len(outermost(entries)),
        trips=len(trips),
        days=len(days),
        minutes=minutes(entries),
        run_km=run_km(entries),
        first_day=min(days, default=None),
        last_day=max(days, default=None),
    )
