"""People, places and labels: found by name, created on first mention."""

from sqlalchemy import delete, insert, select, update
from sqlalchemy.orm import Session

from lifelog.db.models import Chapter, Entry, Label, Person, Place, chapter_people, entry_people
from lifelog.errors import NotFound


def _unique(names: list[str]) -> list[str]:
    cleaned = (" ".join(n.split()) for n in names)
    return list({n.lower(): n for n in cleaned if n}.values())


def people(db: Session, names: list[str]) -> list[Person]:
    result = []
    for name in _unique(names):
        person = db.scalar(select(Person).where(Person.name == name))
        if person is None:
            person = Person(name=name)
            db.add(person)
        result.append(person)
    db.flush()
    return result


def labels(db: Session, kind: str, names: list[str]) -> list[Label]:
    result = []
    for name in _unique(names):
        label = db.scalar(select(Label).where(Label.kind == kind, Label.name == name))
        if label is None:
            label = Label(kind=kind, name=name)
            db.add(label)
        result.append(label)
    db.flush()
    return result


def _path(text: str) -> list[str]:
    return [part for part in (" ".join(p.split()) for p in text.split(",")) if part]


def find_place(db: Session, text: str) -> Place | None:
    """Match "Old Mill" or "Old Mill, Riverton". A bare name that fits several places matches none."""
    path = [p.lower() for p in _path(text)]
    if not path:
        return None
    matches = [
        place
        for place in db.scalars(select(Place).where(Place.name == path[0]))
        if [p.lower() for p in place.path[: len(path)]] == path
    ]
    return matches[0] if len(matches) == 1 else None


def place(db: Session, text: str) -> Place | None:
    """Find the place, or create it and any missing outer places from "restaurant, city, state"."""
    path = _path(text)
    if not path:
        return None
    if found := find_place(db, text):
        return found
    parent = place(db, ", ".join(path[1:])) if len(path) > 1 else None
    created = Place(name=path[0], parent=parent)
    db.add(created)
    db.flush()
    return created


def all_people(db: Session) -> list[str]:
    return list(db.scalars(select(Person.name).order_by(Person.name)))


def all_places(db: Session) -> list[str]:
    return sorted({", ".join(p.path[:2]) for p in db.scalars(select(Place))})


def person(db: Session, key: str) -> Person:
    """Find someone by ID or by name, so an entry can link to the names it shows."""
    found = db.get(Person, key) or db.scalar(select(Person).where(Person.name == key))
    if found is None:
        raise NotFound("Nobody by that name is in your log.")
    return found


def everyone(db: Session) -> list[Person]:
    return list(db.scalars(select(Person).order_by(Person.name)))


def merge_people(db: Session, *, gone: Person, kept: Person) -> None:
    """Move every link to `kept`, skipping entries that already have both."""
    for table, column in (
        (entry_people, entry_people.c.entry_id),
        (chapter_people, chapter_people.c.chapter_id),
    ):
        already = select(column).where(table.c.person_id == kept.id)
        rows = db.scalars(select(column).where(table.c.person_id == gone.id, column.not_in(already))).all()
        if rows:
            db.execute(insert(table), [{column.name: row, "person_id": kept.id} for row in rows])
    db.execute(delete(Person).where(Person.id == gone.id))
    db.expire_all()


def get_place(db: Session, place_id: str) -> Place:
    found = db.get(Place, place_id)
    if found is None:
        raise NotFound("That place isn't in your log.")
    return found


def every_place(db: Session) -> list[Place]:
    return list(db.scalars(select(Place).order_by(Place.name)))


def merge_places(db: Session, *, gone: Place, kept: Place) -> None:
    db.execute(update(Entry).where(Entry.place_id == gone.id).values(place_id=kept.id))
    db.execute(update(Chapter).where(Chapter.place_id == gone.id).values(place_id=kept.id))
    db.execute(update(Place).where(Place.parent_id == gone.id).values(parent_id=kept.id))
    db.execute(delete(Place).where(Place.id == gone.id))
    db.expire_all()
