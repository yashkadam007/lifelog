"""What quick add understood. A draft is a suggestion: nothing is stored until a person saves it."""

from datetime import date
from typing import Literal, Protocol

from pydantic import BaseModel, Field

from lifelog.vocabulary import CategoryWords, ChapterType, PartOfDay, Status


class DraftEntry(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: str = "other"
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
    # Names of the fields above that were inferred, not said.
    guessed: list[str] = Field(default_factory=list)


class Repeat(BaseModel):
    every: int = Field(default=1, ge=1, le=365)
    unit: Literal["day", "week", "month", "year"]
    basis: Literal["scheduled", "completed"] = "scheduled"
    anchor: int | None = Field(default=None, ge=1, le=31)


class DraftTask(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    day: date | None = None
    reminder_day: date | None = None
    reminder_min: int | None = Field(default=None, ge=0, lt=1440)
    repeat: Repeat | None = None


class DraftStop(BaseModel):
    title: str
    start_day: date
    end_day: date


class DraftChapter(BaseModel):
    title: str
    type: ChapterType = ChapterType.TRIP
    start_day: date
    end_day: date
    place: str | None = None
    people: list[str] = Field(default_factory=list)
    stops: list[DraftStop] = Field(default_factory=list)
    guessed: list[str] = Field(default_factory=list)


class Draft(BaseModel):
    entries: list[DraftEntry] = Field(default_factory=list)
    tasks: list[DraftTask] = Field(default_factory=list)
    chapter: DraftChapter | None = None
    # "I'm back": something started earlier is over, and the entries are what happened during it.
    finished: bool = False
    finish_min: int | None = None


class Parser(Protocol):
    """Turns typed words into a draft, or raises Unavailable. Never invents a time silently."""

    def parse(self, text: str, *, now, day: date, known: list[CategoryWords]) -> Draft: ...
