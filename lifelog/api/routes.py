"""The HTTP surface. Each route checks its input, makes one call and shapes the answer."""

from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Body, Cookie, Depends, Query, Response
from fastapi.responses import JSONResponse

from lifelog.api.deps import Db
from lifelog.api.schemas import (
    AtlasOut,
    CategoryOut,
    ChapterDetailOut,
    ChapterListOut,
    ChapterOut,
    ChoiceIn,
    Created,
    DayOut,
    DraftRequest,
    EntryDetailOut,
    EntryOut,
    MergeIn,
    OptionsOut,
    PairOut,
    PersonCardOut,
    PersonDetailOut,
    PersonOut,
    PlaceDetailOut,
    PlaceOut,
    PreferencesOut,
    RangeOut,
    ResultsOut,
    StatusOut,
    SuggestionOut,
    SyncOut,
    TaskListOut,
    TaskOut,
    YearOut,
)
from lifelog.config import get_settings
from lifelog.crud import categories as category_crud
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.crud import preferences as preference_crud
from lifelog.crud import sync_states as sync_crud
from lifelog.services import (
    capture,
    chapters,
    days,
    drafts,
    entries,
    export,
    nightly,
    passcode,
    people,
    places,
    planning,
    preferences,
    review,
    search,
    sync,
    tasks,
    years,
)

COOKIE = "lifelog_unlock"
Token = Annotated[str | None, Cookie(alias=COOKIE)]


def _unlocked(db: Db, token: Token = None) -> None:
    passcode.check(db, token)


router = APIRouter(prefix="/api", dependencies=[Depends(_unlocked)])
open_router = APIRouter(prefix="/api")  # reachable while locked


@open_router.post("/unlock", status_code=204)
def unlock(db: Db, attempt: passcode.Attempt, response: Response) -> None:
    _remember(response, passcode.unlock(db, attempt.passcode))


@open_router.post("/lock", status_code=204)
def lock(response: Response, token: Token = None) -> None:
    passcode.lock(token)
    response.delete_cookie(COOKIE, path="/api")


def _remember(response: Response, token: str | None) -> None:
    if token:
        response.set_cookie(COOKIE, token, path="/api", httponly=True, samesite="strict")


@router.get("/status")
def status(db: Db) -> StatusOut:
    settings = get_settings()
    now = settings.now()
    state = sync_crud.get(db, sync.FITLOG)
    return StatusOut(
        today=now.date(),
        now_min=now.hour * 60 + now.minute,
        timezone=settings.timezone,
        claude=bool(settings.claude_socket and settings.claude_socket.exists()),
        fitlog=SyncOut(connected=settings.fitlog_socket is not None, paused=sync.paused(db),
                       succeeded_at=state.succeeded_at,
                       failed_at=state.failed_at, error=state.error, seen=state.seen),
        fitlog_url=settings.fitlog_url,
        last_backup=nightly.latest_backup(settings.backup_dir),
        categories=[CategoryOut.model_validate(c) for c in category_crud.everything(db)],
        preferences=PreferencesOut.model_validate(preference_crud.get(db)),
        locked=passcode.is_on(db),
        people=name_crud.all_people(db),
        places=name_crud.all_places(db),
    )  # fmt: skip


@router.get("/day")
def get_day(db: Db, day: date | None = None) -> DayOut:
    return DayOut.model_validate(days.day(db, day))


@router.get("/range")
def get_range(db: Db, start: date, end: date) -> RangeOut:
    return RangeOut.model_validate(days.between(db, start, end))


@router.post("/drafts")
def draft(db: Db, request: DraftRequest) -> SuggestionOut:
    parser = drafts.parser_for(request.engine)
    return SuggestionOut.model_validate(drafts.suggest(db, parser, request.text, request.day))


@router.post("/capture")
def capture_batch(db: Db, batch: capture.Batch) -> dict:
    return capture.save(db, batch)


@router.post("/capture/{key}/undo", status_code=204)
def undo_capture(db: Db, key: str) -> None:
    capture.undo(db, key)


@router.get("/draft-backup/{key}")
def recover_draft(key: str) -> str | None:
    return capture.recover(key)


@router.put("/draft-backup/{key}", status_code=204)
def store_draft(key: str, text: Annotated[str, Body(max_length=150000)]) -> None:
    capture.store(key, text)


@router.patch("/journal/{day}", status_code=204)
def update_journal(db: Db, day: date, changes: review.JournalChange) -> None:
    review.update(db, day, changes)


