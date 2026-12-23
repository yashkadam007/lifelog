"""Rules for chapters: nesting, dates, manual choices and what a chapter adds up to."""

from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import chapters as chapter_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.crud import preferences as preference_crud
from lifelog.db.models import Chapter, ChapterChoice, Entry
from lifelog.errors import Invalid
from lifelog.services.membership import includes
from lifelog.services.summaries import Summary, summarise, weekly_run_km
from lifelog.vocabulary import ChapterType


class ChapterInput(BaseModel):
    """The whole chapter, sent on create and on every edit."""

    title: str = Field(min_length=1, max_length=120)
    type: ChapterType
    start_day: date
    end_day: date | None = None
    parent_id: str | None = None
    place: str = Field(default="", max_length=300)  # "Riverton, Upland", or nothing
    rule_category: str | None = None
    rule_word: str | None = Field(default=None, max_length=40)
    goal: str = Field(default="", max_length=300)
    note: str = Field(default="", max_length=5000)
    people: list[str] = Field(default_factory=list, max_length=30)


class StopInput(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    start_day: date
    end_day: date


class NewChapter(ChapterInput):
    stops: list[StopInput] = Field(default_factory=list, max_length=30)
    said: str | None = Field(default=None, max_length=1000)


@dataclass
class ChapterCard:
    chapter: Chapter
    summary: Summary
    children: list[Chapter]


@dataclass
class ChapterDetail(ChapterCard):
    today: date
    parent: Chapter | None
    entries: list[Entry]
    overlapping: list[Chapter]
    weekly_km: list[tuple[date, float]]


def create(db: Session, item: NewChapter) -> Chapter:
    chapter = Chapter(said=item.said)
    _apply(db, chapter, item)
    db.add(chapter)
    db.flush()
    for stop in item.stops:
        # "Tokyo" on a trip to Japan is Tokyo, Japan.
        same = stop.title.strip().lower() == item.place.split(",")[0].strip().lower()
        place = item.place if same or not item.place else f"{stop.title.replace(',', ' ')}, {item.place}"
        inner = ChapterInput(**stop.model_dump(), type=item.type, parent_id=chapter.id, place=place)
        child = Chapter()
        _apply(db, child, inner)
        db.add(child)
    db.flush()
    return chapter


def change(db: Session, chapter_id: str, item: ChapterInput) -> Chapter:
    chapter = chapter_crud.get(db, chapter_id)
    _apply(db, chapter, item)
    for child in chapter_crud.children(db, chapter_id):
        _check_inside(child.start_day, child.end_day, chapter)
    db.flush()
    return chapter


def remove(db: Session, chapter_id: str) -> None:
    """Entries and inner chapters stay; only the grouping goes."""
    db.delete(chapter_crud.get(db, chapter_id))


def choose(db: Session, chapter_id: str, entry_id: str, included: bool | None) -> None:
    """Pin an entry in or out of a chapter. None goes back to the dates and the rule."""
    chapter = chapter_crud.get(db, chapter_id)
    entry = entry_crud.get(db, entry_id)
    chapter.choices = [c for c in chapter.choices if c.entry_id != entry.id]
    db.flush()
    if included is not None:
        chapter.choices.append(ChapterChoice(entry_id=entry.id, included=included))
        db.flush()


def cards(db: Session) -> list[ChapterCard]:
    chapters = chapter_crud.everything(db)
    entries = (
        entry_crud.between(db, min((c.start_day for c in chapters), default=None), None) if chapters else []
    )
    overlap = preference_crud.get(db).overlap
    return [
        ChapterCard(
            c,
            summarise((e for e in entries if includes(c, e)), overlap),
            [x for x in chapters if x.parent_id == c.id],
        )
        for c in chapters
    ]


def detail(db: Session, chapter_id: str) -> ChapterDetail:
    chapter = chapter_crud.get(db, chapter_id)
    today = get_settings().now().date()
    chosen = {c.entry_id for c in chapter.choices if c.included}
    entries = [e for e in entry_crud.between(db, chapter.start_day, chapter.end_day) if includes(chapter, e)]
    present = {e.id for e in entries}
    for entry_id in chosen - present:  # pinned in from outside the dates
        found = db.get(Entry, entry_id)
        if found and found.deleted_at is None:
            entries.append(found)
    entries.sort(key=lambda e: (e.day, e.start_min if e.start_min is not None else -1))
    children = chapter_crud.children(db, chapter_id)
    family = {chapter.id, chapter.parent_id, *(c.id for c in children)}
    last = max(min(chapter.end_day or today, today), chapter.start_day)
    return ChapterDetail(
        chapter=chapter,
        summary=summarise(entries, preference_crud.get(db).overlap),
        children=children,
        today=today,
        parent=chapter_crud.get(db, chapter.parent_id) if chapter.parent_id else None,
        entries=entries,
        overlapping=[
            c
            for c in chapter_crud.touching(db, chapter.start_day, chapter.end_day or today)
            if c.id not in family
        ]
        if chapter.start_day <= (chapter.end_day or today)
        else [],
        weekly_km=weekly_run_km(entries, chapter.start_day, last),
    )


def _apply(db: Session, chapter: Chapter, item: ChapterInput) -> None:
    if item.end_day and item.end_day < item.start_day:
        raise Invalid("A chapter can't end before it starts.")
    if item.rule_category:
        category_crud.get(db, item.rule_category)
    if item.parent_id:
        parent = chapter_crud.get(db, item.parent_id)
        _check_inside(item.start_day, item.end_day, parent)
        above: Chapter | None = parent
        while above:
            if above.id == chapter.id:
                raise Invalid("A chapter can't sit inside itself.")
            above = chapter_crud.get(db, above.parent_id) if above.parent_id else None
    chapter.title, chapter.type = item.title.strip(), item.type
    chapter.start_day, chapter.end_day, chapter.parent_id = item.start_day, item.end_day, item.parent_id
    chapter.rule_category, chapter.rule_word = (
        item.rule_category,
        (item.rule_word or "").strip().lower() or None,
    )
    chapter.goal, chapter.note = item.goal.strip(), item.note.strip()
    with db.no_autoflush:
        chapter.place = name_crud.place(db, item.place)
        chapter.people = name_crud.people(db, item.people)


def _check_inside(start: date, end: date | None, parent: Chapter) -> None:
    if start < parent.start_day or (parent.end_day and (end is None or end > parent.end_day)):
        raise Invalid(f"A chapter inside {parent.title} has to fit within its dates.")
