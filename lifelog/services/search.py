"""Search over the whole log: read the question, show how it was understood, and list what matches."""

import re
from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.crud import preferences as preference_crud
from lifelog.db.models import Chapter, Entry
from lifelog.parsing.query import Query, read_query
from lifelog.services.summaries import Summary, happened, summarise
from lifelog.vocabulary import Status

# Each chip a person can take off, and the filters it stands for.
PARTS = {
    "what": ("words", "category", "activity"),
    "with": ("people",),
    "where": ("place",),
    "when": ("start", "end"),
    "distance": ("least_km", "most_km"),
    "length": ("least_minutes", "most_minutes"),
}


@dataclass
class Results:
    query: Query
    entries: list[Entry]  # newest first
    summary: Summary
    chapters: list[Chapter]
    first_day: date | None
    last_day: date | None


def search(db: Session, text: str, without: set[str]) -> Results:
    places = name_crud.every_place(db)
    query = read_query(
        text,
        today=get_settings().now().date(),
        people=name_crud.all_people(db),
        places=[p.name for p in places],
        categories=category_crud.words(db),
    )
    empty = Query()
    for part in without & PARTS.keys():
        for name in PARTS[part]:
            setattr(query, name, getattr(empty, name))
            if name in query.strict:
                query.strict.remove(name)
    asked = any(getattr(query, n) != getattr(empty, n) for names in PARTS.values() for n in names)
    found = [e for e in entry_crud.between(db, query.start, query.end) if matches(e, query)] if asked else []
    days = [e.day for e in happened(found)]
    names = [*query.words, *([query.place.lower()] if query.place else [])]
    return Results(
        query=query,
        entries=found[::-1],
        summary=summarise(found, preference_crud.get(db).overlap),
        chapters=[
            c
            for c in chapter_crud.everything(db)
            if names and all(_mentions(n, c.title.lower()) for n in names)
        ],
        first_day=min(days, default=None),
        last_day=max(days, default=None),
    )


def matches(entry: Entry, query: Query) -> bool:
    if entry.status == Status.SKIPPED:
        return False
    if query.category and entry.category != query.category:
        return False
    if (
        query.activity
        and entry.activity != query.activity
        and not _mentions(query.activity, entry.title.lower())
    ):
        return False
    if not {p.lower() for p in query.people} <= {p.name.lower() for p in entry.people}:
        return False
    path = [p.lower() for p in entry.place.path] if entry.place else []
    if query.place and query.place.lower() not in path:
        return False
    for value, least, most, unit in (
        (entry.distance_km, query.least_km, query.most_km, "km"),
        (entry.minutes, query.least_minutes, query.most_minutes, "minutes"),
    ):
        if value is not None and (
            (value == least and f"least_{unit}" in query.strict)
            or (value == most and f"most_{unit}" in query.strict)
        ):
            return False
        if least is not None and (value is None or value < least):
            return False
        if most is not None and (value is None or value > most):
            return False
    if not query.words:
        return True
    text = " ".join(
        [
            entry.title,
            entry.note,
            *entry.foods,
            *path,
            *(p.name for p in entry.people),
            *map(str, entry.fields.values()),
        ]
    ).lower()
    return all(_mentions(word, text) for word in query.words)


def _mentions(word: str, text: str) -> bool:
    """Match from the start of a word, so "dinners" finds "dinner" and "dosa" finds "dosas"."""
    stem = word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word
    return bool(re.search(rf"(?<!\w){re.escape(stem)}", text))
