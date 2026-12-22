"""Closed sets of words shared by every layer. CONTEXT.md defines what each one means."""

from enum import StrEnum


class Category(StrEnum):
    EXERCISE = "exercise"
    FOOD = "food"
    TRAVEL = "travel"
    OUTINGS = "outings"
    LEARNING = "learning"
    OTHER = "other"


class Status(StrEnum):
    PLANNED = "planned"
    HAPPENED = "happened"
    SKIPPED = "skipped"


class PartOfDay(StrEnum):
    MORNING = "morning"
    AFTERNOON = "afternoon"
    EVENING = "evening"


class ChapterType(StrEnum):
    TRIP = "trip"
    HOME = "home"
    PROJECT = "project"
    HABIT = "habit"


# A trip collects everything logged during it. A habit collects only what its rule names.
COLLECTS_EVERYTHING = {ChapterType.TRIP, ChapterType.HOME}
