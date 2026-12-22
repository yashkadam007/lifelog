"""What the browser receives."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from lifelog.parsing.draft import Draft


class View(BaseModel):
    model_config = ConfigDict(from_attributes=True)


def _names(value) -> list[str]:
    return [getattr(v, "name", v) for v in value]


class PlaceOut(View):
    id: str
    name: str
    path: list[str]


class EntryOut(View):
    id: str
    title: str
    category: str
    activity: str | None
    status: str
    day: date
    start_min: int | None
    end_min: int | None
    minutes: int | None
    part_of_day: str | None
    distance_km: float | None
    place: PlaceOut | None
    people: list[str]
    foods: list[str]
    note: str
    fields: dict[str, str]
    source: str

    _people = field_validator("people", mode="before")(_names)


class ChapterOut(View):
    id: str
    title: str
    type: str
    start_day: date
    end_day: date | None
    parent_id: str | None
    rule_category: str | None
    rule_word: str | None
    goal: str
    note: str
    people: list[str]

    _people = field_validator("people", mode="before")(_names)


class SummaryOut(View):
    entries: int
    logged_minutes: int
    run_km: float
    people: list[tuple[str, int]]
    category_minutes: dict[str, int]


class GapOut(View):
    start: int
    end: int


class DayOut(View):
    day: date
    today: date
    now_min: int
    entries: list[EntryOut]
    carried: list[EntryOut]
    chapters: list[ChapterOut]
    summary: SummaryOut
    waking_minutes: int
    logged_waking_minutes: int
    gaps: list[GapOut]
    on_this_day: list[EntryOut]


class RangeOut(View):
    start: date
    end: date
    today: date
    entries: list[EntryOut]
    chapters: list[ChapterOut]
    summary: SummaryOut


class EntryDetailOut(View):
    entry: EntryOut
    chapters: list[ChapterOut]
    before: EntryOut | None
    after: EntryOut | None
    overlaps: list[EntryOut]
    visit_count: int
    first_visit: date | None


class ChapterCardOut(View):
    chapter: ChapterOut
    summary: SummaryOut
    children: list[ChapterOut]


class ChapterListOut(View):
    today: date
    chapters: list[ChapterCardOut]


class ChapterDetailOut(ChapterCardOut):
    today: date
    parent: ChapterOut | None
    entries: list[EntryOut]
    overlapping: list[ChapterOut]
    weekly_km: list[tuple[date, float]]


class DraftRequest(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    day: date | None = None
    engine: str = Field(default="rules", pattern="^(rules|claude)$")


class SuggestionOut(View):
    draft: Draft
    inside: list[list[str]]
    visits: list[int]
    already_logged: int


class SyncOut(View):
    connected: bool
    succeeded_at: datetime | None = None
    failed_at: datetime | None = None
    error: str | None = None
    seen: int = 0


class StatusOut(View):
    today: date
    timezone: str
    claude: bool
    fitlog: SyncOut
    fitlog_url: str
    last_backup: str | None
    people: list[str]
    places: list[str]


class ChoiceIn(BaseModel):
    included: bool | None


class Created(BaseModel):
    id: str
