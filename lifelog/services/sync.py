"""Keeps Fitlog's finished workouts in the log, matched by ID so a workout is never here twice."""

from sqlalchemy.orm import Session

from lifelog.config import get_settings
from lifelog.crud import entries as entry_crud
from lifelog.crud import preferences as preference_crud
from lifelog.crud import sync_states as sync_crud
from lifelog.db.models import Entry, utcnow
from lifelog.errors import LifelogError, Unavailable
from lifelog.services.entries import set_time
from lifelog.sources.fitlog import FitlogSource, Result, Workout
from lifelog.vocabulary import Category, Status

FITLOG = "fitlog"


def fitlog_source() -> FitlogSource:
    settings = get_settings()
    if settings.fitlog_socket is None:
        raise Unavailable("Fitlog isn't connected on this server.")
    return FitlogSource(settings.fitlog_socket, host=settings.fitlog_host)


def measurements(entries: list[Entry], bounds: dict[str, float] | None = None) -> Result | None:
    """Read measurements in one request and keep them only for the current response."""
    linked = {e.source_id: e for e in entries if e.source == FITLOG and e.source_id}
    if not linked:
        return Result(details={}, matches=[], total_km=0)
    try:
        result = fitlog_source().query(list(linked), bounds or {})
    except Unavailable:
        return None
    for key, details in result.details.items():
        entry = linked[key]
        entry.workout_km = details.km
        entry.workout_fields = details.display()
    return result


def paused(db: Session) -> bool:
    return preference_crud.get(db).sync_paused


def resume(db: Session) -> None:
    preference_crud.get(db).sync_paused = False


def record_failure(db: Session, error: LifelogError) -> None:
    state = sync_crud.get(db, FITLOG)
    state.failed_at, state.error = utcnow(), str(error)[:300]


def apply_workouts(db: Session, workouts: list[Workout]) -> int:
    """Add, update and retire entries to match. Returns how many entries were new."""
    existing = entry_crud.from_source(db, FITLOG)
    if not workouts and existing:
        raise Unavailable("Fitlog returned no workouts, so nothing was changed.")
    if len({w.id for w in workouts}) != len(workouts):
        raise Unavailable("Fitlog returned duplicate IDs, so nothing was changed.")
    added = 0
    for workout in workouts:
        entry = existing.pop(workout.id, None)
        if entry is None and workout.replaces and (entry := existing.pop(workout.replaces, None)):
            entry.source_id = workout.id  # Fitlog merged the device recording into a manual workout
        if entry is None:
            entry = Entry(source=FITLOG, source_id=workout.id)
            db.add(entry)
            added += 1
        elif entry.deleted_by == "source":
            entry.deleted_at = entry.deleted_by = None
        _copy(workout, entry)
    for entry in existing.values():
        if entry.deleted_at is None:
            entry.deleted_at, entry.deleted_by = utcnow(), "source"
    state = sync_crud.get(db, FITLOG)
    state.succeeded_at, state.failed_at, state.error, state.seen = utcnow(), None, None, len(workouts)
    db.flush()
    return added


def _copy(workout: Workout, entry: Entry) -> None:
    title = workout.title
    if workout.activity == "run" and "run" not in title.lower():
        title = f"{title} run"  # "Treadmill" and "Tempo" mean little outside Fitlog
    entry.title, entry.activity, entry.category = title, workout.activity, Category.EXERCISE
    entry.status, entry.day = Status.HAPPENED, workout.day
    entry.timezone = entry.timezone or get_settings().timezone
    set_time(entry, start=workout.start_min, end=None, duration=workout.minutes, part=None)
