"""Tables. Derived facts (chapter membership, totals, visit counts) are never stored here."""

from datetime import UTC, date, datetime
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field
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
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, synonym, validates

from lifelog.vocabulary import ChapterType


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


log_people = Table(
    "log_people",
    Base.metadata,
    Column("log_id", ForeignKey("logs.id", ondelete="CASCADE"), primary_key=True),
    Column("person_id", ForeignKey("people.id", ondelete="CASCADE"), primary_key=True, index=True),
)
log_labels = Table(
    "log_labels",
    Base.metadata,
    Column("log_id", ForeignKey("logs.id", ondelete="CASCADE"), primary_key=True),
    Column("label_id", ForeignKey("labels.id", ondelete="CASCADE"), primary_key=True, index=True),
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


class EntryMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")
    distance_km: float | None = Field(default=None, gt=0, le=2000)


class ChapterMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: ChapterType
    rule_category: str | None = None
    rule_word: str | None = Field(default=None, max_length=40)
    goal: str = Field(default="", max_length=300)


class Log(Base):
    __tablename__ = "logs"
    kind: Mapped[str]
    __mapper_args__ = {"polymorphic_on": "kind", "polymorphic_abstract": True}
    end_day: Mapped[date | None]
    details: Mapped[dict] = mapped_column(JSON, default=dict)

    @validates("details")
    def validate_details(self, key, value):
        schema = ChapterMetadata if self.kind == "chapter" else EntryMetadata
        return schema.model_validate(value).model_dump(mode="json", exclude_none=True)

    __table_args__ = (
        UniqueConstraint("source", "source_id", name="uq_entries_source"),
        Index("ix_logs_day", "day"),
        Index("ix_logs_kind_days", "kind", "day", "end_day"),
        CheckConstraint("kind IN ('entry','chapter')", name="log_kind"),
        CheckConstraint("end_day IS NULL OR end_day >= day", name="date_range"),
        CheckConstraint("json_valid(details)", name="valid_json"),
        CheckConstraint("start_min IS NULL OR (start_min >= 0 AND start_min < 1440)", name="start_in_day"),
        CheckConstraint(
            "end_min IS NULL OR (start_min IS NOT NULL AND end_min > start_min AND end_min <= start_min + 1440)",
            name="end_after_start",
        ),
    )
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)
    title: Mapped[str]
    category: Mapped[str]
    activity: Mapped[str | None]  # "run", "gym": what a chapter rule can match on
    status: Mapped[str]
    # Wall-clock time where it happened. end_min passes 1440 when it runs into the next day.
    day: Mapped[date]
    start_min: Mapped[int | None]
    end_min: Mapped[int | None]
    duration_min: Mapped[int | None]  # only when there is no start and end to derive it from
    part_of_day: Mapped[str | None]
    timezone: Mapped[str]
    place_id: Mapped[str | None] = mapped_column(ForeignKey("places.id", ondelete="SET NULL"), index=True)
    # The outing this happened during, such as dinner inside an evening out.
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("logs.id", ondelete="SET NULL"), index=True)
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
    people: Mapped[list[Person]] = relationship(secondary=log_people, lazy="selectin", order_by=Person.name)
    labels: Mapped[list[Label]] = relationship(secondary=log_labels, lazy="selectin", order_by=Label.name)

    @property
    def minutes(self) -> int | None:
        if self.start_min is not None and self.end_min is not None:
            return self.end_min - self.start_min
        return self.duration_min

    @property
    def foods(self) -> list[str]:
        return [label.name for label in self.labels if label.kind == "food"]


class Entry(Log):
    __mapper_args__ = {"polymorphic_identity": "entry"}
    # Transient display values. Only personal annotations belong in fields.
    workout_km = None
    workout_fields = None

    @property
    def distance_km(self) -> float | None:
        return self.workout_km if self.source == "fitlog" else (self.details or {}).get("distance_km")

    @distance_km.setter
    def distance_km(self, value: float | None):
        self.details = {"distance_km": value}


class Chapter(Log):
    __mapper_args__ = {"polymorphic_identity": "chapter"}
    start_day = synonym("day")
    choices: Mapped[list["ChapterChoice"]] = relationship(
        foreign_keys="ChapterChoice.chapter_id",
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @property
    def type(self) -> str:
        return self.details["type"]

    @property
    def goal(self) -> str:
        return self.details.get("goal", "")

    @property
    def rule_category(self) -> str | None:
        return self.details.get("rule_category")

    @property
    def rule_word(self) -> str | None:
        return self.details.get("rule_word")


class ChapterChoice(Base):
    """A manual decision that beats the dates and the rule: this entry is, or is not, in this chapter."""

    __tablename__ = "chapter_choices"
    chapter_id: Mapped[str] = mapped_column(ForeignKey("logs.id", ondelete="CASCADE"), primary_key=True)
    entry_id: Mapped[str] = mapped_column(
        ForeignKey("logs.id", ondelete="CASCADE"), primary_key=True, index=True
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
    entry_id: Mapped[str | None] = mapped_column(ForeignKey("logs.id", ondelete="SET NULL"))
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
    manual: Mapped[str] = mapped_column(ForeignKey("logs.id", ondelete="CASCADE"), primary_key=True)
    synced: Mapped[str] = mapped_column(ForeignKey("logs.id", ondelete="CASCADE"), primary_key=True)


class Capture(Base):
    __tablename__ = "captures"
    key: Mapped[str] = mapped_column(primary_key=True)
    result: Mapped[dict] = mapped_column(JSON)


class CategoryRow(Base):
    __tablename__ = "categories"
    key: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(collation="NOCASE"), unique=True)
    colour: Mapped[str]
    icon: Mapped[str] = mapped_column(default="other", server_default="other")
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
