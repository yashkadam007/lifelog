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
from lifelog.crud import tasks as task_crud
from lifelog.db.models import Chapter, Entry
from lifelog.parsing.query import Query, follow_up, question, read_query, subject
from lifelog.services.summaries import Summary, happened, summarise
from lifelog.services.tasks import words
from lifelog.vocabulary import Status

# Each chip a person can take off, and the filters it stands for.
PARTS = {
    "tasks": ("completions",),
    "what": ("words", "category", "activity"),
    "with": ("people",),
    "where": ("place",),
    "when": ("start", "end"),
    "distance": ("least_km", "most_km"),
    "length": ("least_minutes", "most_minutes"),
}


@dataclass
class Results:
    intent: str | None
    count: int
    days: int
    query: Query
    entries: list[Entry]  # newest first
    summary: Summary
    chapters: list[Chapter]
    first_day: date | None
    last_day: date | None


def search(db: Session, text: str, without: set[str], previous: str = "") -> Results:
    places = name_crud.every_place(db)
    context = dict(
        today=get_settings().now().date(),
        people=name_crud.all_people(db),
        places=[p.name for p in places],
        categories=category_crud.words(db),
    )
    query = read_query(subject(text), **context)
    intent = question(text) or ("last" if query.wants_latest else None)
    if previous:
        prior = read_query(subject(previous), **context)
        follow_up(prior, query)
        intent = intent or question(previous) or ("last" if prior.wants_latest else None)
    empty = Query()
    for part in without & PARTS.keys():
        for name in PARTS[part]:
            setattr(query, name, getattr(empty, name))
            if name in query.strict:
                query.strict.remove(name)
    asked = any(getattr(query, n) != getattr(empty, n) for names in PARTS.values() for n in names)
    aliases = {}
    if query.words or query.completions:
        aliases = {t.entry_id: t.title for t in task_crud.done(db, limit=None) if t.entry_id}
    found = (
        [
            e
            for e in entry_crud.between(db, query.start, query.end)
            if (not intent or e.status == Status.HAPPENED)
            and (not query.completions or e.id in aliases)
            and matches(e, query, aliases.get(e.id, ""))
        ]
        if asked
        else []
    )
    days = [e.day for e in happened(found)]
    count = len(days)
    if not query.completions and (
        query.category == "outings"
        or (query.people and not query.words and not query.activity and not query.category)
    ):
        count = len({e.parent_id or e.id for e in happened(found)})
    names = [*query.words, *([query.place.lower()] if query.place else [])]
    return Results(
        count=count,
        days=len(set(days)),
        intent=intent,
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


def matches(entry: Entry, query: Query, task_title: str = "") -> bool:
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
            task_title,
            entry.note,
            *entry.foods,
            *path,
            *(p.name for p in entry.people),
            *map(str, entry.fields.values()),
        ]
    ).lower()
    if all(_mentions(word, text) for word in query.words):
        return True
    terms = words(" ".join(query.words))
    return bool(terms) and terms <= words(text)


def _mentions(word: str, text: str) -> bool:
    """Match from the start of a word, so "dinners" finds "dinner" and "dosa" finds "dosas"."""
    stem = word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word
    return bool(re.search(rf"(?<!\w){re.escape(stem)}", text))
