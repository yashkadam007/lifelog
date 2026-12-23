"""Quick add: parse the words, then match them against what the log already knows."""

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.crud import tasks as task_crud
from lifelog.db.models import Entry, Task
from lifelog.errors import Unavailable
from lifelog.parsing.claude import ClaudeParser
from lifelog.parsing.corrections import Correction, correction
from lifelog.parsing.draft import Draft, Parser
from lifelog.parsing.rules import RulesParser
from lifelog.services import tasks
from lifelog.services.membership import includes
from lifelog.vocabulary import Category


@dataclass
class Edit:
    entry: Entry
    changes: dict
    before: dict


def _edits(db: Session, request: Correction) -> list[Edit]:
    result = []
    target, key = request.target, request.field
    for e in reversed(entry_crud.between(db, request.day, request.day)):
        if e.status == "skipped" or (e.source != "manual" and key not in ("people", "place")):
            continue
        if target == "@outing":
            if e.start_min is None or not (
                e.category == "outings" or e.title.lower().startswith(("going", "out", "heading", "trip"))
            ):
                continue
        elif target and target not in e.title.casefold() and target != e.activity:
            continue
        value = request.value
        before = getattr(e, key)
        if key == "people":
            before = [p.name for p in e.people]
            value = list(
                dict.fromkeys(
                    [*before, *[x.strip() for x in str(value).replace(" and ", ",").split(",") if x.strip()]]
                )
            )
        if key == "place":
            before = ", ".join(e.place.path) if e.place else None
        if key == "day" and e.status != "planned" and str(value) > get_settings().now().date().isoformat():
            continue
        if key == "end_min" and e.start_min is None:
            continue
        if key == "end_min":
            if request.ambiguous_clock:
                # Prefer the clock reading nearest the existing end, or the first after the start.
                options = [int(value) % 720, int(value) % 720 + 720]
                ends = [minutes if minutes > e.start_min else minutes + 1440 for minutes in options]
                value = min(ends, key=lambda end: abs(end - (e.end_min or e.start_min)))
            elif int(value) <= e.start_min:
                value = int(value) + 1440
        if key == "duration_min" and e.start_min is not None:
            result.append(
                Edit(e, {"end_min": e.start_min + int(value)}, {"end_min": e.end_min, "status": e.status})
            )
        else:
            old = {key: before}
            if key in ("start_min", "end_min"):
                old.update(
                    status=e.status,
                    start_min=e.start_min,
                    end_min=e.end_min,
                    duration_min=e.duration_min,
                    part_of_day=e.part_of_day,
                )
            result.append(Edit(e, {key: value}, old))
    return result


@dataclass
class Suggestion:
    draft: Draft
    # For each entry, in order: chapters it would join, and earlier visits to its place.
    inside: list[list[str]] = field(default_factory=list)
    visits: list[int] = field(default_factory=list)
    finishing: Entry | None = None  # what "I'm back" brings to an end
    already_logged: int = 0  # entries a drafted chapter would collect
    choices: list[Entry] = field(default_factory=list)
    matches: list[list[Task]] = field(default_factory=list)
    edits: list[Edit] | None = None


def parser_for(engine: str) -> Parser:
    if engine == "rules":
        return RulesParser()
    bridge = get_settings().claude_socket
    if bridge is None:
        raise Unavailable("Claude isn't set up on this server.")
    return ClaudeParser(bridge)


def suggest(db: Session, parser: Parser, text: str, day: date | None) -> Suggestion:
    now = get_settings().now()
    if request := correction(text, now, day or now.date()):
        return Suggestion(Draft(), edits=_edits(db, request))
    return enrich(db, parser.parse(text, now=now, day=day or now.date(), known=category_crud.words(db)))


def enrich(db: Session, draft: Draft) -> Suggestion:
    result = Suggestion(draft=draft)
    known = {name.lower(): name for name in name_crud.all_people(db)}
    categories = {c.key for c in category_crud.words(db)}
    if draft.finished:
        result.choices = entry_crud.ongoing(db)
        if len(result.choices) == 1:
            result.finishing = result.choices[0]
    active = task_crud.open_tasks(db)
    for entry in draft.entries:
        result.matches.append(tasks.matches(entry.title, active) if entry.status == "happened" else [])
        if entry.category not in categories:
            entry.category = Category.OTHER
        entry.people = [known.get(name.lower(), name) for name in entry.people]
        visits = 0
        if entry.place and (place := name_crud.find_place(db, entry.place)):
            full = ", ".join(place.path)
            if full.lower() != entry.place.lower():
                entry.place = full
                entry.guessed = sorted({*entry.guessed, "place"})
            visits = len(entry_crud.visits(db, place.id))
        result.visits.append(visits)
        # A detached stand-in, never added to the session, so chapter rules have one home.
        shape = Entry(id="", title=entry.title, category=entry.category, activity=entry.activity,
                      status=entry.status, day=entry.day)  # fmt: skip
        running = chapter_crud.touching(db, entry.day, entry.day)
        result.inside.append([c.title for c in running if includes(c, shape)])
    if draft.chapter:
        draft.chapter.people = [known.get(name.lower(), name) for name in draft.chapter.people]
        if draft.chapter.place and (place := name_crud.find_place(db, draft.chapter.place)):
            draft.chapter.place = ", ".join(place.path)
        result.already_logged = len(entry_crud.between(db, draft.chapter.start_day, draft.chapter.end_day))
    return result
