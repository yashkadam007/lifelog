"""Tables. Derived facts (chapter membership, totals, visit counts) are never stored here."""

from datetime import UTC, date, datetime
from uuid import uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    MetaData,
    String,
    Table,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def new_id() -> str:
    return uuid4().hex


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


entry_people = Table(
    "entry_people",
    Base.metadata,
    Column("entry_id", ForeignKey("entries.id", ondelete="CASCADE"), primary_key=True),
    Column("person_id", ForeignKey("people.id", ondelete="CASCADE"), primary_key=True, index=True),
)
entry_labels = Table(
    "entry_labels",
    Base.metadata,
    Column("entry_id", ForeignKey("entries.id", ondelete="CASCADE"), primary_key=True),
    Column("label_id", ForeignKey("labels.id", ondelete="CASCADE"), primary_key=True, index=True),
)
chapter_people = Table(
    "chapter_people",
    Base.metadata,
    Column("chapter_id", ForeignKey("chapters.id", ondelete="CASCADE"), primary_key=True),
    Column("person_id", ForeignKey("people.id", ondelete="CASCADE"), primary_key=True, index=True),
)


class Person(Base):
    __tablename__ = "people"
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(collation="NOCASE"), unique=True)
    relation: Mapped[str] = mapped_column(default="")
    note: Mapped[str] = mapped_column(Text, default="")


class Place(Base):
    __tablename__ = "places"
    __table_args__ = (Index("ix_places_name", "name"),)
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(collation="NOCASE"))
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("places.id", ondelete="SET NULL"))
    parent: Mapped["Place | None"] = relationship(remote_side=[id], lazy="joined", join_depth=4)

    @property
    def path(self) -> list[str]:
        """Names from this place outwards, such as restaurant, city, state."""
        return [self.name, *(self.parent.path if self.parent else [])]


class Label(Base):
    __tablename__ = "labels"
    __table_args__ = (UniqueConstraint("kind", "name"),)
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    kind: Mapped[str]  # "food" or "tag"
    name: Mapped[str] = mapped_column(String(collation="NOCASE"))


class Entry(Base):
    __tablename__ = "entries"
    __table_args__ = (
        UniqueConstraint("source", "source_id"),
        Index("ix_entries_day", "day"),
        CheckConstraint("start_min IS NULL OR (start_min >= 0 AND start_min < 1440)", name="start_in_day"),
        CheckConstraint(
            "end_min IS NULL OR (start_min IS NOT NULL AND end_min > start_min AND end_min <= start_min + 1440)",
            name="end_after_start",
        ),
    )
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    title: Mapped[str]
    category: Mapped[str]
    activity: Mapped[str | None]  # "run", "gym": what a chapter rule or a km total can match on
    status: Mapped[str]
    # Wall-clock time where it happened. end_min passes 1440 when it runs into the next day.
    day: Mapped[date]
    start_min: Mapped[int | None]
    end_min: Mapped[int | None]
    duration_min: Mapped[int | None]  # only when there is no start and end to derive it from
    part_of_day: Mapped[str | None]
    timezone: Mapped[str]
    distance_km: Mapped[float | None]
    place_id: Mapped[str | None] = mapped_column(ForeignKey("places.id", ondelete="SET NULL"), index=True)
    # The outing this happened during, such as dinner inside an evening out.
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("entries.id", ondelete="SET NULL"), index=True)
    note: Mapped[str] = mapped_column(Text, default="")
    said: Mapped[str | None] = mapped_column(Text)  # the words typed into quick add
    fields: Mapped[dict] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(default="manual")
    source_id: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)
    deleted_at: Mapped[datetime | None]
    deleted_by: Mapped[str | None]  # "me" or "source"
    starred: Mapped[bool] = mapped_column(default=False)
    reuse: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True))

    place: Mapped[Place | None] = relationship(lazy="joined")
    people: Mapped[list[Person]] = relationship(secondary=entry_people, lazy="selectin", order_by=Person.name)
    labels: Mapped[list[Label]] = relationship(secondary=entry_labels, lazy="selectin", order_by=Label.name)

    @property
    def minutes(self) -> int | None:
        if self.start_min is not None and self.end_min is not None:
            return self.end_min - self.start_min
        return self.duration_min

    @property
    def foods(self) -> list[str]:
        return [label.name for label in self.labels if label.kind == "food"]


