"""Everything in the log as one JSON or CSV file, readable without this app."""

import csv
import io
from typing import Any

from sqlalchemy.orm import Session

from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.db.models import Entry
from lifelog.services.membership import includes


def _clock(minutes: int | None) -> str:
    return "" if minutes is None else f"{minutes // 60 % 24:02}:{minutes % 60:02}"


def _row(entry: Entry, chapters: list[str]) -> dict[str, Any]:
    return {
        "id": entry.id,
        "day": entry.day.isoformat(),
        "start": _clock(entry.start_min),
        "end": _clock(entry.end_min),
        "minutes": entry.minutes,
        "part_of_day": entry.part_of_day,
        "timezone": entry.timezone,
        "title": entry.title,
        "category": entry.category,
        "activity": entry.activity,
        "status": entry.status,
        "distance_km": entry.distance_km,
        "place": ", ".join(entry.place.path) if entry.place else None,
        "people": [p.name for p in entry.people],
        "foods": entry.foods,
        "chapters": chapters,
        "note": entry.note,
        "said": entry.said,
        "fields": entry.fields,
        "source": entry.source,
        "source_id": entry.source_id,
    }


def as_json(db: Session) -> dict[str, Any]:
    chapters = chapter_crud.everything(db)
    titles = {c.id: c.title for c in chapters}
    return {
        "format": "lifelog/1",
        "entries": [
            _row(e, [c.title for c in chapters if includes(c, e)]) for e in entry_crud.between(db, None, None)
        ],
        "chapters": [
            {
                "id": c.id, "title": c.title, "type": c.type, "start": c.start_day.isoformat(),
                "end": c.end_day.isoformat() if c.end_day else None, "inside": titles.get(c.parent_id or ""),
                "people": [p.name for p in c.people], "goal": c.goal, "note": c.note,
                "rule": {"category": c.rule_category, "word": c.rule_word},
            }
            for c in chapters
        ],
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
