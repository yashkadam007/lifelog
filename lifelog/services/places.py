"""The atlas: where you've been and what you ate. A place counts towards every place around it."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import names as name_crud
from lifelog.db.models import Chapter, Entry, Place
from lifelog.errors import Invalid
from lifelog.services import history, sync
from lifelog.services.history import around
from lifelog.services.summaries import minutes, outermost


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
    first_day: date | None
    last_day: date | None
    category: str | None  # of most visits
    months: list[tuple[str, int]]  # days there in each of the last twelve, oldest first


@dataclass
class Food:
    name: str
    times: int
    last: Entry
    usual: str | None  # the place it is had most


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
    timeline = history.read(db)
    entries = timeline.done
    foods: dict[str, list[Entry]] = {}
    for entry in entries:
        for food in entry.foods:
            foods.setdefault(food, []).append(entry)
    grouped = timeline.by_place()
    cards = [_card(p, grouped[p.id]) for p in name_crud.every_place(db)]
    return Atlas(
        today=today,
        places=sorted((c for c in cards if c.days), key=_most_first),
        foods=sorted(
            (Food(n, len(v), v[-1], _most(e.place.name for e in v if e.place)) for n, v in foods.items()),
            key=lambda f: (-f.times, f.name),
        ),
    )


def detail(db: Session, place_id: str) -> PlaceDetail:
    place = name_crud.get_place(db, place_id)
    current = history.read(db).by_place()
    group = current[place.id]
    entries, chapters, today = group.entries, group.chapters, group.through
    sync.measurements(entries)
    children = [_card(p, current[p.id]) for p in name_crud.every_place(db) if p.parent_id == place.id]
    return PlaceDetail(
        **vars(_card(place, group)),
        today=today,
        around=around(place)[::-1],
        children=sorted((c for c in children if c.days), key=_most_first),
        entries=entries[::-1],
        foods=Counter(f for e in entries for f in e.foods).most_common(12),
        people=group.summary("split").people,
        chapters=chapters,
    )


def change(db: Session, place_id: str, item: PlaceChange) -> Place:
    """Rename a place or move it inside another. A name that is taken there means merge."""
    place = name_crud.get_place(db, place_id)
    name = " ".join(item.name.split())
    if not name or "," in name:
        raise Invalid("Use one name, without commas. Put the city or country in the other box.")
    parent = name_crud.place(db, item.inside)
    if parent and place.id in {parent.id, *(p.id for p in around(parent))}:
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
    if gone.id == kept.id or gone.id in {p.id for p in around(kept)}:
        raise Invalid("Choose a different place, one that isn't inside this one.")
    name_crud.merge_places(db, gone=gone, kept=kept)
    return name_crud.get_place(db, kept.id)


def _most_first(card: PlaceCard) -> tuple[int, int, str]:
    return -(card.visits + card.trips), -card.days, card.place.name


def _most(values: Iterable[str]) -> str | None:
    return next((value for value, _ in Counter(values).most_common(1)), None)


def _card(place: Place, group: history.History) -> PlaceCard:
    entries = group.entries
    trips, days = group.travel
    days |= {e.day for e in entries}
    return PlaceCard(
        place=place,
        visits=len(outermost(entries)),
        trips=len(trips),
        days=len(days),
        minutes=minutes(entries),
        first_day=min(days, default=None),
        last_day=max(days, default=None),
        category=_most(e.category for e in entries),
        months=history.by_month(days, group.through),
    )
