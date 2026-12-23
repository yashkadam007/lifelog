"""What the browser receives."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from lifelog.parsing.draft import Draft
from lifelog.vocabulary import ChapterType, PartOfDay, Status


class View(BaseModel):
    model_config = ConfigDict(from_attributes=True)


def _names(value) -> list[str]:
    return [getattr(v, "name", v) for v in value]


class PlaceOut(View):
    id: str
    name: str
    path: list[str]


class EntryOut(View):
    workout_fields: dict[str, str] | None
    reuse: list[str] | None
    updated_at: datetime
    starred: bool
    id: str
    parent_id: str | None
    title: str
    category: str
    activity: str | None
    status: Status
    day: date
    start_min: int | None
    end_min: int | None
    minutes: int | None
    part_of_day: PartOfDay | None
    distance_km: float | None
    place: PlaceOut | None
    people: list[str]
    foods: list[str]
    note: str
    fields: dict[str, str]
    source: str

    _people = field_validator("people", mode="before")(_names)


class TaskOut(View):
    category: str | None
    estimate_min: int | None
    planned_min: int | None
    someday: bool
    subtasks: list[dict]
    needs: list[str]
    waiting_for: list[str]
    deadline: date | None
    reminder_day: date | None
    reminder_min: int | None
    repeat: dict | None
    id: str
    title: str
    note: str
    day: date | None
    done_day: date | None
    entry_id: str | None


class TaskListOut(View):
    due: list[TaskOut]
    today: date
    open: list[TaskOut]
    done: list[TaskOut]


class ChapterOut(View):
    id: str
    title: str
    type: ChapterType
    start_day: date
    end_day: date | None
    parent_id: str | None
    place: PlaceOut | None
    rule_category: str | None
    rule_word: str | None
    goal: str
    note: str
    people: list[str]

    _people = field_validator("people", mode="before")(_names)


class SummaryOut(View):
    entries: int
    logged_minutes: int
    trips: int
    trip_days: int
    logged_days: int
    people: list[tuple[str, int]]
    category_minutes: dict[str, int]


class GapOut(View):
    start: int
    end: int


class OptionsOut(View):
    day: date
    windows: list[GapOut]
    candidates: list[TaskOut]
    reserved: list[TaskOut]
    untimed: list[str]


class DayOut(View):
    awaiting: list[EntryOut]
    overdue: list[TaskOut]
    note: str
    skipped: list[tuple[int, int]]
    day: date
    today: date
    now_min: int
    entries: list[EntryOut]
    carried: list[EntryOut]
    ongoing: list[EntryOut]
    tasks: list[TaskOut]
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
    tasks: list[TaskOut]
    summary: SummaryOut
    days: dict[date, dict[str, int]]


class EntryDetailOut(View):
    entry: EntryOut
    parent: EntryOut | None
    inside: list[EntryOut]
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


class QueryOut(View):
    completions: bool
    strict: list[str]
    words: list[str]
    category: str | None
    activity: str | None
    people: list[str]
    place: str | None
    start: date | None
    end: date | None
    least_km: float | None
    most_km: float | None
    least_minutes: int | None
    most_minutes: int | None
    wants_latest: bool


class ResultsOut(View):
    incomplete: bool
    distance: float | None
    intent: str | None
    count: int
    days: int
    query: QueryOut
    entries: list[EntryOut]
    summary: SummaryOut
    chapters: list[ChapterOut]
    first_day: date | None
    last_day: date | None


class PersonTimeOut(View):
    name: str
    times: int
    minutes: int
    trip_days: int


class YearOut(View):
    year: int | None
    years: list[int]
    start: date
    end: date
    summary: SummaryOut
    overlap: str
    days: dict[date, dict[str, int]]
    chapters: list[ChapterOut]
    days_away: int
    new_places: int
    waking_share: float
    people: list[PersonTimeOut]


class PersonOut(View):
    id: str
    name: str
    relation: str
    note: str


class PersonCardOut(View):
    person: PersonOut
    times: int
    minutes: int
    last: EntryOut | None
    often: list[str]
    trips: int
    trip_days: int
    last_day: date | None
    chapters: list[ChapterOut]
    months: list[tuple[str, int]]


class PersonDetailOut(PersonCardOut):
    today: date
    first_day: date | None
    together: list[tuple[str, int]]
    also: list[tuple[str, int]]
    places: list[tuple[str, int]]
    entries: list[EntryOut]


class AtlasPlaceOut(PlaceOut):
    parent_id: str | None


class PlaceCardOut(View):
    place: AtlasPlaceOut
    visits: int
    trips: int
    days: int
    minutes: int
    first_day: date | None
    last_day: date | None
    category: str | None
    months: list[tuple[str, int]]


class FoodOut(View):
    name: str
    times: int
    last: EntryOut
    usual: str | None


class AtlasOut(View):
    today: date
    places: list[PlaceCardOut]
    foods: list[FoodOut]


class PlaceDetailOut(PlaceCardOut):
    today: date
    around: list[AtlasPlaceOut]
    children: list[PlaceCardOut]
    entries: list[EntryOut]
    foods: list[tuple[str, int]]
    people: list[tuple[str, int]]
    chapters: list[ChapterOut]


class CategoryOut(View):
    key: str
    name: str
    colour: str
    icon: str
    words: str


class PreferencesOut(View):
    waking_start: int
    waking_end: int
    overlap: str


class DraftRequest(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    day: date | None = None
    engine: str = Field(default="rules", pattern="^(rules|claude)$")


class EditOut(View):
    entry: EntryOut
    changes: dict
    before: dict


class PairOut(View):
    manual: EntryOut
    synced: EntryOut


class SuggestionOut(View):
    choices: list[EntryOut]
    matches: list[list[TaskOut]]
    edits: list[EditOut] | None
    draft: Draft
    inside: list[list[str]]
    visits: list[int]
    finishing: EntryOut | None
    already_logged: int


class SyncOut(View):
    connected: bool
    paused: bool
    succeeded_at: datetime | None = None
    failed_at: datetime | None = None
    error: str | None = None
    seen: int = 0


class StatusOut(View):
    today: date
    now_min: int
    timezone: str
    claude: bool
    fitlog: SyncOut
    fitlog_url: str
    last_backup: str | None
    categories: list[CategoryOut]
    preferences: PreferencesOut
    locked: bool  # a passcode is set
    people: list[str]
    places: list[str]


class ChoiceIn(BaseModel):
    included: bool | None


class MergeIn(BaseModel):
    into: str


class Created(BaseModel):
    id: str
