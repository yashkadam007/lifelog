"""Rules for one entry: how its time is stored, what a synced entry allows, and what surrounds it."""

from dataclasses import dataclass, field
from datetime import date, timedelta

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.db.models import Chapter, Entry, utcnow
from lifelog.errors import Invalid
from lifelog.services import membership
from lifelog.vocabulary import Category, PartOfDay, Status

EARLIEST = date(1900, 1, 1)
# Facts a synced entry takes from its source. People, place, food, notes and extra fields stay yours.
SOURCE_OWNED = {
    "title", "category", "activity", "status", "day", "start_min", "end_min", "duration_min", "part_of_day", "distance_km",
}  # fmt: skip


class NewEntry(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: Category = Category.OTHER
    activity: str | None = Field(default=None, max_length=40)
    status: Status = Status.HAPPENED
    day: date
    start_min: int | None = Field(default=None, ge=0, lt=1440)
    end_min: int | None = Field(default=None, gt=0, le=2880)
    duration_min: int | None = Field(default=None, gt=0, le=1440)
    part_of_day: PartOfDay | None = None
    distance_km: float | None = Field(default=None, gt=0, le=2000)
    place: str | None = Field(default=None, max_length=160)
    people: list[str] = Field(default_factory=list, max_length=30)
    foods: list[str] = Field(default_factory=list, max_length=30)
    note: str = Field(default="", max_length=5000)
    said: str | None = Field(default=None, max_length=1000)
    fields: dict[str, str] = Field(default_factory=dict, max_length=30)

    @model_validator(mode="after")
    def _has_a_name(self):
        self.title = self.title.strip()
        if not self.title:
            raise ValueError("Give it a name")
        return self


class EntryChange(BaseModel):
    """Only the fields that were sent are changed."""

    title: str | None = Field(default=None, min_length=1, max_length=160)
    category: Category | None = None
    activity: str | None = Field(default=None, max_length=40)
    status: Status | None = None
    day: date | None = None
    start_min: int | None = Field(default=None, ge=0, lt=1440)
    end_min: int | None = Field(default=None, gt=0, le=2880)
    duration_min: int | None = Field(default=None, gt=0, le=1440)
    part_of_day: PartOfDay | None = None
    distance_km: float | None = Field(default=None, gt=0, le=2000)
    place: str | None = Field(default=None, max_length=160)
    people: list[str] | None = Field(default=None, max_length=30)
    foods: list[str] | None = Field(default=None, max_length=30)
    note: str | None = Field(default=None, max_length=5000)
    fields: dict[str, str] | None = Field(default=None, max_length=30)


@dataclass
class EntryDetail:
    entry: Entry
    chapters: list[Chapter]
    before: Entry | None = None
    after: Entry | None = None
    overlaps: list[Entry] = field(default_factory=list)
    visit_count: int = 0
    first_visit: date | None = None


def set_time(
    entry: Entry, *, start: int | None, end: int | None, duration: int | None, part: str | None
) -> None:
    """Store time one way only: start and end, or a start alone, or a duration with no made-up hour."""
    if end is not None and start is None:
        raise Invalid("An end time needs a start time.")
    if start is not None and end is None and duration:
        end = start + duration
    if start is not None and end is not None:
        if end <= start:
            end += 1440
        if end - start > 1440:
            raise Invalid("One entry can't be longer than a day. Use a chapter for that.")
        duration = None
    entry.start_min, entry.end_min, entry.duration_min = start, end, duration
    entry.part_of_day = part if start is None else None


def create(db: Session, items: list[NewEntry]) -> list[Entry]:
    created = []
    for item in items:
        _check_day(item.day, item.status)
        entry = Entry(
            title=item.title, category=item.category, activity=item.activity, status=item.status, day=item.day,
            timezone=get_settings().timezone, distance_km=item.distance_km, note=item.note.strip(), said=item.said,
            fields=item.fields,
        )  # fmt: skip
        set_time(
            entry, start=item.start_min, end=item.end_min, duration=item.duration_min, part=item.part_of_day
        )
        _attach(db, entry, place=item.place, people=item.people, foods=item.foods)
        db.add(entry)
        created.append(entry)
    db.flush()
    return created


def change(db: Session, entry_id: str, changes: EntryChange) -> Entry:
    entry = entry_crud.get(db, entry_id)
    sent = {name: getattr(changes, name) for name in changes.model_fields_set}
    if entry.source != "manual" and (locked := SOURCE_OWNED & sent.keys()):
        raise Invalid(f"{', '.join(sorted(locked))} comes from {entry.source.title()}. Change it there.")
    for name in ("title", "category", "status", "day"):
        if name in sent and sent[name] is None:
            raise Invalid(f"{name} can't be empty.")
    _check_day(sent.get("day", entry.day), sent.get("status", entry.status))
    for name in ("title", "category", "activity", "status", "day", "distance_km"):
        if name in sent:
            setattr(entry, name, sent[name])
    if sent.keys() & {"start_min", "end_min", "duration_min", "part_of_day"}:
        set_time(
            entry,
            start=sent.get("start_min", entry.start_min),
            end=sent.get("end_min", entry.end_min),
            duration=sent.get("duration_min", entry.duration_min),
            part=sent.get("part_of_day", entry.part_of_day),
        )
    if "note" in sent:
        entry.note = (sent["note"] or "").strip()
    if "fields" in sent:
        entry.fields = sent["fields"] or {}
    _attach(db, entry, **{k: sent[k] for k in ("place", "people", "foods") if k in sent})
    db.flush()
    return entry


def remove(db: Session, entry_id: str) -> None:
    entry = entry_crud.get(db, entry_id)
    entry.deleted_at, entry.deleted_by = utcnow(), "me"


def restore(db: Session, entry_id: str) -> Entry:
    entry = entry_crud.get(db, entry_id, deleted=True)
    entry.deleted_at = entry.deleted_by = None
    return entry


def purge(db: Session, *, days: int = 30) -> int:
    return entry_crud.purge_deleted(db, before=utcnow() - timedelta(days=days))


def detail(db: Session, entry_id: str) -> EntryDetail:
    entry = entry_crud.get(db, entry_id)
    running = chapter_crud.touching(db, entry.day, entry.day)
    result = EntryDetail(entry=entry, chapters=[c for c in running if membership.includes(c, entry)])
    if entry.place_id:
        visits = entry_crud.visits(db, entry.place_id)
        result.visit_count, result.first_visit = len(visits), visits[0] if visits else None
    if entry.start_min is None:
        return result
    end = entry.end_min or entry.start_min
    for other in entry_crud.between(db, entry.day, entry.day):
        if other.id == entry.id or other.start_min is None or other.status == Status.SKIPPED:
            continue
        other_end = other.end_min or other.start_min
        if other.start_min < end and other_end > entry.start_min:
            result.overlaps.append(other)
        elif other_end <= entry.start_min:
            result.before = other
        elif result.after is None:
            result.after = other
    return result


def _check_day(day: date, status: str) -> None:
    if day < EARLIEST:
        raise Invalid("That day is too far back.")
    if status == Status.HAPPENED and day > get_settings().now().date():
        raise Invalid("That day hasn't happened yet. Save it as planned.")


def _attach(db: Session, entry: Entry, **sent) -> None:
    with db.no_autoflush:
        if "place" in sent:
            entry.place = name_crud.place(db, sent["place"] or "")
        if "people" in sent:
            entry.people = name_crud.people(db, sent["people"] or [])
        if "foods" in sent:
            kept = [label for label in entry.labels if label.kind != "food"]
            entry.labels = kept + name_crud.labels(db, "food", sent["foods"] or [])