class Chapter(Base):
    __tablename__ = "chapters"
    __table_args__ = (
        Index("ix_chapters_days", "start_day", "end_day"),
        CheckConstraint("end_day IS NULL OR end_day >= start_day", name="end_after_start"),
    )
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    title: Mapped[str]
    type: Mapped[str]
    start_day: Mapped[date]
    end_day: Mapped[date | None]
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("chapters.id", ondelete="SET NULL"), index=True)
    place_id: Mapped[str | None] = mapped_column(ForeignKey("places.id", ondelete="SET NULL"), index=True)
    rule_category: Mapped[str | None]
    rule_word: Mapped[str | None]
    goal: Mapped[str] = mapped_column(default="")
    note: Mapped[str] = mapped_column(Text, default="")
    said: Mapped[str | None] = mapped_column(Text)  # the words typed into quick add
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    place: Mapped[Place | None] = relationship(lazy="selectin")
    people: Mapped[list[Person]] = relationship(
        secondary=chapter_people, lazy="selectin", order_by=Person.name
    )
    choices: Mapped[list["ChapterChoice"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", passive_deletes=True
    )


class ChapterChoice(Base):
    """A manual decision that beats the dates and the rule: this entry is, or is not, in this chapter."""

    __tablename__ = "chapter_choices"
    chapter_id: Mapped[str] = mapped_column(ForeignKey("chapters.id", ondelete="CASCADE"), primary_key=True)
    entry_id: Mapped[str] = mapped_column(
        ForeignKey("entries.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    included: Mapped[bool]


task_dependencies = Table(
    "task_dependencies",
    Base.metadata,
    Column("task_id", ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True),
    Column("needs_id", ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True),
)


class Task(Base):
    """Something to do, with or without a day. Doing it adds an entry to the log."""

    __tablename__ = "tasks"
    __table_args__ = (Index("ix_tasks_day", "day"),)
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    title: Mapped[str]
    note: Mapped[str] = mapped_column(Text, default="")
    day: Mapped[date | None]
    category: Mapped[str | None]
    estimate_min: Mapped[int | None]
    planned_min: Mapped[int | None]
    someday: Mapped[bool] = mapped_column(default=False, server_default="0")
    subtasks: Mapped[list] = mapped_column(JSON, default=list, server_default="[]")
    prerequisites: Mapped[list["Task"]] = relationship(
        secondary=task_dependencies,
        primaryjoin=id == task_dependencies.c.task_id,
        secondaryjoin=id == task_dependencies.c.needs_id,
        order_by="Task.title",
    )
    done_day: Mapped[date | None]
    deadline: Mapped[date | None]
    reminder_day: Mapped[date | None]
    reminder_min: Mapped[int | None]
    repeat: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    previous_id: Mapped[str | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"), unique=True)
    owns_entry: Mapped[bool] = mapped_column(default=True)
    entry_id: Mapped[str | None] = mapped_column(ForeignKey("entries.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    @property
    def needs(self) -> list[str]:
        return [t.id for t in self.prerequisites]

    @property
    def waiting_for(self) -> list[str]:
        return [t.title for t in self.prerequisites if not t.done_day]


class Journal(Base):
    __tablename__ = "journal"
    day: Mapped[date] = mapped_column(primary_key=True)
    note: Mapped[str] = mapped_column(Text, default="")
    skipped: Mapped[list] = mapped_column(JSON, default=list)


class Separate(Base):
    __tablename__ = "separate_workouts"
    undo: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    manual: Mapped[str] = mapped_column(ForeignKey("entries.id", ondelete="CASCADE"), primary_key=True)
    synced: Mapped[str] = mapped_column(ForeignKey("entries.id", ondelete="CASCADE"), primary_key=True)


class Capture(Base):
    __tablename__ = "captures"
    key: Mapped[str] = mapped_column(primary_key=True)
    result: Mapped[dict] = mapped_column(JSON)


class CategoryRow(Base):
    __tablename__ = "categories"
    key: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(collation="NOCASE"), unique=True)
    colour: Mapped[str]
    words: Mapped[str] = mapped_column(Text, default="")
    position: Mapped[int]


class Preferences(Base):
    """One row. Choices about how the log behaves, as opposed to where it runs (config.py)."""

    __tablename__ = "preferences"
    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    waking_start: Mapped[int] = mapped_column(default=7 * 60)
    waking_end: Mapped[int] = mapped_column(default=23 * 60)
    overlap: Mapped[str] = mapped_column(default="split")
    passcode: Mapped[str | None]  # salt and scrypt hash
    sync_paused: Mapped[bool] = mapped_column(default=False)


class SyncState(Base):
    __tablename__ = "sync_states"
    source: Mapped[str] = mapped_column(primary_key=True)
    succeeded_at: Mapped[datetime | None]
    failed_at: Mapped[datetime | None]
    error: Mapped[str | None]
    seen: Mapped[int] = mapped_column(default=0)