@router.get("/workout-matches")
def matches(db: Db) -> list[PairOut]:
    return [PairOut.model_validate(pair) for pair in review.pairs(db)]


@router.post("/workout-matches", status_code=204)
def decide(db: Db, item: review.Decision) -> None:
    review.resolve(db, item)


@router.post("/workout-matches/undo", status_code=204)
def undo_decision(db: Db, item: review.Decision) -> None:
    review.undo_decision(db, item)


@router.get("/favourites")
def favourites(db: Db) -> list[EntryOut]:
    items = entry_crud.favourites(db)
    sync.measurements(items)
    return [EntryOut.model_validate(e) for e in items]


@router.get("/shortcuts")
def shortcuts(db: Db) -> list[EntryOut]:
    since = get_settings().now().date() - timedelta(days=90)
    return [EntryOut.model_validate(e) for e in entry_crud.frequent(db, since=since)]


@router.post("/entries", status_code=201)
def add_entries(
    db: Db, items: Annotated[list[entries.NewEntry], Body(min_length=1, max_length=20)]
) -> list[EntryOut]:
    return [EntryOut.model_validate(e) for e in entries.create(db, items)]


@router.get("/entries/deleted")
def deleted_entries(db: Db) -> list[EntryOut]:
    return [EntryOut.model_validate(e) for e in entry_crud.deleted(db)]


@router.get("/entries/{entry_id}")
def get_entry(db: Db, entry_id: str) -> EntryDetailOut:
    item = entries.detail(db, entry_id)
    sync.measurements(
        [item.entry, *item.inside, *item.overlaps, *[e for e in (item.before, item.after, item.parent) if e]]
    )
    return EntryDetailOut.model_validate(item)


@router.patch("/entries/{entry_id}")
def change_entry(db: Db, entry_id: str, changes: entries.EntryChange) -> EntryOut:
    entry = entries.change(db, entry_id, changes)
    sync.measurements([entry])
    return EntryOut.model_validate(entry)


@router.delete("/entries/{entry_id}", status_code=204)
def delete_entry(db: Db, entry_id: str) -> None:
    entries.remove(db, entry_id)


@router.post("/entries/{entry_id}/restore")
def restore_entry(db: Db, entry_id: str) -> EntryOut:
    entry = entries.restore(db, entry_id)
    sync.measurements([entry])
    return EntryOut.model_validate(entry)


@router.post("/entries/{entry_id}/finish")
def finish_entry(db: Db, entry_id: str, item: entries.Finish) -> list[EntryOut]:
    return [EntryOut.model_validate(e) for e in entries.finish(db, entry_id, item)]


@router.get("/planner")
def plan_day(db: Db, day: date) -> OptionsOut:
    return OptionsOut.model_validate(planning.options(db, day))


@router.post("/planner", status_code=204)
def assign_tasks(db: Db, plan: planning.Booking, undo: bool = False) -> None:
    planning.book(db, plan, undo=undo)


@router.get("/tasks")
def list_tasks(db: Db) -> TaskListOut:
    return TaskListOut.model_validate(tasks.everything(db))


@router.post("/tasks", status_code=201)
def add_tasks(
    db: Db, items: Annotated[list[tasks.NewTask], Body(min_length=1, max_length=20)]
) -> list[TaskOut]:
    return [TaskOut.model_validate(tasks.create(db, item)) for item in items]


@router.patch("/tasks/{task_id}")
def change_task(db: Db, task_id: str, changes: tasks.TaskChange) -> TaskOut:
    return TaskOut.model_validate(tasks.change(db, task_id, changes))


@router.post("/tasks/{task_id}/done")
def finish_task(db: Db, task_id: str, completion: tasks.Completion | None = None) -> TaskOut:
    return TaskOut.model_validate(tasks.finish(db, task_id, completion.day if completion else None))


@router.post("/tasks/{task_id}/reopen")
def reopen_task(db: Db, task_id: str) -> TaskOut:
    return TaskOut.model_validate(tasks.reopen(db, task_id))


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(db: Db, task_id: str) -> None:
    tasks.remove(db, task_id)


@router.get("/search")
def get_search(
    db: Db,
    q: Annotated[str, Query(min_length=1, max_length=300)],
    without: str = "",
    previous: Annotated[str, Query(max_length=300)] = "",
) -> ResultsOut:
    return ResultsOut.model_validate(search.search(db, q, set(without.split(",")), previous))


@router.get("/year")
def get_year(db: Db, year: Annotated[int | None, Query(ge=1900, le=2200)] = None) -> YearOut:
    return YearOut.model_validate(years.year(db, year))


