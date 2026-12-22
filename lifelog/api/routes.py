"""The HTTP surface. Each route checks its input, makes one call and shapes the answer."""

from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Body, Response
from fastapi.responses import JSONResponse

from lifelog.api.deps import Db
from lifelog.api.schemas import (
    ChapterDetailOut,
    ChapterListOut,
    ChapterOut,
    ChoiceIn,
    Created,
    DayOut,
    DraftRequest,
    EntryDetailOut,
    EntryOut,
    RangeOut,
    StatusOut,
    SuggestionOut,
    SyncOut,
)
from lifelog.config import get_settings
from lifelog.crud import entries as entry_crud
from lifelog.crud import names as name_crud
from lifelog.crud import sync_states as sync_crud
from lifelog.services import chapters, days, drafts, entries, export, nightly, sync

router = APIRouter(prefix="/api")


@router.get("/status")
def status(db: Db) -> StatusOut:
    settings = get_settings()
    state = sync_crud.get(db, sync.FITLOG)
    return StatusOut(
        today=settings.now().date(),
        timezone=settings.timezone,
        claude=bool(settings.claude_socket and settings.claude_socket.exists()),
        fitlog=SyncOut(connected=settings.fitlog_socket is not None, succeeded_at=state.succeeded_at,
                       failed_at=state.failed_at, error=state.error, seen=state.seen),
        fitlog_url=settings.fitlog_url,
        last_backup=nightly.latest_backup(settings.backup_dir),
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
    return EntryDetailOut.model_validate(entries.detail(db, entry_id))


@router.patch("/entries/{entry_id}")
def change_entry(db: Db, entry_id: str, changes: entries.EntryChange) -> EntryOut:
    return EntryOut.model_validate(entries.change(db, entry_id, changes))


@router.delete("/entries/{entry_id}", status_code=204)
def delete_entry(db: Db, entry_id: str) -> None:
    entries.remove(db, entry_id)


@router.post("/entries/{entry_id}/restore")
def restore_entry(db: Db, entry_id: str) -> EntryOut:
    return EntryOut.model_validate(entries.restore(db, entry_id))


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
