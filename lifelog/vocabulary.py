"""Words shared by every layer. CONTEXT.md defines what each one means."""

from enum import StrEnum
from typing import NamedTuple


class Category(StrEnum):
    """The categories every log starts with. A person can rename these and add their own."""

    EXERCISE = "exercise"
    FOOD = "food"
    TRAVEL = "travel"
    OUTINGS = "outings"
    LEARNING = "learning"
    OTHER = "other"


class CategoryWords(NamedTuple):
    """What a parser needs to know about a category."""

    key: str
    name: str
    words: str


MEALS = "breakfast lunch dinner brunch coffee tea snack snacks drinks supper"
BUILT_IN = [
    CategoryWords(
        "exercise",
        "Exercise",
        "run ran running jog jogged gym workout hike hiked hiking swim swam yoga cycling cycled ride football "
        "badminton tennis cricket climbing walk walked marathon tempo",
    ),
    CategoryWords("food", "Food & drink", f"{MEALS} ate restaurant cafe"),
    CategoryWords(
        "travel",
        "Travel & transit",
        "flight flew drive drove train bus cab taxi travelled traveled commute airport",
    ),
    CategoryWords(
        "outings",
        "Outings & culture",
        "movie movies film temple museum shopping concert show party puja safari beach park play gallery",
    ),
    CategoryWords(
        "learning",
        "Learning",
        "read reading book course class lecture study studied japanese lesson audiobook practice",
    ),
    CategoryWords("other", "Everything else", ""),
]
COLOURS = ["blue", "orange", "teal", "violet", "pink", "grey", "green", "red", "yellow"]
# Drawn by web/components/Icon.tsx. A built-in category starts with the one that shares its key.
ICONS = [
    *(c.key for c in BUILT_IN),
    *("camera", "music", "home", "work", "heart"),
]


class Status(StrEnum):
    PLANNED = "planned"
    ONGOING = "ongoing"
    HAPPENED = "happened"
    SKIPPED = "skipped"


class Overlap(StrEnum):
    SPLIT = "split"
    BOTH = "both"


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
