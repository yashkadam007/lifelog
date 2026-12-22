"""The atlas: where you've been and what you ate. A place counts towards every place around it."""

from collections import Counter
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.db.models import Entry, Place
from lifelog.errors import Invalid
from lifelog.services.summaries import happened, minutes, outermost, people_counts, run_km


class PlaceChange(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    inside: str = Field(default="", max_length=160)  # "Riverton, Upland", or nothing


@dataclass
class PlaceCard:
    place: Place
    visits: int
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


def atlas(db: Session) -> Atlas:
    entries = happened(entry_crud.between(db, None, None))
    foods: dict[str, list[Entry]] = {}
    for entry in entries:
        for food in entry.foods:
            foods.setdefault(food, []).append(entry)
    cards = [_card(p, found) for p, found in _by_place(db, entries).values() if found]
    return Atlas(
        today=get_settings().now().date(),
        places=sorted(cards, key=lambda c: (-c.visits, c.place.name)),
        foods=sorted((Food(n, len(v), v[-1]) for n, v in foods.items()), key=lambda f: (-f.times, f.name)),
    )


def detail(db: Session, place_id: str) -> PlaceDetail:
    place = name_crud.get_place(db, place_id)
    grouped = _by_place(db, happened(entry_crud.between(db, None, None)))
    entries = grouped[place.id][1]
    children = [_card(p, found) for p, found in grouped.values() if p.parent_id == place.id]
    return PlaceDetail(
        **vars(_card(place, entries)),
        today=get_settings().now().date(),
        around=_around(place)[::-1],
        children=sorted(children, key=lambda c: (-c.visits, c.place.name)),
        entries=entries[::-1],
        foods=Counter(f for e in entries for f in e.foods).most_common(12),
        people=people_counts(entries),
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


def _by_place(db: Session, entries: list[Entry]) -> dict[str, tuple[Place, list[Entry]]]:
    grouped: dict[str, tuple[Place, list[Entry]]] = {p.id: (p, []) for p in name_crud.every_place(db)}
    for entry in entries:
        if entry.place:
            for place in (entry.place, *_around(entry.place)):
                grouped[place.id][1].append(entry)
    return grouped


def _card(place: Place, entries: list[Entry]) -> PlaceCard:
    return PlaceCard(
        place=place,
        visits=len(outermost(entries)),
        days=len({e.day for e in entries}),
        minutes=minutes(entries),
        run_km=run_km(entries),
        first_day=entries[0].day if entries else None,
        last_day=entries[-1].day if entries else None,
    )
