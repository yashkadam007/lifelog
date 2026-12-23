"""Everything in the log as one JSON or CSV file, readable without this app."""

import csv
import io
from typing import Any

from sqlalchemy.orm import Session

from lifelog.crud import categories as category_crud
from lifelog.crud import names as name_crud
from lifelog.crud import review
from lifelog.crud import tasks as task_crud
from lifelog.db.models import Entry
from lifelog.services import history, sync
from lifelog.services.membership import includes


def _clock(minutes: int | None) -> str:
    return "" if minutes is None else f"{minutes // 60 % 24:02}:{minutes % 60:02}"


def _row(entry: Entry, chapters: list[str], categories: dict[str, str]) -> dict[str, Any]:
    return {
        "id": entry.id,
        "day": entry.day.isoformat(),
        "start": _clock(entry.start_min),
        "end": _clock(entry.end_min),
        "minutes": entry.minutes,
        "part_of_day": entry.part_of_day,
        "timezone": entry.timezone,
        "title": entry.title,
        "category": categories.get(entry.category, entry.category),
        "activity": entry.activity,
        "status": entry.status,
        "distance_km": entry.distance_km,
        "place": ", ".join(entry.place.path) if entry.place else None,
        "people": [p.name for p in entry.people],
        "foods": entry.foods,
        "chapters": chapters,
        "during": entry.parent_id,
        "note": entry.note,
        "said": entry.said,
        "fields": entry.fields,
        "workout": entry.workout_fields,
        "source": entry.source,
        "source_id": entry.source_id,
        "starred": entry.starred,
        "reuse": entry.reuse,
    }


def as_json(db: Session) -> dict[str, Any]:
    timeline = history.read(db)
    chapters = timeline.chapters
    sync.measurements(timeline.entries)
    categories = {c.key: c.name for c in category_crud.everything(db)}
    titles = {c.id: c.title for c in chapters}
    return {
        "format": "lifelog/1",
        "day_notes":[{"day":j.day.isoformat(),"note":j.note} for j in review.notes(db) if j.note],
        "entries": [
            _row(e, [c.title for c in chapters if includes(c, e)], categories)
            for e in timeline.entries
        ],
        "chapters": [
            {
                "id": c.id, "title": c.title, "type": c.type, "start": c.start_day.isoformat(),
                "end": c.end_day.isoformat() if c.end_day else None, "inside": titles.get(c.parent_id or ""),
                "people": [p.name for p in c.people], "goal": c.goal, "note": c.note, "said": c.said, "place": ", ".join(c.place.path) if c.place else None,
                "rule": {"category": categories.get(c.rule_category or ""), "word": c.rule_word},
            }
            for c in chapters
        ],
        "to_do": [
            {"id":t.id,"category":t.category,"someday":t.someday,"subtasks":t.subtasks,"needs":t.needs,
             "estimate_min":t.estimate_min,"planned_min":t.planned_min,
             "title": t.title, "note": t.note, "day": t.day and t.day.isoformat(),
             "done": t.done_day and t.done_day.isoformat(),"deadline":t.deadline and t.deadline.isoformat(),
             "reminder_day":t.reminder_day and t.reminder_day.isoformat(),"reminder_min":t.reminder_min,"repeat":t.repeat,"entry_id":t.entry_id}
            for t in [*task_crud.open_tasks(db), *task_crud.done(db, limit=None)]
        ],
        "people": [{"name": p.name, "relation": p.relation, "note": p.note} for p in name_crud.everyone(db)],
        "categories": list(categories.values()),
    }  # fmt: skip


def as_csv(db: Session) -> str:
    rows = as_json(db)["entries"]
    out = io.StringIO()
    columns = [k for k in (rows[0] if rows else {"id": 0, "day": 0, "title": 0})]
    writer = csv.DictWriter(out, columns)
    writer.writeheader()
    for row in rows:
        cells = {**row, "fields": "; ".join(f"{k}: {v}" for k, v in (row["fields"] or {}).items())}
        for key, value in cells.items():
            if isinstance(value, list):
                cells[key] = "; ".join(value)
            # A spreadsheet would run a cell that starts like a formula.
            if isinstance(cells[key], str) and cells[key][:1] in ("=", "+", "-", "@"):
                cells[key] = "'" + cells[key]
        writer.writerow(cells)
    return out.getvalue()
