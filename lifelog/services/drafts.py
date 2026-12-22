"""Quick add: parse the words, then match them against what the log already knows."""

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.db.models import Entry
from lifelog.errors import Unavailable
from lifelog.parsing.claude import ClaudeParser
from lifelog.parsing.draft import Draft, Parser
from lifelog.parsing.rules import RulesParser
from lifelog.services.membership import includes
from lifelog.vocabulary import Category


@dataclass
class Suggestion:
    draft: Draft
    # For each entry, in order: chapters it would join, and earlier visits to its place.
    inside: list[list[str]] = field(default_factory=list)
    visits: list[int] = field(default_factory=list)
    finishing: Entry | None = None  # what "I'm back" brings to an end
    already_logged: int = 0  # entries a drafted chapter would collect


def parser_for(engine: str) -> Parser:
    if engine == "rules":
        return RulesParser()
    bridge = get_settings().claude_socket
    if bridge is None:
        raise Unavailable("Claude isn't set up on this server.")
    return ClaudeParser(bridge)


def suggest(db: Session, parser: Parser, text: str, day: date | None) -> Suggestion:
    now = get_settings().now()
    return enrich(db, parser.parse(text, now=now, day=day or now.date(), known=category_crud.words(db)))


def enrich(db: Session, draft: Draft) -> Suggestion:
    result = Suggestion(draft=draft)
    known = {name.lower(): name for name in name_crud.all_people(db)}
    categories = {c.key for c in category_crud.words(db)}
    if draft.finished:
        result.finishing = next(iter(entry_crud.ongoing(db)), None)
    for entry in draft.entries:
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
        result.already_logged = len(entry_crud.between(db, draft.chapter.start_day, draft.chapter.end_day))
    return result
