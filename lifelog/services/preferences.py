"""Categories, how totals are counted, and starting over."""

import re
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.crud import categories as category_crud
from lifelog.crud import preferences as preference_crud
from lifelog.db.models import CategoryRow, Preferences, new_id
from lifelog.errors import Invalid
from lifelog.vocabulary import COLOURS, ICONS, Category, Overlap

# Workouts from Fitlog need the first, and anything without a home needs the second.
KEPT = {Category.EXERCISE, Category.OTHER}


class CategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    colour: str
    icon: str | None = None  # keeps the one it has
    words: str = Field(default="", max_length=1000)


class PreferenceChange(BaseModel):
    waking_start: int | None = Field(default=None, ge=0, lt=1440)
    waking_end: int | None = Field(default=None, gt=0, le=1440)
    overlap: Overlap | None = None


class Erase(BaseModel):
    confirm: Literal["DELETE"]


def change(db: Session, changes: PreferenceChange) -> Preferences:
    preferences = preference_crud.get(db)
    for name, value in changes.model_dump(exclude_none=True).items():
        setattr(preferences, name, value)
    if preferences.waking_end - preferences.waking_start < 60:
        raise Invalid("Waking hours have to end at least an hour after they start.")
    return preferences


def add_category(db: Session, item: CategoryInput) -> CategoryRow:
    key = re.sub(r"[^a-z0-9]+", "-", item.name.lower()).strip("-")
    taken = {c.key for c in category_crud.everything(db)}
    if not key or key in taken:
        key = f"{key or 'category'}-{new_id()[:6]}"
    category = CategoryRow(key=key, position=category_crud.next_position(db))
    _apply(db, category, item)
    db.add(category)
    db.flush()
    return category


def change_category(db: Session, key: str, item: CategoryInput) -> CategoryRow:
    category = category_crud.get(db, key)
    _apply(db, category, item)
    db.flush()
    return category


def remove_category(db: Session, key: str) -> None:
    """Its entries move to the catch-all category."""
    if key in KEPT:
        raise Invalid("This one can be renamed, but not deleted.")
    category = category_crud.get(db, key)
    category_crud.move_everything(db, old=key, new=Category.OTHER)
    db.delete(category)


def erase(db: Session) -> None:
    """Delete the whole log. Fitlog stays paused, or its workouts would all come straight back."""
    preference_crud.erase_log(db)
    preference_crud.get(db).sync_paused = True


def _apply(db: Session, category: CategoryRow, item: CategoryInput) -> None:
    name = " ".join(item.name.split())
    if not name:
        raise Invalid("Give it a name.")
    if item.colour not in COLOURS:
        raise Invalid("Choose one of the colours shown.")
    if item.icon and item.icon not in ICONS:
        raise Invalid("Choose one of the icons shown.")
    with db.no_autoflush:
        same = category_crud.named(db, name)
    if same and same.key != category.key:
        raise Invalid(f"There's already a category called {same.name}.")
    category.name, category.colour = name, item.colour
    category.icon = item.icon or category.icon or "other"
    category.words = " ".join(re.findall(r"[^\W_]+", item.words.lower()))
