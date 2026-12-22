"""One database session per request, committed before the response is sent."""

from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from lifelog.db.session import unit_of_work


def _db() -> Iterator[Session]:
    with unit_of_work() as db:
        yield db


Db = Annotated[Session, Depends(_db, scope="function")]
