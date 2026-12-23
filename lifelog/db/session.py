"""One engine per process, one session per unit of work."""

from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, with_loader_criteria

from lifelog.config import get_settings
from lifelog.db.models import Log


@event.listens_for(Session, "do_orm_execute")
def visible_logs(execution):
    if execution.is_select and not execution.execution_options.get("include_deleted"):
        execution.statement = execution.statement.options(
            with_loader_criteria(Log, lambda row: row.deleted_at.is_(None), include_aliases=True)
        )


@lru_cache
def get_engine() -> Engine:
    database = get_settings().database
    database.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(f"sqlite:///{database}", connect_args={"timeout": 15})

    @event.listens_for(engine, "connect")
    def _pragmas(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")

    return engine


@contextmanager
def unit_of_work() -> Iterator[Session]:
    """Commit everything on success, nothing on failure."""
    with Session(get_engine(), expire_on_commit=False) as db, db.begin():
        yield db


def migrate() -> None:
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).parents[2] / "migrations"))
    command.upgrade(config, "head")
