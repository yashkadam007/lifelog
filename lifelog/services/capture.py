"""Save a reviewed quick-add in one transaction, including its task completions."""

import time
from threading import Lock

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.crud import entries as records
from lifelog.crud import review
from lifelog.crud import tasks as task_records
from lifelog.db.models import Capture
from lifelog.errors import Invalid
from lifelog.services import entries, tasks

# A tab keeps only a random lookup key. Private drafts expire after a day or a server restart.
_cache: dict[str, tuple[float, str]] = {}
_lock = Lock()


def forget() -> None:
    with _lock:
        _cache.clear()


def recover(key: str) -> str | None:
    with _lock:
        until, text = _cache.get(key, (0, ""))
        if until > time.monotonic():
            return text
        _cache.pop(key, None)
        return None


def store(key: str, text: str) -> None:
    if len(key) != 32:
        raise Invalid("Invalid draft key.")
    with _lock:
        _cache.pop(key, None)
        if text:
            if len(_cache) >= 64:
                _cache.pop(next(iter(_cache)))
            _cache[key] = (time.monotonic() + 86400, text)


class Batch(BaseModel):
    key: str = Field(pattern=r"^[a-f0-9]{32}$")
    finish_id: str | None = None
    end_min: int | None = None
    throughout: list[str] = Field(default_factory=list, max_length=30)
    items: list[entries.NewEntry] = Field(default_factory=list, max_length=20)
    links: list[str | None] = Field(default_factory=list, max_length=20)
    todos: list[tasks.NewTask] = Field(default_factory=list, max_length=20)


def save(db: Session, batch: Batch) -> dict:
    if previous := review.receipt(db, batch.key):
        return previous.result
    if len(batch.links) != len(batch.items) or not (batch.finish_id or batch.items or batch.todos):
        raise Invalid("Check the entries before saving.")
    receipt = Capture(key=batch.key, result={})
    db.add(receipt)
    db.flush()
    parent = {}
    if batch.finish_id:
        outer = records.get(db, batch.finish_id)
        parent = {"id": outer.id, "people": [p.name for p in outer.people]}
        body = entries.Finish(entries=batch.items, end_min=batch.end_min, throughout=batch.throughout)
        saved = entries.finish(db, batch.finish_id, body)[1:]
        parent["version"] = outer.updated_at.isoformat()
    else:
        saved = entries.create(db, batch.items)
    for entry, task in zip(saved, batch.links, strict=True):
        if task:
            tasks.link(db, task, entry)
    receipt.result = {
        "entries": [e.id for e in saved],
        "todos": [tasks.create(db, t).id for t in batch.todos],
        "links": batch.links,
        "parent": parent,
    }
    return receipt.result


def undo(db: Session, key: str) -> None:
    receipt = review.receipt(db, key)
    if not receipt or receipt.result.get("undone"):
        return
    data = receipt.result
    for entry_id, task_id in zip(data["entries"], data["links"], strict=True):
        if task_id:
            if task_records.get(db, task_id).entry_id != entry_id:
                raise Invalid("That task changed since you saved.")
            tasks.reopen(db, task_id)
        entries.remove(db, entry_id)
    for task_id in data["todos"]:
        if task_records.get(db, task_id).done_day:
            raise Invalid("That task has since been completed.")
        tasks.remove(db, task_id)
    if parent := data["parent"]:
        if records.get(db, parent["id"]).updated_at.isoformat() != parent["version"]:
            raise Invalid("The outing has changed.")
        entries.change(
            db, parent["id"], entries.EntryChange(status="ongoing", end_min=None, people=parent["people"])
        )
    receipt.result = {**data, "undone": True}