@router.get("/people")
def list_people(db: Db) -> list[PersonCardOut]:
    return [PersonCardOut.model_validate(p) for p in people.everyone(db)]


@router.get("/people/{key}")
def get_person(db: Db, key: str) -> PersonDetailOut:
    return PersonDetailOut.model_validate(people.detail(db, key))


@router.patch("/people/{person_id}")
def change_person(db: Db, person_id: str, changes: people.PersonChange) -> PersonOut:
    return PersonOut.model_validate(people.change(db, person_id, changes))


@router.post("/people/{person_id}/merge")
def merge_person(db: Db, person_id: str, item: MergeIn) -> PersonOut:
    return PersonOut.model_validate(people.merge(db, person_id, item.into))


@router.get("/atlas")
def get_atlas(db: Db) -> AtlasOut:
    return AtlasOut.model_validate(places.atlas(db))


@router.get("/places/{place_id}")
def get_place(db: Db, place_id: str) -> PlaceDetailOut:
    return PlaceDetailOut.model_validate(places.detail(db, place_id))


@router.put("/places/{place_id}")
def change_place(db: Db, place_id: str, item: places.PlaceChange) -> PlaceOut:
    return PlaceOut.model_validate(places.change(db, place_id, item))


@router.post("/places/{place_id}/merge")
def merge_place(db: Db, place_id: str, item: MergeIn) -> PlaceOut:
    return PlaceOut.model_validate(places.merge(db, place_id, item.into))


@router.patch("/preferences")
def change_preferences(db: Db, changes: preferences.PreferenceChange) -> PreferencesOut:
    return PreferencesOut.model_validate(preferences.change(db, changes))


@router.post("/categories", status_code=201)
def add_category(db: Db, item: preferences.CategoryInput) -> CategoryOut:
    return CategoryOut.model_validate(preferences.add_category(db, item))


@router.put("/categories/{key}")
def change_category(db: Db, key: str, item: preferences.CategoryInput) -> CategoryOut:
    return CategoryOut.model_validate(preferences.change_category(db, key, item))


@router.delete("/categories/{key}", status_code=204)
def delete_category(db: Db, key: str) -> None:
    preferences.remove_category(db, key)


@router.put("/passcode", status_code=204)
def change_passcode(db: Db, item: passcode.NewPasscode, response: Response) -> None:
    _remember(response, passcode.change(db, item))


@router.post("/erase", status_code=204)
def erase(db: Db, _confirmed: preferences.Erase) -> None:
    preferences.erase(db)
    capture.forget()


@router.get("/chapters")
def list_chapters(db: Db) -> ChapterListOut:
    return ChapterListOut.model_validate(
        {"today": get_settings().now().date(), "chapters": chapters.cards(db)}
    )


@router.post("/chapters", status_code=201)
def add_chapter(db: Db, item: chapters.NewChapter) -> Created:
    return Created(id=chapters.create(db, item).id)


@router.get("/chapters/{chapter_id}")
def get_chapter(db: Db, chapter_id: str) -> ChapterDetailOut:
    return ChapterDetailOut.model_validate(chapters.detail(db, chapter_id))


@router.put("/chapters/{chapter_id}")
def change_chapter(db: Db, chapter_id: str, item: chapters.ChapterInput) -> ChapterOut:
    return ChapterOut.model_validate(chapters.change(db, chapter_id, item))


@router.delete("/chapters/{chapter_id}", status_code=204)
def delete_chapter(db: Db, chapter_id: str) -> None:
    chapters.remove(db, chapter_id)


@router.put("/chapters/{chapter_id}/entries/{entry_id}", status_code=204)
def choose_entry(db: Db, chapter_id: str, entry_id: str, choice: ChoiceIn) -> None:
    chapters.choose(db, chapter_id, entry_id, choice.included)


@router.post("/sync")
def sync_now(db: Db) -> dict[str, int]:
    sync.resume(db)
    return {"added": sync.apply_workouts(db, sync.fitlog_source().workouts())}


@router.get("/export.json")
def export_json(db: Db) -> JSONResponse:
    return JSONResponse(export.as_json(db), headers=_download("json"))


@router.get("/export.csv")
def export_csv(db: Db) -> Response:
    return Response(export.as_csv(db), media_type="text/csv; charset=utf-8", headers=_download("csv"))


def _download(extension: str) -> dict[str, str]:
    return {
        "Content-Disposition": f'attachment; filename="lifelog-{get_settings().now():%Y-%m-%d}.{extension}"'
    }
