"""Day notes and explicit decisions about manual and synced workouts."""

from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.crud import entries as records
from lifelog.crud import review as stored
from lifelog.crud import tasks
from lifelog.db.models import ChapterChoice, Entry, Journal, Separate
from lifelog.errors import Invalid
from lifelog.services import entries, history, sync


class JournalChange(BaseModel):
    note: str | None = Field(default=None, max_length=5000)
    skipped: list[tuple[int, int]] | None = Field(default=None, max_length=64)


def update(db: Session, day: date, changes: JournalChange) -> Journal:
    item = stored.journal(db, day) or Journal(day=day)
    if changes.note is not None:
        item.note = changes.note.strip()
    if changes.skipped is not None:
        if any(not (0 <= start < end <= 1440) for start, end in changes.skipped):
            raise Invalid("Invalid gap.")
        item.skipped = changes.skipped
    db.add(item)
    db.flush()
    return item


@dataclass
class Pair:
    manual: Entry
    synced: Entry


def _possible(a: Entry, b: Entry) -> bool:
    if (a.source, b.source) != ("manual", "fitlog") or a.day != b.day:
        return False
    if (
        a.status != "happened"
        or b.status != "happened"
        or a.activity != b.activity
        or a.activity not in ("gym", "run")
    ):
        return False
    if (
        a.distance_km
        and b.distance_km
        and abs(a.distance_km - b.distance_km) > max(0.5, 0.15 * b.distance_km)
    ):
        return False
    return True


def pairs(db: Session) -> list[Pair]:
    ignored = stored.separate(db)
    workouts = history.read(db).done
    manual_days = {e.day for e in workouts if e.source == "manual" and e.activity in ("gym", "run")}
    sync.measurements([e for e in workouts if e.day in manual_days])
    by_day = {}
    for e in workouts:
        if e.source == "fitlog":
            by_day.setdefault(e.day, []).append(e)
    return [
        Pair(a, b)
        for a in reversed(workouts)
        if a.source == "manual"
        for b in by_day.get(a.day, [])
        if (a.id, b.id) not in ignored and _possible(a, b)
    ]


class Decision(BaseModel):
    manual: str
    synced: str
    merge: bool


def resolve(db: Session, decision: Decision) -> None:
    a, b = records.get(db, decision.manual), records.get(db, decision.synced)
    sync.measurements([b])
    if decision.merge and b.source == "fitlog" and b.workout_fields is None:
        raise Invalid("Wait for Fitlog before merging workouts.")
    if not _possible(a, b) or (a.id, b.id) in stored.separate(db):
        raise Invalid("Review the current workouts first.")
    if not decision.merge:
        db.add(Separate(manual=a.id, synced=b.id))
        return
    if a.place and b.place and a.place != b.place:
        raise Invalid("Choose the same place on both entries before merging.")
    if a.parent_id and b.parent_id and a.parent_id != b.parent_id:
        raise Invalid("These workouts belong to different outings.")
    if b.parent_id == a.id or a.parent_id == b.id:
        raise Invalid("These entries are nested.")
    if any(k in b.fields and b.fields[k] != v for k, v in a.fields.items()):
        raise Invalid("Resolve conflicting extra fields before merging.")
    prior = stored.choices(db, b.id)
    added = {}
    for key, row in stored.choices(db, a.id).items():
        if key in prior:
            if prior[key].included != row.included:
                raise Invalid("These workouts have conflicting chapter choices.")
        else:
            added[key] = row.included
            db.add(ChapterChoice(chapter_id=key, entry_id=b.id, included=row.included))
    undo = dict(
        note=b.note,
        place_id=b.place_id,
        parent_id=b.parent_id,
        starred=b.starred,
        people=[p.id for p in b.people],
        labels=[p.id for p in b.labels],
        fields=b.fields,
        children=[],
        choices=added,
    )
    b.note = "\n".join(dict.fromkeys(n for n in [b.note, a.note] if n))
    b.place = b.place or a.place
    b.parent_id = b.parent_id or a.parent_id
    b.starred = b.starred or a.starred
    b.people = list(dict.fromkeys(b.people + a.people))
    b.labels = list(dict.fromkeys(b.labels + a.labels))
    b.fields = {**a.fields, **b.fields}
    for child in records.inside(db, a.id):
        undo["children"].append(child.id)
        child.parent_id = b.id
    if task := tasks.for_entry(db, a.id):
        if tasks.for_entry(db, b.id):
            raise Invalid("Both workouts already have a linked task.")
        undo.update(task=task.id, owns=task.owns_entry)
        task.entry_id, task.owns_entry = b.id, False
    entries.remove(db, a.id)
    db.flush()
    undo["version"] = b.updated_at.isoformat()
    db.add(Separate(manual=a.id, synced=b.id, undo=undo))


def undo_decision(db: Session, decision: Decision) -> None:
    row = db.get(Separate, (decision.manual, decision.synced))
    if not row:
        return
    data = row.undo
    if bool(data) != decision.merge:
        raise Invalid("That decision changed.")
    if data:
        a = records.get(db, row.manual, deleted=True)
        b = records.get(db, row.synced)
        if not a.deleted_at or b.updated_at.isoformat() != data["version"]:
            raise Invalid("These workouts changed after the merge.")
        for key in ("note", "place_id", "parent_id", "starred", "fields"):
            setattr(b, key, data[key])
        b.people = [p for p in b.people if p.id in data["people"]]
        b.labels = [p for p in b.labels if p.id in data["labels"]]
        if data.get("task"):
            task = tasks.get(db, data["task"])
            if task.entry_id != b.id:
                raise Invalid("The linked task changed.")
            task.entry_id, task.owns_entry = a.id, data["owns"]
        for child_id in data["children"]:
            child = records.get(db, child_id)
            if child.parent_id != b.id:
                raise Invalid("An activity moved after the merge.")
            child.parent_id = a.id
        current = stored.choices(db, b.id)
        for key, value in data["choices"].items():
            if key not in current or current[key].included != value:
                raise Invalid("Chapter choices changed.")
            db.delete(current[key])
        entries.restore(db, a.id)
    db.delete(row)
