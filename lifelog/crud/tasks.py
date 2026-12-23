"""Every query on tasks."""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from lifelog.db.models import Task
from lifelog.errors import NotFound


def reserve_write(db: Session) -> None:
    """Serialise the read and confirmation of time slots across devices."""
    connection = db.connection()
    if not connection.connection.driver_connection.in_transaction:
        connection.exec_driver_sql("BEGIN IMMEDIATE")


def get(db: Session, task_id: str) -> Task:
    task = db.get(Task, task_id)
    if task is None:
        raise NotFound("That to-do doesn't exist.")
    return task


def open_tasks(db: Session, *, start: date | None = None, end: date | None = None) -> list[Task]:
    """Unfinished tasks. With a start or end, only those set for a day in that range."""
    query = select(Task).where(Task.done_day.is_(None))
    if start:
        query = query.where(Task.day >= start)
    if end:
        query = query.where(Task.day <= end)
    return list(db.scalars(query.order_by(Task.day.is_(None), Task.day, Task.created_at)))


def done(db: Session, *, limit: int | None = 30) -> list[Task]:
    query = (
        select(Task).where(Task.done_day.is_not(None)).order_by(Task.done_day.desc(), Task.created_at.desc())
    )
    return list(db.scalars(query.limit(limit)))


def following(db: Session, task: Task) -> Task | None:
    return db.scalar(select(Task).where(Task.previous_id == task.id))


def dependents(db: Session, task: Task) -> list[Task]:
    return list(db.scalars(select(Task).where(Task.prerequisites.contains(task))))


def for_entry(db: Session, entry_id: str) -> Task | None:
    return db.scalar(select(Task).where(Task.entry_id == entry_id))
